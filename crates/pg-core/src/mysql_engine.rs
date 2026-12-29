use crate::error::{PgForgeError, PgResult};
use crate::manager::quote_literal;
use crate::types::*;
use mysql_async::prelude::*;
use mysql_async::{Conn, OptsBuilder, Row, Value};
use std::collections::HashMap;
use std::time::Instant;

fn quote_mysql_ident(ident: &str) -> String {
    format!("`{}`", ident.replace('`', "``"))
}

fn mysql_val_to_string(v: &Value) -> Option<String> {
    match v {
        Value::NULL => None,
        Value::Bytes(b) => Some(String::from_utf8_lossy(b).to_string()),
        Value::Int(i) => Some(i.to_string()),
        Value::UInt(u) => Some(u.to_string()),
        Value::Float(f) => Some(f.to_string()),
        Value::Double(d) => Some(d.to_string()),
        Value::Date(y, m, d, h, min, s, us) => {
            if *h == 0 && *min == 0 && *s == 0 && *us == 0 {
                Some(format!("{y:04}-{m:02}-{d:02}"))
            } else {
                Some(format!("{y:04}-{m:02}-{d:02} {h:02}:{min:02}:{s:02}"))
            }
        }
        Value::Time(neg, days, h, m, s, _) => {
            let sign = if *neg { "-" } else { "" };
            let total_h = (*days as u64) * 24 + (*h as u64);
            Some(format!("{sign}{total_h:02}:{m:02}:{s:02}"))
        }
    }
}

async fn open_mysql(profile: &ConnectionProfile, db_override: Option<&str>) -> PgResult<Conn> {
    let mut builder = OptsBuilder::default()
        .ip_or_hostname(profile.host.clone())
        .tcp_port(profile.port)
        .user(Some(profile.username.clone()));

    if !profile.password.is_empty() {
        builder = builder.pass(Some(profile.password.clone()));
    }
    let db = db_override.unwrap_or(&profile.database);
    if !db.is_empty() {
        builder = builder.db_name(Some(db.to_string()));
    }

    Conn::new(builder)
        .await
        .map_err(|e| PgForgeError::ConnectionFailed(format!("MySQL connection failed: {e}")))
}

pub async fn test_connection(profile: &ConnectionProfile) -> PgResult<TestConnectionResult> {
    let start = Instant::now();
    let mut conn = open_mysql(profile, None).await?;
    let row: Option<(String, Option<String>, String)> = conn
        .query_first("SELECT VERSION(), DATABASE(), CURRENT_USER()")
        .await
        .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;
    let (ver, db, user) = row.unwrap_or_else(|| ("MySQL".to_string(), None, profile.username.clone()));
    let _ = conn.disconnect().await;
    Ok(TestConnectionResult {
        ok: true,
        latency_ms: start.elapsed().as_millis() as u64,
        server_version: format!("MySQL {ver}"),
        current_database: db.unwrap_or_else(|| profile.database.clone()),
        current_user: user,
    })
}

pub async fn list_databases_with_conn(conn: &mut Conn) -> PgResult<Vec<DatabaseInfo>> {
    let rows: Vec<Row> = conn
        .query(
            r#"
            SELECT
                s.SCHEMA_NAME,
                s.DEFAULT_CHARACTER_SET_NAME,
                COALESCE(SUM(t.DATA_LENGTH + t.INDEX_LENGTH), 0) AS size_bytes
            FROM information_schema.SCHEMATA s
            LEFT JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = s.SCHEMA_NAME
            WHERE s.SCHEMA_NAME NOT IN ('information_schema', 'performance_schema', 'sys')
            GROUP BY s.SCHEMA_NAME, s.DEFAULT_CHARACTER_SET_NAME
            ORDER BY s.SCHEMA_NAME
            "#,
        )
        .await
        .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;

    let mut out = Vec::new();
    for r in rows {
        let name: String = r.get(0).unwrap_or_default();
        let encoding: String = r.get(1).unwrap_or_else(|| "utf8mb4".to_string());
        let size_bytes: i64 = r
            .as_ref(2)
            .and_then(mysql_val_to_string)
            .and_then(|s| s.parse::<f64>().ok())
            .map(|f| f as i64)
            .unwrap_or(0);
        let size_pretty = if size_bytes > 1_048_576 {
            format!("{:.1} MB", size_bytes as f64 / 1_048_576.0)
        } else {
            format!("{} kB", (size_bytes / 1024).max(1))
        };
        out.push(DatabaseInfo {
            name,
            owner: "mysql".to_string(),
            encoding,
            size_bytes,
            size_pretty,
            is_template: false,
            allow_connections: true,
            active_connections: 1,
        });
    }
    Ok(out)
}

