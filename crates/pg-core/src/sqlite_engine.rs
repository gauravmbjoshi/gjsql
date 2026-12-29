use crate::error::{PgForgeError, PgResult};
use crate::manager::{quote_ident, quote_literal};
use crate::types::*;
use rusqlite::{types::ValueRef, Connection};
use std::collections::HashMap;
use std::path::Path;
use std::time::Instant;

fn open_sqlite(profile: &ConnectionProfile) -> PgResult<Connection> {
    let path = profile
        .file_path
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&profile.database);
    if path.trim().is_empty() {
        return Err(PgForgeError::InvalidInput(
            "SQLite database file path is required".to_string(),
        ));
    }
    let conn = if profile.read_only {
        Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_URI,
        )
    } else {
        Connection::open(path)
    }
    .map_err(|e| PgForgeError::ConnectionFailed(format!("SQLite open failed: {e}")))?;
    let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
    Ok(conn)
}

fn value_ref_to_string(v: ValueRef<'_>) -> Option<String> {
    match v {
        ValueRef::Null => None,
        ValueRef::Integer(i) => Some(i.to_string()),
        ValueRef::Real(f) => Some(f.to_string()),
        ValueRef::Text(bytes) => Some(String::from_utf8_lossy(bytes).to_string()),
        ValueRef::Blob(bytes) => Some(format!("<BLOB {} bytes>", bytes.len())),
    }
}

fn sqlite_db_name(profile: &ConnectionProfile) -> String {
    let path = profile
        .file_path
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&profile.database);
    Path::new(path)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "main".to_string())
}

pub async fn test_connection(profile: ConnectionProfile) -> PgResult<TestConnectionResult> {
    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let conn = open_sqlite(&profile)?;
        let ver: String = conn
            .query_row("SELECT sqlite_version()", [], |r| r.get(0))
            .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;
        Ok(TestConnectionResult {
            ok: true,
            latency_ms: start.elapsed().as_millis() as u64,
            server_version: format!("SQLite {ver}"),
            current_database: sqlite_db_name(&profile),
            current_user: "local".to_string(),
        })
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}

pub async fn connect(profile: ConnectionProfile) -> PgResult<ConnectResponse> {
    tokio::task::spawn_blocking(move || {
        let conn = open_sqlite(&profile)?;
        let ver: String = conn
            .query_row("SELECT sqlite_version()", [], |r| r.get(0))
            .unwrap_or_else(|_| "3".to_string());
        let db_name = sqlite_db_name(&profile);
        let path = profile
            .file_path
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&profile.database);
        let size_bytes = std::fs::metadata(path).map(|m| m.len() as i64).unwrap_or(0);
        let size_pretty = if size_bytes > 1_048_576 {
            format!("{:.1} MB", size_bytes as f64 / 1_048_576.0)
        } else {
            format!("{} kB", (size_bytes / 1024).max(1))
        };
        Ok(ConnectResponse {
            connection_id: profile.id.clone(),
            database: db_name.clone(),
            server_version: format!("SQLite {ver}"),
            server_version_num: 3,
            is_superuser: true,
            databases: vec![DatabaseInfo {
                name: db_name,
                owner: "local".to_string(),
                encoding: "UTF-8".to_string(),
                size_bytes,
                size_pretty,
                is_template: false,
                allow_connections: true,
                active_connections: 1,
            }],
        })
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}

pub async fn list_schemas(profile: ConnectionProfile) -> PgResult<Vec<SchemaOverview>> {
    tokio::task::spawn_blocking(move || {
        let conn = open_sqlite(&profile)?;
        let mut tables = Vec::new();
        let mut views = Vec::new();

        let mut stmt = conn
            .prepare(
                "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
            )
            .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                ))
            })
            .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;

        let items: Vec<(String, String, Option<String>)> = rows.flatten().collect();
        drop(stmt);

        for (kind, name, sql_def) in items {
            if kind == "table" {
                let est: i64 = conn
                    .query_row(
                        &format!("SELECT count(*) FROM {}", quote_ident(&name)),
                        [],
                        |r| r.get(0),
                    )
                    .unwrap_or(0);
                let has_pk = fetch_columns_sync(&conn, &name)
                    .map(|cols| cols.iter().any(|c| c.is_primary_key))
                    .unwrap_or(false);
                tables.push(TableSummary {
                    schema: "main".to_string(),
                    name,
                    owner: "local".to_string(),
                    row_estimate: est,
                    total_size: "—".to_string(),
                    total_size_bytes: 0,
                    comment: None,
                    has_primary_key: has_pk,
                });
            } else if kind == "view" {
                views.push(ViewSummary {
                    schema: "main".to_string(),
                    name,
                    owner: "local".to_string(),
                    is_materialized: false,
                    definition: sql_def,
                });
            }
        }

        Ok(vec![SchemaOverview {
            name: "main".to_string(),
            owner: "local".to_string(),
            tables,
            views,
            materialized_views: Vec::new(),
            functions: Vec::new(),
            sequences: Vec::new(),
            custom_types: Vec::new(),
        }])
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}

