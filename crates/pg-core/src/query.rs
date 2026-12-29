use crate::catalog;
use crate::error::{PgForgeError, PgResult};
use crate::manager::{quote_ident, quote_literal, ConnectionManager};
use crate::types::{
    ApplyTableEditsRequest, ApplyTableEditsResult, ExplainResult, QueryColumn, QueryHistoryEntry,
    QueryResult, TableDataRequest, TableDataResponse,
};
use chrono::Utc;
use std::collections::HashMap;
use std::time::Instant;
use tokio_postgres::SimpleQueryMessage;

const DEFAULT_MAX_ROWS: usize = 50_000;

fn is_mutating_sql(sql: &str) -> bool {
    let trimmed = sql.trim_start();
    let first_word = trimmed
        .split_whitespace()
        .next()
        .unwrap_or("")
        .to_uppercase();
    matches!(
        first_word.as_str(),
        "INSERT"
            | "UPDATE"
            | "DELETE"
            | "DROP"
            | "ALTER"
            | "CREATE"
            | "TRUNCATE"
            | "GRANT"
            | "REVOKE"
            | "VACUUM"
            | "REINDEX"
            | "CLUSTER"
            | "COPY"
            | "CALL"
            | "DO"
    )
}

pub async fn execute_sql(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    sql: &str,
    query_id: Option<String>,
    max_rows: Option<usize>,
    record_history: bool,
) -> PgResult<QueryResult> {
    let active = mgr.get_client(connection_id, database).await?;
    if active.read_only && is_mutating_sql(sql) {
        return Err(PgForgeError::ReadOnlyViolation);
    }

    let qid = query_id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let limit = max_rows.unwrap_or(DEFAULT_MAX_ROWS);

    // Try preparing single-statement queries to fetch exact PostgreSQL column type metadata
    let prepared_types: Vec<(u32, String)> = match active.client.prepare(sql).await {
        Ok(stmt) => {
            let mut out = Vec::with_capacity(stmt.columns().len());
            for c in stmt.columns() {
                let oid = c.type_().oid();
                let name = active.resolve_type_name(oid).await;
                out.push((oid, name));
            }
            out
        }
        Err(_) => Vec::new(),
    };

    mgr.register_cancel_token(&qid, active.client.cancel_token())
        .await;
    let start = Instant::now();
    let exec_result = active.client.simple_query(sql).await;
    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;
    mgr.unregister_cancel_token(&qid).await;

    let messages = match exec_result {
        Ok(msgs) => msgs,
        Err(err) => {
            let pg_err = PgForgeError::from_pg(err);
            if record_history {
                let _ = mgr.store.append_history(QueryHistoryEntry {
                    id: qid,
                    connection_id: connection_id.to_string(),
                    database: database.to_string(),
                    sql: sql.to_string(),
                    timestamp: Utc::now().to_rfc3339(),
                    execution_time_ms: elapsed_ms,
                    row_count: 0,
                    success: false,
                    error: Some(pg_err.to_string()),
                });
            }
            return Err(pg_err);
        }
    };

    let mut columns: Vec<QueryColumn> = Vec::new();
    let mut rows: Vec<Vec<Option<String>>> = Vec::new();
    let mut rows_affected: Option<u64> = None;
    let mut truncated = false;
    let mut command_tag = String::new();

    for msg in messages {
        match msg {
            SimpleQueryMessage::RowDescription(desc) => {
                // If multiple result sets are returned in a script, keep the latest result set
                columns.clear();
                rows.clear();
                truncated = false;
                for (idx, col) in desc.iter().enumerate() {
                    let (oid, type_name) = prepared_types
                        .get(idx)
                        .cloned()
                        .unwrap_or_else(|| (25, "text".to_string()));
                    columns.push(QueryColumn {
                        name: col.name().to_string(),
                        type_oid: oid,
                        type_name,
                    });
                }
            }
            SimpleQueryMessage::Row(row) => {
                if columns.is_empty() {
                    for i in 0..row.len() {
                        columns.push(QueryColumn {
                            name: format!("column_{}", i + 1),
                            type_oid: 25,
                            type_name: "text".to_string(),
                        });
                    }
                }
                if rows.len() < limit {
                    let mut values = Vec::with_capacity(row.len());
                    for i in 0..row.len() {
                        values.push(row.get(i).map(|s| s.to_string()));
                    }
                    rows.push(values);
                } else {
                    truncated = true;
                }
            }
            SimpleQueryMessage::CommandComplete(count) => {
                rows_affected = Some(count);
                if command_tag.is_empty() {
                    command_tag = format!("OK ({count} rows)");
                }
            }
            _ => {}
        }
    }

    let row_count = rows.len();
    if command_tag.is_empty() {
        command_tag = if !columns.is_empty() {
            format!("SELECT {row_count}")
        } else {
            "OK".to_string()
        };
    }

    if record_history {
        let _ = mgr.store.append_history(QueryHistoryEntry {
            id: qid.clone(),
            connection_id: connection_id.to_string(),
            database: database.to_string(),
            sql: sql.to_string(),
            timestamp: Utc::now().to_rfc3339(),
            execution_time_ms: elapsed_ms,
            row_count,
            success: true,
            error: None,
        });
    }

    Ok(QueryResult {
        query_id: qid,
        columns,
        rows,
        row_count,
        rows_affected,
        execution_time_ms: elapsed_ms,
        truncated,
        notices: Vec::new(),
        command_tag,
    })
}