pub async fn connect(
    profile: &ConnectionProfile,
    db_override: Option<&str>,
) -> PgResult<ConnectResponse> {
    let target_db = db_override
        .filter(|s| !s.is_empty())
        .unwrap_or(&profile.database)
        .to_string();
    let mut conn = open_mysql(profile, Some(&target_db)).await?;
    let ver: String = conn
        .query_first("SELECT VERSION()")
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| "8.0".to_string());
    let databases = list_databases_with_conn(&mut conn).await?;
    let active_db = if !target_db.is_empty() {
        target_db
    } else {
        databases
            .first()
            .map(|d| d.name.clone())
            .unwrap_or_else(|| "mysql".to_string())
    };
    let _ = conn.disconnect().await;

    Ok(ConnectResponse {
        connection_id: profile.id.clone(),
        database: active_db,
        server_version: format!("MySQL {ver}"),
        server_version_num: 80000,
        is_superuser: true,
        databases,
    })
}

pub async fn list_databases(profile: &ConnectionProfile, database: &str) -> PgResult<Vec<DatabaseInfo>> {
    let mut conn = open_mysql(profile, Some(database)).await?;
    let dbs = list_databases_with_conn(&mut conn).await?;
    let _ = conn.disconnect().await;
    Ok(dbs)
}

pub async fn list_schemas(
    profile: &ConnectionProfile,
    database: &str,
) -> PgResult<Vec<SchemaOverview>> {
    let mut conn = open_mysql(profile, Some(database)).await?;
    let rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT
                TABLE_NAME,
                TABLE_TYPE,
                COALESCE(TABLE_ROWS, 0) AS row_est,
                COALESCE(DATA_LENGTH + INDEX_LENGTH, 0) AS total_bytes,
                TABLE_COMMENT
            FROM information_schema.TABLES
            WHERE TABLE_SCHEMA = ?
            ORDER BY TABLE_NAME
            "#,
            (database,),
        )
        .await
        .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;

    let mut tables = Vec::new();
    let mut views = Vec::new();
    for r in rows {
        let name: String = r.get(0).unwrap_or_default();
        let ttype: String = r.get(1).unwrap_or_default();
        let row_est: i64 = r
            .as_ref(2)
            .and_then(mysql_val_to_string)
            .and_then(|s| s.parse::<i64>().ok())
            .unwrap_or(0);
        let bytes: i64 = r
            .as_ref(3)
            .and_then(mysql_val_to_string)
            .and_then(|s| s.parse::<i64>().ok())
            .unwrap_or(0);
        let comment: Option<String> = r.get::<Option<String>, _>(4).flatten().filter(|s| !s.is_empty());
        let size_pretty = if bytes > 1_048_576 {
            format!("{:.1} MB", bytes as f64 / 1_048_576.0)
        } else {
            format!("{} kB", (bytes / 1024).max(1))
        };

        if ttype.eq_ignore_ascii_case("VIEW") {
            views.push(ViewSummary {
                schema: database.to_string(),
                name,
                owner: profile.username.clone(),
                is_materialized: false,
                definition: None,
            });
        } else {
            tables.push(TableSummary {
                schema: database.to_string(),
                name,
                owner: profile.username.clone(),
                row_estimate: row_est,
                total_size: size_pretty,
                total_size_bytes: bytes,
                comment,
                has_primary_key: true,
            });
        }
    }

    let _ = conn.disconnect().await;
    Ok(vec![SchemaOverview {
        name: database.to_string(),
        owner: profile.username.clone(),
        tables,
        views,
        materialized_views: Vec::new(),
        functions: Vec::new(),
        sequences: Vec::new(),
        custom_types: Vec::new(),
    }])
}