fn fetch_columns_sync(conn: &Connection, table: &str) -> PgResult<Vec<ColumnDetail>> {
    let mut fk_map: HashMap<String, String> = HashMap::new();
    if let Ok(mut fk_stmt) = conn.prepare(&format!("PRAGMA foreign_key_list({})", quote_ident(table)))
    {
        if let Ok(rows) = fk_stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(3)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(4)?,
            ))
        }) {
            for (from_col, ref_tbl, to_col) in rows.flatten() {
                fk_map.insert(from_col, format!("main.{ref_tbl}({to_col})"));
            }
        }
    }

    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({})", quote_ident(table)))
        .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;
    let rows = stmt
        .query_map([], |r| {
            let cid: i32 = r.get(0)?;
            let name: String = r.get(1)?;
            let dtype: String = r.get::<_, Option<String>>(2)?.unwrap_or_else(|| "TEXT".to_string());
            let notnull: i32 = r.get(3)?;
            let dflt: Option<String> = r.get(4)?;
            let pk: i32 = r.get(5)?;
            let fk_target = fk_map.get(&name).cloned();
            Ok(ColumnDetail {
                name,
                ordinal_position: cid + 1,
                data_type: if dtype.is_empty() { "TEXT".to_string() } else { dtype.clone() },
                udt_name: dtype.to_lowercase(),
                is_nullable: notnull == 0 && pk == 0,
                default_value: dflt,
                is_primary_key: pk > 0,
                is_foreign_key: fk_target.is_some(),
                fk_target,
                comment: None,
                max_length: None,
            })
        })
        .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;

    Ok(rows.flatten().collect())
}