pub async fn explain_sql(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    sql: &str,
    analyze: bool,
) -> PgResult<ExplainResult> {
    let active = mgr.get_client(connection_id, database).await?;
    if analyze && active.read_only && is_mutating_sql(sql) {
        return Err(PgForgeError::ReadOnlyViolation);
    }

    let cleaned = sql.trim().trim_end_matches(';');
    let explain_stmt = if analyze {
        format!("EXPLAIN (ANALYZE, BUFFERS, VERBOSE, FORMAT JSON) {cleaned}")
    } else {
        format!("EXPLAIN (VERBOSE, FORMAT JSON) {cleaned}")
    };

    let start = Instant::now();
    let row = active
        .client
        .query_one(&explain_stmt, &[])
        .await
        .map_err(PgForgeError::from_pg)?;
    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;

    let plan_json: serde_json::Value = row.get(0);
    let root = plan_json.as_array().and_then(|arr| arr.first());
    let planning_time_ms = root
        .and_then(|r| r.get("Planning Time"))
        .and_then(|v| v.as_f64());
    let exec_time_ms = root
        .and_then(|r| r.get("Execution Time"))
        .and_then(|v| v.as_f64())
        .unwrap_or(elapsed_ms);
    let total_cost = root
        .and_then(|r| r.get("Plan"))
        .and_then(|p| p.get("Total Cost"))
        .and_then(|v| v.as_f64());

    Ok(ExplainResult {
        plan_json,
        execution_time_ms: exec_time_ms,
        planning_time_ms,
        total_cost,
    })
}