async fn fetch_columns_mysql(
    conn: &mut Conn,
    database: &str,
    table: &str,
) -> PgResult<Vec<ColumnDetail>> {
    let rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT
                COLUMN_NAME,
                ORDINAL_POSITION,
                COLUMN_TYPE,
                DATA_TYPE,
                IS_NULLABLE,
                COLUMN_DEFAULT,
                COLUMN_KEY,
                COLUMN_COMMENT
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
            ORDER BY ORDINAL_POSITION
            "#,
            (database, table),
        )
        .await
        .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;

    let mut out = Vec::new();
    for r in rows {
        let name: String = r.get(0).unwrap_or_default();
        let pos: i32 = r
            .as_ref(1)
            .and_then(mysql_val_to_string)
            .and_then(|s| s.parse::<i32>().ok())
            .unwrap_or(1);
        let col_type: String = r.get(2).unwrap_or_else(|| "text".to_string());
        let data_type: String = r.get(3).unwrap_or_else(|| "text".to_string());
        let is_null: String = r.get(4).unwrap_or_else(|| "YES".to_string());
        let def: Option<String> = r.as_ref(5).and_then(mysql_val_to_string);
        let col_key: String = r.get(6).unwrap_or_default();
        let comment: Option<String> = r.get::<Option<String>, _>(7).flatten().filter(|s| !s.is_empty());

        out.push(ColumnDetail {
            name,
            ordinal_position: pos,
            data_type: col_type,
            udt_name: data_type,
            is_nullable: is_null.eq_ignore_ascii_case("YES"),
            default_value: def,
            is_primary_key: col_key == "PRI",
            is_foreign_key: col_key == "MUL",
            fk_target: None,
            comment,
            max_length: None,
        });
    }
    Ok(out)
}