pub async fn get_table_detail(profile: ConnectionProfile, table: String) -> PgResult<TableDetail> {
    tokio::task::spawn_blocking(move || {
        let conn = open_sqlite(&profile)?;
        let columns = fetch_columns_sync(&conn, &table)?;
        let ddl: String = conn
            .query_row(
                "SELECT COALESCE(sql, '') FROM sqlite_master WHERE type = 'table' AND name = ?1",
                [&table],
                |r| r.get(0),
            )
            .unwrap_or_default();
        let row_est: i64 = conn
            .query_row(
                &format!("SELECT count(*) FROM {}", quote_ident(&table)),
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let mut indexes = Vec::new();
        if let Ok(mut idx_stmt) = conn.prepare(
            "SELECT name, COALESCE(sql, '') FROM sqlite_master WHERE type = 'index' AND tbl_name = ?1",
        ) {
            if let Ok(rows) = idx_stmt.query_map([&table], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            }) {
                for (name, def) in rows.flatten() {
                    let is_unique = def.to_uppercase().contains("UNIQUE");
                    indexes.push(IndexDetail {
                        name,
                        method: "btree".to_string(),
                        is_unique,
                        is_primary: false,
                        is_valid: true,
                        size_pretty: "—".to_string(),
                        scans: 0,
                        definition: def,
                    });
                }
            }
        }

        Ok(TableDetail {
            schema: "main".to_string(),
            name: table,
            owner: "local".to_string(),
            comment: None,
            columns,
            constraints: Vec::new(),
            indexes,
            triggers: Vec::new(),
            stats: TableStats {
                row_estimate: row_est,
                live_tuples: row_est,
                dead_tuples: 0,
                table_size: "—".to_string(),
                index_size: "—".to_string(),
                toast_size: "—".to_string(),
                total_size: "—".to_string(),
                seq_scans: 0,
                idx_scans: 0,
                last_vacuum: None,
                last_autovacuum: None,
                last_analyze: None,
            },
            ddl: if ddl.ends_with(';') { ddl } else { format!("{ddl};") },
        })
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}

pub async fn get_erd_graph(profile: ConnectionProfile) -> PgResult<ErdGraph> {
    tokio::task::spawn_blocking(move || {
        let conn = open_sqlite(&profile)?;
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
            .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;
        let table_names: Vec<String> = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?
            .flatten()
            .collect();
        drop(stmt);

        let mut tables = Vec::new();
        let mut relations = Vec::new();
        for tname in &table_names {
            let cols = fetch_columns_sync(&conn, tname)?;
            tables.push(ErdTable {
                schema: "main".to_string(),
                name: tname.clone(),
                columns: cols
                    .into_iter()
                    .map(|c| ErdColumn {
                        name: c.name,
                        data_type: c.data_type,
                        is_primary_key: c.is_primary_key,
                        is_foreign_key: c.is_foreign_key,
                        is_nullable: c.is_nullable,
                    })
                    .collect(),
            });

            if let Ok(mut fk_stmt) = conn.prepare(&format!("PRAGMA foreign_key_list({})", quote_ident(tname))) {
                if let Ok(rows) = fk_stmt.query_map([], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                    ))
                }) {
                    for (id, target_tbl, src_col, tgt_col) in rows.flatten() {
                        relations.push(ErdRelation {
                            constraint_name: format!("fk_{tname}_{id}"),
                            source_schema: "main".to_string(),
                            source_table: tname.clone(),
                            source_column: src_col,
                            target_schema: "main".to_string(),
                            target_table: target_tbl,
                            target_column: tgt_col,
                        });
                    }
                }
            }
        }
        Ok(ErdGraph { tables, relations })
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}

pub async fn get_autocomplete(profile: ConnectionProfile) -> PgResult<AutocompleteSchema> {
    tokio::task::spawn_blocking(move || {
        let conn = open_sqlite(&profile)?;
        let mut tables_map: HashMap<String, Vec<String>> = HashMap::new();
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'")
            .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;
        let names: Vec<String> = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?
            .flatten()
            .collect();
        drop(stmt);

        for name in names {
            if let Ok(cols) = fetch_columns_sync(&conn, &name) {
                let col_names: Vec<String> = cols.into_iter().map(|c| c.name).collect();
                tables_map.insert(format!("main.{name}"), col_names.clone());
                tables_map.insert(name, col_names);
            }
        }
        Ok(AutocompleteSchema {
            schemas: vec!["main".to_string()],
            tables: tables_map,
        })
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}

pub async fn execute_sql(
    profile: ConnectionProfile,
    sql: String,
    query_id: String,
    max_rows: usize,
) -> PgResult<QueryResult> {
    tokio::task::spawn_blocking(move || {
        let conn = open_sqlite(&profile)?;
        let start = Instant::now();
        let trimmed = sql.trim();

        let mut stmt = conn.prepare(trimmed).map_err(|e| PgForgeError::QueryError {
            message: e.to_string(),
            detail: None,
            hint: None,
            code: Some("SQLITE".to_string()),
            position: None,
        })?;

        let col_count = stmt.column_count();
        if col_count > 0 {
            let columns: Vec<QueryColumn> = (0..col_count)
                .map(|i| QueryColumn {
                    name: stmt.column_name(i).unwrap_or("col").to_string(),
                    type_oid: 0,
                    type_name: "sqlite".to_string(),
                })
                .collect();

            let mut rows_out = Vec::new();
            let mut truncated = false;
            let mut raw_rows = stmt.query([]).map_err(|e| PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("SQLITE".to_string()),
                position: None,
            })?;

            while let Some(r) = raw_rows.next().map_err(|e| PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("SQLITE".to_string()),
                position: None,
            })? {
                if rows_out.len() < max_rows {
                    let mut vals = Vec::with_capacity(col_count);
                    for i in 0..col_count {
                        vals.push(r.get_ref(i).ok().and_then(value_ref_to_string));
                    }
                    rows_out.push(vals);
                } else {
                    truncated = true;
                    break;
                }
            }

            let row_count = rows_out.len();
            Ok(QueryResult {
                query_id,
                columns,
                rows: rows_out,
                row_count,
                rows_affected: None,
                execution_time_ms: start.elapsed().as_secs_f64() * 1000.0,
                truncated,
                notices: Vec::new(),
                command_tag: format!("SELECT {row_count}"),
            })
        } else {
            drop(stmt);
            conn.execute_batch(trimmed).map_err(|e| PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("SQLITE".to_string()),
                position: None,
            })?;
            let changes = conn.changes();
            Ok(QueryResult {
                query_id,
                columns: Vec::new(),
                rows: Vec::new(),
                row_count: 0,
                rows_affected: Some(changes),
                execution_time_ms: start.elapsed().as_secs_f64() * 1000.0,
                truncated: false,
                notices: Vec::new(),
                command_tag: format!("OK ({changes} rows affected)"),
            })
        }
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}

pub async fn fetch_table_data(
    profile: ConnectionProfile,
    req: TableDataRequest,
) -> PgResult<TableDataResponse> {
    tokio::task::spawn_blocking(move || {
        let conn = open_sqlite(&profile)?;
        let columns = fetch_columns_sync(&conn, &req.table)?;
        let primary_keys: Vec<String> = columns
            .iter()
            .filter(|c| c.is_primary_key)
            .map(|c| c.name.clone())
            .collect();

        let qtable = quote_ident(&req.table);
        let mut sql = format!("SELECT * FROM {qtable}");
        if let Some(w) = req.where_clause.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            sql.push_str(" WHERE ");
            sql.push_str(w);
        }
        if let Some(col) = req.order_by.as_deref().filter(|s| !s.is_empty()) {
            if columns.iter().any(|c| c.name == col) {
                let dir = match req.order_dir.as_deref() {
                    Some("desc") | Some("DESC") => "DESC",
                    _ => "ASC",
                };
                sql.push_str(&format!(" ORDER BY {} {dir}", quote_ident(col)));
            }
        }
        let limit = req.limit.clamp(1, 5000);
        let offset = req.offset.max(0);
        sql.push_str(&format!(" LIMIT {limit} OFFSET {offset}"));

        let start = Instant::now();
        let mut stmt = conn.prepare(&sql).map_err(|e| PgForgeError::QueryError {
            message: e.to_string(),
            detail: None,
            hint: None,
            code: Some("SQLITE".to_string()),
            position: None,
        })?;
        let col_count = stmt.column_count();
        let qcols: Vec<QueryColumn> = (0..col_count)
            .map(|i| {
                let cname = stmt.column_name(i).unwrap_or("col").to_string();
                let tname = columns
                    .iter()
                    .find(|c| c.name == cname)
                    .map(|c| c.data_type.clone())
                    .unwrap_or_else(|| "text".to_string());
                QueryColumn {
                    name: cname,
                    type_oid: 0,
                    type_name: tname,
                }
            })
            .collect();

        let mut rows_out = Vec::new();
        let mut raw_rows = stmt.query([]).map_err(|e| PgForgeError::QueryError {
            message: e.to_string(),
            detail: None,
            hint: None,
            code: Some("SQLITE".to_string()),
            position: None,
        })?;
        while let Some(r) = raw_rows.next().map_err(|e| PgForgeError::QueryError {
            message: e.to_string(),
            detail: None,
            hint: None,
            code: Some("SQLITE".to_string()),
            position: None,
        })? {
            let mut vals = Vec::with_capacity(col_count);
            for i in 0..col_count {
                vals.push(r.get_ref(i).ok().and_then(value_ref_to_string));
            }
            rows_out.push(vals);
        }
        let row_count = rows_out.len();
        let elapsed = start.elapsed().as_secs_f64() * 1000.0;

        let total_estimate: i64 = conn
            .query_row(&format!("SELECT count(*) FROM {qtable}"), [], |r| r.get(0))
            .unwrap_or(row_count as i64);

        Ok(TableDataResponse {
            columns,
            result: QueryResult {
                query_id: uuid::Uuid::new_v4().to_string(),
                columns: qcols,
                rows: rows_out,
                row_count,
                rows_affected: None,
                execution_time_ms: elapsed,
                truncated: false,
                notices: Vec::new(),
                command_tag: format!("SELECT {row_count}"),
            },
            total_estimate,
            primary_keys,
        })
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}

pub async fn apply_table_edits(
    profile: ConnectionProfile,
    req: ApplyTableEditsRequest,
) -> PgResult<ApplyTableEditsResult> {
    if profile.read_only {
        return Err(PgForgeError::ReadOnlyViolation);
    }
    tokio::task::spawn_blocking(move || {
        let mut conn = open_sqlite(&profile)?;
        let start = Instant::now();
        let qtable = quote_ident(&req.table);
        let tx = conn
            .transaction()
            .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;

        let mut updated = 0u64;
        let mut inserted = 0u64;
        let mut deleted = 0u64;
        let mut executed_sql = Vec::new();

        let lit = |v: &Option<String>| match v {
            None => "NULL".to_string(),
            Some(s) => quote_literal(s),
        };

        for upd in &req.updates {
            if upd.changes.is_empty() || upd.pk_values.is_empty() {
                continue;
            }
            let sets: Vec<String> = upd
                .changes
                .iter()
                .map(|(k, v)| format!("{} = {}", quote_ident(k), lit(v)))
                .collect();
            let wheres: Vec<String> = upd
                .pk_values
                .iter()
                .map(|(k, v)| match v {
                    None => format!("{} IS NULL", quote_ident(k)),
                    Some(_) => format!("{} = {}", quote_ident(k), lit(v)),
                })
                .collect();
            let stmt = format!("UPDATE {qtable} SET {} WHERE {};", sets.join(", "), wheres.join(" AND "));
            updated += tx.execute(&stmt, []).map_err(|e| PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("SQLITE".to_string()),
                position: None,
            })? as u64;
            executed_sql.push(stmt);
        }

        for ins in &req.inserts {
            if ins.is_empty() {
                continue;
            }
            let cols: Vec<String> = ins.keys().map(|k| quote_ident(k)).collect();
            let vals: Vec<String> = ins.values().map(lit).collect();
            let stmt = format!("INSERT INTO {qtable} ({}) VALUES ({});", cols.join(", "), vals.join(", "));
            inserted += tx.execute(&stmt, []).map_err(|e| PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("SQLITE".to_string()),
                position: None,
            })? as u64;
            executed_sql.push(stmt);
        }

        for del in &req.deletes {
            if del.pk_values.is_empty() {
                continue;
            }
            let wheres: Vec<String> = del
                .pk_values
                .iter()
                .map(|(k, v)| match v {
                    None => format!("{} IS NULL", quote_ident(k)),
                    Some(_) => format!("{} = {}", quote_ident(k), lit(v)),
                })
                .collect();
            let stmt = format!("DELETE FROM {qtable} WHERE {};", wheres.join(" AND "));
            deleted += tx.execute(&stmt, []).map_err(|e| PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("SQLITE".to_string()),
                position: None,
            })? as u64;
            executed_sql.push(stmt);
        }

        tx.commit()
            .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;

        Ok(ApplyTableEditsResult {
            updated,
            inserted,
            deleted,
            executed_sql,
            execution_time_ms: start.elapsed().as_secs_f64() * 1000.0,
        })
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}

pub async fn explain_sql(profile: ConnectionProfile, sql: String) -> PgResult<ExplainResult> {
    tokio::task::spawn_blocking(move || {
        let conn = open_sqlite(&profile)?;
        let start = Instant::now();
        let cleaned = sql.trim().trim_end_matches(';');
        let mut stmt = conn
            .prepare(&format!("EXPLAIN QUERY PLAN {cleaned}"))
            .map_err(|e| PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("SQLITE".to_string()),
                position: None,
            })?;
        let details: Vec<String> = stmt
            .query_map([], |r| r.get::<_, String>(3))
            .map_err(|e| PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("SQLITE".to_string()),
                position: None,
            })?
            .flatten()
            .collect();
        let elapsed = start.elapsed().as_secs_f64() * 1000.0;
        let children: Vec<serde_json::Value> = details
            .into_iter()
            .map(|d| {
                serde_json::json!({
                    "Node Type": d,
                    "Actual Total Time": elapsed,
                    "Plan Rows": 1
                })
            })
            .collect();
        let plan_json = serde_json::json!([{
            "Execution Time": elapsed,
            "Plan": {
                "Node Type": "SQLite Query Plan",
                "Actual Total Time": elapsed,
                "Plans": children
            }
        }]);
        Ok(ExplainResult {
            plan_json,
            execution_time_ms: elapsed,
            planning_time_ms: None,
            total_cost: None,
        })
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}