pub async fn fetch_table_data(
    mgr: &ConnectionManager,
    req: TableDataRequest,
) -> PgResult<TableDataResponse> {
    let active = mgr.get_client(&req.connection_id, &req.database).await?;
    let columns = catalog::fetch_table_columns(&active.client, &req.schema, &req.table).await?;
    let primary_keys: Vec<String> = columns
        .iter()
        .filter(|c| c.is_primary_key)
        .map(|c| c.name.clone())
        .collect();

    // Fast row count estimate from pg_class (or exact count when filtered)
    let qualified = format!("{}.{}", quote_ident(&req.schema), quote_ident(&req.table));
    let mut sql = format!("SELECT * FROM {qualified}");

    let where_clean = req
        .where_clause
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if let Some(w) = where_clean {
        sql.push_str(" WHERE ");
        sql.push_str(w);
    }

    if let Some(order_col) = req.order_by.as_deref().filter(|s| !s.is_empty()) {
        // Validate order_col exists in table columns to prevent injection
        if columns.iter().any(|c| c.name == order_col) {
            let dir = match req.order_dir.as_deref() {
                Some("desc") | Some("DESC") => "DESC",
                _ => "ASC",
            };
            sql.push_str(&format!(" ORDER BY {} {dir}", quote_ident(order_col)));
        }
    } else if !primary_keys.is_empty() {
        let pk_order: Vec<String> = primary_keys.iter().map(|pk| quote_ident(pk)).collect();
        sql.push_str(&format!(" ORDER BY {}", pk_order.join(", ")));
    }

    let limit = req.limit.clamp(1, 5000);
    let offset = req.offset.max(0);
    sql.push_str(&format!(" LIMIT {limit} OFFSET {offset}"));

    let result = execute_sql(
        mgr,
        &req.connection_id,
        &req.database,
        &sql,
        None,
        Some(limit as usize),
        false,
    )
    .await?;

    let total_estimate: i64 = if where_clean.is_some() {
        let count_sql = format!("SELECT count(*) FROM {qualified} WHERE {}", where_clean.unwrap());
        active
            .client
            .query_one(&count_sql, &[])
            .await
            .map(|r| r.get::<_, i64>(0))
            .unwrap_or(result.row_count as i64)
    } else {
        let est_row = active
            .client
            .query_opt(
                r#"
                SELECT CASE WHEN c.reltuples < 0 THEN 0::bigint ELSE c.reltuples::bigint END
                FROM pg_catalog.pg_class c
                JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = $1 AND c.relname = $2
                "#,
                &[&req.schema, &req.table],
            )
            .await
            .ok()
            .flatten();
        let est = est_row.map(|r| r.get::<_, i64>(0)).unwrap_or(0);
        if est < 10_000 {
            let exact_sql = format!("SELECT count(*) FROM {qualified}");
            active
                .client
                .query_one(&exact_sql, &[])
                .await
                .map(|r| r.get::<_, i64>(0))
                .unwrap_or(est)
        } else {
            est
        }
    };

    Ok(TableDataResponse {
        columns,
        result,
        total_estimate,
        primary_keys,
    })
}

fn format_sql_value(val: &Option<String>, col_type: Option<&str>) -> String {
    match val {
        None => "NULL".to_string(),
        Some(v) => {
            let lit = quote_literal(v);
            match col_type {
                Some(t) if !t.is_empty() && t != "text" && t != "character varying" => {
                    format!("{lit}::{t}")
                }
                _ => lit,
            }
        }
    }
}