pub async fn get_table_detail(
    profile: &ConnectionProfile,
    database: &str,
    table: &str,
) -> PgResult<TableDetail> {
    let mut conn = open_mysql(profile, Some(database)).await?;
    let columns = fetch_columns_mysql(&mut conn, database, table).await?;
    let ddl_row: Option<Row> = conn
        .query_first(format!(
            "SHOW CREATE TABLE {}.{}",
            quote_mysql_ident(database),
            quote_mysql_ident(table)
        ))
        .await
        .ok()
        .flatten();
    let ddl = ddl_row
        .and_then(|r| r.as_ref(1).and_then(mysql_val_to_string))
        .unwrap_or_default();

    let _ = conn.disconnect().await;
    Ok(TableDetail {
        schema: database.to_string(),
        name: table.to_string(),
        owner: profile.username.clone(),
        comment: None,
        columns,
        constraints: Vec::new(),
        indexes: Vec::new(),
        triggers: Vec::new(),
        stats: TableStats {
            row_estimate: 0,
            live_tuples: 0,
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
}

pub async fn get_erd_graph(profile: &ConnectionProfile, database: &str) -> PgResult<ErdGraph> {
    let mut conn = open_mysql(profile, Some(database)).await?;
    let col_rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, COLUMN_KEY, IS_NULLABLE
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = ?
            ORDER BY TABLE_NAME, ORDINAL_POSITION
            "#,
            (database,),
        )
        .await
        .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;

    let mut map: HashMap<String, ErdTable> = HashMap::new();
    let mut order = Vec::new();
    for r in col_rows {
        let tbl: String = r.get(0).unwrap_or_default();
        if !map.contains_key(&tbl) {
            order.push(tbl.clone());
            map.insert(
                tbl.clone(),
                ErdTable {
                    schema: database.to_string(),
                    name: tbl.clone(),
                    columns: Vec::new(),
                },
            );
        }
        if let Some(t) = map.get_mut(&tbl) {
            let key: String = r.get(3).unwrap_or_default();
            let nullable: String = r.get(4).unwrap_or_else(|| "YES".to_string());
            t.columns.push(ErdColumn {
                name: r.get(1).unwrap_or_default(),
                data_type: r.get(2).unwrap_or_default(),
                is_primary_key: key == "PRI",
                is_foreign_key: key == "MUL",
                is_nullable: nullable.eq_ignore_ascii_case("YES"),
            });
        }
    }

    let rel_rows: Vec<Row> = conn
        .exec(
            r#"
            SELECT CONSTRAINT_NAME, TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_SCHEMA, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME
            FROM information_schema.KEY_COLUMN_USAGE
            WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL
            "#,
            (database,),
        )
        .await
        .unwrap_or_default();

    let relations = rel_rows
        .into_iter()
        .map(|r| ErdRelation {
            constraint_name: r.get(0).unwrap_or_default(),
            source_schema: database.to_string(),
            source_table: r.get(1).unwrap_or_default(),
            source_column: r.get(2).unwrap_or_default(),
            target_schema: r.get(3).unwrap_or_else(|| database.to_string()),
            target_table: r.get(4).unwrap_or_default(),
            target_column: r.get(5).unwrap_or_default(),
        })
        .collect();

    let _ = conn.disconnect().await;
    Ok(ErdGraph {
        tables: order.into_iter().filter_map(|k| map.remove(&k)).collect(),
        relations,
    })
}

pub async fn get_autocomplete(
    profile: &ConnectionProfile,
    database: &str,
) -> PgResult<AutocompleteSchema> {
    let mut conn = open_mysql(profile, Some(database)).await?;
    let rows: Vec<Row> = conn
        .exec(
            "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION",
            (database,),
        )
        .await
        .unwrap_or_default();
    let mut tables: HashMap<String, Vec<String>> = HashMap::new();
    for r in rows {
        let t: String = r.get(0).unwrap_or_default();
        let c: String = r.get(1).unwrap_or_default();
        tables.entry(format!("{database}.{t}")).or_default().push(c.clone());
        tables.entry(t).or_default().push(c);
    }
    let _ = conn.disconnect().await;
    Ok(AutocompleteSchema {
        schemas: vec![database.to_string()],
        tables,
    })
}

pub async fn execute_sql(
    profile: &ConnectionProfile,
    database: &str,
    sql: &str,
    query_id: String,
    max_rows: usize,
) -> PgResult<QueryResult> {
    let mut conn = open_mysql(profile, Some(database)).await?;
    let start = Instant::now();
    let mut result_set = conn
        .query_iter(sql)
        .await
        .map_err(|e| PgForgeError::QueryError {
            message: e.to_string(),
            detail: None,
            hint: None,
            code: Some("MYSQL".to_string()),
            position: None,
        })?;

    let cols_meta: Vec<QueryColumn> = result_set
        .columns()
        .map(|cols| {
            cols.iter()
                .map(|c| QueryColumn {
                    name: c.name_str().to_string(),
                    type_oid: 0,
                    type_name: format!("{:?}", c.column_type()).to_lowercase(),
                })
                .collect()
        })
        .unwrap_or_default();

    let mut rows_out = Vec::new();
    let mut truncated = false;
    let raw_rows: Vec<Row> = result_set.collect().await.unwrap_or_default();
    let affected = conn.affected_rows();

    for r in raw_rows {
        if rows_out.len() < max_rows {
            let mut vals = Vec::with_capacity(r.len());
            for i in 0..r.len() {
                vals.push(r.as_ref(i).and_then(mysql_val_to_string));
            }
            rows_out.push(vals);
        } else {
            truncated = true;
            break;
        }
    }

    let elapsed = start.elapsed().as_secs_f64() * 1000.0;
    let row_count = rows_out.len();
    let _ = conn.disconnect().await;

    Ok(QueryResult {
        query_id,
        columns: cols_meta,
        rows: rows_out,
        row_count,
        rows_affected: Some(affected),
        execution_time_ms: elapsed,
        truncated,
        notices: Vec::new(),
        command_tag: if row_count > 0 {
            format!("SELECT {row_count}")
        } else {
            format!("OK ({affected} rows)")
        },
    })
}

pub async fn fetch_table_data(
    profile: &ConnectionProfile,
    req: TableDataRequest,
) -> PgResult<TableDataResponse> {
    let mut conn = open_mysql(profile, Some(&req.database)).await?;
    let columns = fetch_columns_mysql(&mut conn, &req.database, &req.table).await?;
    let primary_keys: Vec<String> = columns
        .iter()
        .filter(|c| c.is_primary_key)
        .map(|c| c.name.clone())
        .collect();

    let qualified = format!(
        "{}.{}",
        quote_mysql_ident(&req.database),
        quote_mysql_ident(&req.table)
    );
    let mut sql = format!("SELECT * FROM {qualified}");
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
            sql.push_str(&format!(" ORDER BY {} {dir}", quote_mysql_ident(col)));
        }
    }
    let limit = req.limit.clamp(1, 5000);
    let offset = req.offset.max(0);
    sql.push_str(&format!(" LIMIT {limit} OFFSET {offset}"));

    let total_estimate: i64 = conn
        .query_first(format!("SELECT COUNT(*) FROM {qualified}"))
        .await
        .ok()
        .flatten()
        .unwrap_or(0);
    let _ = conn.disconnect().await;

    let result = execute_sql(
        profile,
        &req.database,
        &sql,
        uuid::Uuid::new_v4().to_string(),
        limit as usize,
    )
    .await?;

    Ok(TableDataResponse {
        columns,
        result,
        total_estimate,
        primary_keys,
    })
}

