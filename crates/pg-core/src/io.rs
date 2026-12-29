use crate::catalog;
use crate::error::{PgForgeError, PgResult};
use crate::manager::{quote_ident, quote_literal, ConnectionManager};
use crate::types::{BackupRequest, ImportDataRequest, ToolExecutionResult};
use serde::Serialize;
use std::collections::HashMap;
use std::process::Command;
use std::time::Instant;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PgBinariesStatus {
    pub pg_dump: Option<String>,
    pub pg_restore: Option<String>,
    pub psql: Option<String>,
}

fn check_bin(name: &str) -> Option<String> {
    Command::new(name)
        .arg("--version")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
}

pub fn check_pg_binaries() -> PgBinariesStatus {
    PgBinariesStatus {
        pg_dump: check_bin("pg_dump"),
        pg_restore: check_bin("pg_restore"),
        psql: check_bin("psql"),
    }
}

pub async fn run_pg_dump(
    mgr: &ConnectionManager,
    req: BackupRequest,
) -> PgResult<ToolExecutionResult> {
    let profile = mgr.get_profile(&req.connection_id)?;
    let start = Instant::now();

    let fmt_flag = match req.format.as_str() {
        "custom" => "c",
        "tar" => "t",
        "directory" => "d",
        _ => "p",
    };

    let mut args = vec![
        "-h".to_string(),
        profile.host.clone(),
        "-p".to_string(),
        profile.port.to_string(),
        "-U".to_string(),
        profile.username.clone(),
        "-d".to_string(),
        req.database.clone(),
        "-F".to_string(),
        fmt_flag.to_string(),
        "-f".to_string(),
        req.output_path.clone(),
    ];

    if req.schema_only {
        args.push("--schema-only".to_string());
    } else if req.data_only {
        args.push("--data-only".to_string());
    }

    if let Some(schema) = req.schema_filter.as_deref().filter(|s| !s.is_empty()) {
        args.push("-n".to_string());
        args.push(schema.to_string());
    }

    let display_cmd = format!("pg_dump {}", args.join(" "));

    let output = tokio::task::spawn_blocking(move || {
        let mut cmd = Command::new("pg_dump");
        cmd.args(&args);
        if !profile.password.is_empty() {
            cmd.env("PGPASSWORD", &profile.password);
        }
        cmd.output()
    })
    .await
    .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
    .map_err(|e| PgForgeError::ProcessError(format!("Failed to launch pg_dump: {e}")))?;

    Ok(ToolExecutionResult {
        success: output.status.success(),
        command: display_cmd,
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        duration_ms: start.elapsed().as_millis() as u64,
    })
}

pub async fn import_table_data(
    mgr: &ConnectionManager,
    req: ImportDataRequest,
) -> PgResult<u64> {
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

    let mut rows_to_insert: Vec<(Vec<String>, Vec<Option<String>>)> = Vec::new();

    if req.format.eq_ignore_ascii_case("json") {
        let parsed: serde_json::Value = serde_json::from_str(&req.content)
            .map_err(|e| PgForgeError::InvalidInput(format!("Invalid JSON: {e}")))?;
        let arr = parsed
            .as_array()
            .ok_or_else(|| PgForgeError::InvalidInput("JSON import expects an array of objects".to_string()))?;

        for item in arr {
            let obj = item
                .as_object()
                .ok_or_else(|| PgForgeError::InvalidInput("Each JSON element must be an object".to_string()))?;
            let mut row_cols = Vec::new();
            let mut row_vals = Vec::new();
            for (k, v) in obj {
                if !col_types.contains_key(k) {
                    continue;
                }
                row_cols.push(k.clone());
                let val_opt = match v {
                    serde_json::Value::Null => None,
                    serde_json::Value::String(s) => Some(s.clone()),
                    other => Some(other.to_string()),
                };
                row_vals.push(val_opt);
            }
            if !row_cols.is_empty() {
                rows_to_insert.push((row_cols, row_vals));
            }
        }
    } else {
        let mut rdr = csv::ReaderBuilder::new()
            .has_headers(req.has_header)
            .from_reader(req.content.as_bytes());

        let header_cols: Vec<String> = if req.has_header {
            rdr.headers()
                .map_err(|e| PgForgeError::InvalidInput(format!("CSV header error: {e}")))?
                .iter()
                .map(|s| s.trim().to_string())
                .collect()
        } else {
            cols.iter().map(|c| c.name.clone()).collect()
        };

        for rec_res in rdr.records() {
            let rec = rec_res
                .map_err(|e| PgForgeError::InvalidInput(format!("CSV row error: {e}")))?;
            let mut row_cols = Vec::new();
            let mut row_vals = Vec::new();
            for (i, val) in rec.iter().enumerate() {
                if let Some(col_name) = header_cols.get(i) {
                    if !col_types.contains_key(col_name) {
                        continue;
                    }
                    row_cols.push(col_name.clone());
                    if val.is_empty() || val.eq_ignore_ascii_case("NULL") {
                        row_vals.push(None);
                    } else {
                        row_vals.push(Some(val.to_string()));
                    }
                }
            }
            if !row_cols.is_empty() {
                rows_to_insert.push((row_cols, row_vals));
            }
        }
    }

    active
        .client
        .batch_execute("BEGIN")
        .await
        .map_err(PgForgeError::from_pg)?;

    let mut count = 0u64;
    let res: PgResult<()> = async {
        for (row_cols, row_vals) in &rows_to_insert {
            let quoted_cols: Vec<String> = row_cols.iter().map(|c| quote_ident(c)).collect();
            let formatted_vals: Vec<String> = row_cols
                .iter()
                .zip(row_vals.iter())
                .map(|(c, v)| match v {
                    None => "NULL".to_string(),
                    Some(s) => {
                        let lit = quote_literal(s);
                        match col_types.get(c).map(|t| t.as_str()) {
                            Some(t) if t != "text" && t != "character varying" => {
                                format!("{lit}::{t}")
                            }
                            _ => lit,
                        }
                    }
                })
                .collect();

            let stmt = format!(
                "INSERT INTO {qualified} ({}) VALUES ({})",
                quoted_cols.join(", "),
                formatted_vals.join(", ")
            );
            count += active
                .client
                .execute(&stmt, &[])
                .await
                .map_err(PgForgeError::from_pg)?;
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
            Ok(count)
        }
        Err(e) => {
            let _ = active.client.batch_execute("ROLLBACK").await;
            Err(e)
        }
    }
}