pub async fn apply_table_edits(
    mgr: &ConnectionManager,
    req: ApplyTableEditsRequest,
) -> PgResult<ApplyTableEditsResult> {
    let active = mgr.get_client(&req.connection_id, &req.database).await?;
    if active.read_only {
        return Err(PgForgeError::ReadOnlyViolation);
    }

    let cols = catalog::fetch_table_columns(&active.client, &req.schema, &req.table).await?;
    let col_types: HashMap<String, String> = cols
        .iter()
        .map(|c| (c.name.clone(), c.data_type.clone()))
        .collect();

    let qualified = format!("{}.{}", quote_ident(&req.schema), quote_ident(&req.table));
    let mut statements: Vec<String> = Vec::new();
    let start = Instant::now();

    // Execute inside an explicit transaction
    active
        .client
        .batch_execute("BEGIN")
        .await
        .map_err(PgForgeError::from_pg)?;

    let mut updated: u64 = 0;
    let mut inserted: u64 = 0;
    let mut deleted: u64 = 0;

    let res: PgResult<()> = async {
        for upd in &req.updates {
            if upd.changes.is_empty() || upd.pk_values.is_empty() {
                continue;
            }
            let set_clauses: Vec<String> = upd
                .changes
                .iter()
                .map(|(col, val)| {
                    if !col_types.contains_key(col) {
                        return Err(PgForgeError::InvalidInput(format!("Unknown column: {col}")));
                    }
                    let ctype = col_types.get(col).map(|s| s.as_str());
                    Ok(format!("{} = {}", quote_ident(col), format_sql_value(val, ctype)))
                })
                .collect::<PgResult<Vec<_>>>()?;

            let where_clauses: Vec<String> = upd
                .pk_values
                .iter()
                .map(|(col, val)| {
                    if !col_types.contains_key(col) {
                        return Err(PgForgeError::InvalidInput(format!("Unknown key column: {col}")));
                    }
                    let ctype = col_types.get(col).map(|s| s.as_str());
                    match val {
                        None => Ok(format!("{} IS NULL", quote_ident(col))),
                        Some(_) => Ok(format!(
                            "{} = {}",
                            quote_ident(col),
                            format_sql_value(val, ctype)
                        )),
                    }
                })
                .collect::<PgResult<Vec<_>>>()?;

            let stmt = format!(
                "UPDATE {qualified} SET {} WHERE {};",
                set_clauses.join(", "),
                where_clauses.join(" AND ")
            );
            let affected = active
                .client
                .execute(&stmt, &[])
                .await
                .map_err(PgForgeError::from_pg)?;
            updated += affected;
            statements.push(stmt);
        }

        for ins in &req.inserts {
            if ins.is_empty() {
                continue;
            }
            let mut col_names = Vec::new();
            let mut values = Vec::new();
            for (col, val) in ins {
                if !col_types.contains_key(col) {
                    return Err(PgForgeError::InvalidInput(format!("Unknown column: {col}")));
                }
                let ctype = col_types.get(col).map(|s| s.as_str());
                col_names.push(quote_ident(col));
                values.push(format_sql_value(val, ctype));
            }
            let stmt = format!(
                "INSERT INTO {qualified} ({}) VALUES ({});",
                col_names.join(", "),
                values.join(", ")
            );
            let affected = active
                .client
                .execute(&stmt, &[])
                .await
                .map_err(PgForgeError::from_pg)?;
            inserted += affected;
            statements.push(stmt);
        }

        for del in &req.deletes {
            if del.pk_values.is_empty() {
                continue;
            }
            let where_clauses: Vec<String> = del
                .pk_values
                .iter()
                .map(|(col, val)| {
                    if !col_types.contains_key(col) {
                        return Err(PgForgeError::InvalidInput(format!("Unknown key column: {col}")));
                    }
                    let ctype = col_types.get(col).map(|s| s.as_str());
                    match val {
                        None => Ok(format!("{} IS NULL", quote_ident(col))),
                        Some(_) => Ok(format!(
                            "{} = {}",
                            quote_ident(col),
                            format_sql_value(val, ctype)
                        )),
                    }
                })
                .collect::<PgResult<Vec<_>>>()?;

            let stmt = format!(
                "DELETE FROM {qualified} WHERE {};",
                where_clauses.join(" AND ")
            );
            let affected = active
                .client
                .execute(&stmt, &[])
                .await
                .map_err(PgForgeError::from_pg)?;
            deleted += affected;
            statements.push(stmt);
        }

        Ok(())
    }
    .await;

    match res {
        Ok(()) => {
            active
                .client
                .batch_execute("COMMIT")
                .await
                .map_err(PgForgeError::from_pg)?;
            Ok(ApplyTableEditsResult {
                updated,
                inserted,
                deleted,
                executed_sql: statements,
                execution_time_ms: start.elapsed().as_secs_f64() * 1000.0,
            })
        }
        Err(e) => {
            let _ = active.client.batch_execute("ROLLBACK").await;
            Err(e)
        }
    }
}