pub async fn apply_table_edits(
    profile: &ConnectionProfile,
    req: ApplyTableEditsRequest,
) -> PgResult<ApplyTableEditsResult> {
    if profile.read_only {
        return Err(PgForgeError::ReadOnlyViolation);
    }
    let mut conn = open_mysql(profile, Some(&req.database)).await?;
    let start = Instant::now();
    let qualified = format!(
        "{}.{}",
        quote_mysql_ident(&req.database),
        quote_mysql_ident(&req.table)
    );
    let lit = |v: &Option<String>| match v {
        None => "NULL".to_string(),
        Some(s) => quote_literal(s),
    };

    conn.query_drop("START TRANSACTION")
        .await
        .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;

    let mut updated = 0u64;
    let mut inserted = 0u64;
    let mut deleted = 0u64;
    let mut executed_sql = Vec::new();

    for upd in &req.updates {
        if upd.changes.is_empty() || upd.pk_values.is_empty() {
            continue;
        }
        let sets: Vec<String> = upd
            .changes
            .iter()
            .map(|(k, v)| format!("{} = {}", quote_mysql_ident(k), lit(v)))
            .collect();
        let wheres: Vec<String> = upd
            .pk_values
            .iter()
            .map(|(k, v)| match v {
                None => format!("{} IS NULL", quote_mysql_ident(k)),
                Some(_) => format!("{} = {}", quote_mysql_ident(k), lit(v)),
            })
            .collect();
        let stmt = format!("UPDATE {qualified} SET {} WHERE {};", sets.join(", "), wheres.join(" AND "));
        if let Err(e) = conn.query_drop(&stmt).await {
            let _ = conn.query_drop("ROLLBACK").await;
            return Err(PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("MYSQL".to_string()),
                position: None,
            });
        }
        updated += conn.affected_rows();
        executed_sql.push(stmt);
    }

    for ins in &req.inserts {
        if ins.is_empty() {
            continue;
        }
        let cols: Vec<String> = ins.keys().map(|k| quote_mysql_ident(k)).collect();
        let vals: Vec<String> = ins.values().map(lit).collect();
        let stmt = format!("INSERT INTO {qualified} ({}) VALUES ({});", cols.join(", "), vals.join(", "));
        if let Err(e) = conn.query_drop(&stmt).await {
            let _ = conn.query_drop("ROLLBACK").await;
            return Err(PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("MYSQL".to_string()),
                position: None,
            });
        }
        inserted += conn.affected_rows();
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
                None => format!("{} IS NULL", quote_mysql_ident(k)),
                Some(_) => format!("{} = {}", quote_mysql_ident(k), lit(v)),
            })
            .collect();
        let stmt = format!("DELETE FROM {qualified} WHERE {};", wheres.join(" AND "));
        if let Err(e) = conn.query_drop(&stmt).await {
            let _ = conn.query_drop("ROLLBACK").await;
            return Err(PgForgeError::QueryError {
                message: e.to_string(),
                detail: None,
                hint: None,
                code: Some("MYSQL".to_string()),
                position: None,
            });
        }
        deleted += conn.affected_rows();
        executed_sql.push(stmt);
    }

    conn.query_drop("COMMIT")
        .await
        .map_err(|e| PgForgeError::ConnectionFailed(e.to_string()))?;
    let _ = conn.disconnect().await;

    Ok(ApplyTableEditsResult {
        updated,
        inserted,
        deleted,
        executed_sql,
        execution_time_ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

pub async fn explain_sql(
    profile: &ConnectionProfile,
    database: &str,
    sql: &str,
) -> PgResult<ExplainResult> {
    let mut conn = open_mysql(profile, Some(database)).await?;
    let start = Instant::now();
    let cleaned = sql.trim().trim_end_matches(';');
    let raw: Option<String> = conn
        .query_first(format!("EXPLAIN FORMAT=JSON {cleaned}"))
        .await
        .map_err(|e| PgForgeError::QueryError {
            message: e.to_string(),
            detail: None,
            hint: None,
            code: Some("MYSQL".to_string()),
            position: None,
        })?;
    let elapsed = start.elapsed().as_secs_f64() * 1000.0;
    let _ = conn.disconnect().await;

    let parsed: serde_json::Value = raw
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_else(|| serde_json::json!({ "raw": raw }));

    Ok(ExplainResult {
        plan_json: serde_json::json!([{
            "Execution Time": elapsed,
            "Plan": {
                "Node Type": "MySQL Execution Plan",
                "Actual Total Time": elapsed,
                "Filter": serde_json::to_string(&parsed).unwrap_or_default()
            }
        }]),
        execution_time_ms: elapsed,
        planning_time_ms: None,
        total_cost: None,
    })
}
