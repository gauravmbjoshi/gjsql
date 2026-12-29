use crate::error::{PgForgeError, PgResult};
use crate::manager::{quote_ident, quote_literal, ConnectionManager};
use crate::types::{
    ActiveSession, DashboardSnapshot, ExtensionInfo, LockInfo, MaintenanceRequest, RoleInfo,
    TableBloatInfo,
};
use chrono::Utc;

pub async fn get_dashboard_snapshot(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
) -> PgResult<DashboardSnapshot> {
    let active = mgr.get_client(connection_id, database).await?;
    let client = &active.client;

    let overview = client
        .query_one(
            r#"
            SELECT
                current_setting('server_version') AS ver,
                EXTRACT(EPOCH FROM (now() - pg_postmaster_start_time()))::float8 AS uptime_secs,
                (SELECT count(*) FROM pg_stat_activity WHERE state = 'active')::bigint AS active_conns,
                (SELECT count(*) FROM pg_stat_activity WHERE state = 'idle')::bigint AS idle_conns,
                current_setting('max_connections')::bigint AS max_conns,
                pg_database_size(current_database())::bigint AS db_bytes,
                pg_size_pretty(pg_database_size(current_database())) AS db_pretty,
                COALESCE(d.xact_commit, 0)::bigint,
                COALESCE(d.xact_rollback, 0)::bigint,
                COALESCE(d.tup_fetched, 0)::bigint,
                COALESCE(d.tup_inserted, 0)::bigint,
                COALESCE(d.tup_updated, 0)::bigint,
                COALESCE(d.tup_deleted, 0)::bigint,
                COALESCE(d.blks_hit, 0)::bigint,
                COALESCE(d.blks_read, 0)::bigint
            FROM pg_stat_database d
            WHERE d.datname = current_database()
            "#,
            &[],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    let blks_hit: i64 = overview.get(13);
    let blks_read: i64 = overview.get(14);
    let cache_hit_ratio = if blks_hit + blks_read > 0 {
        (blks_hit as f64 / (blks_hit + blks_read) as f64) * 100.0
    } else {
        100.0
    };

    let sess_rows = client
        .query(
            r#"
            SELECT
                pid,
                COALESCE(datname, ''),
                COALESCE(usename, ''),
                COALESCE(application_name, ''),
                COALESCE(client_addr::text, 'local'),
                COALESCE(state, 'unknown'),
                wait_event_type,
                wait_event,
                COALESCE(EXTRACT(EPOCH FROM (now() - query_start)) * 1000.0, 0.0)::float8 AS duration_ms,
                COALESCE(query, ''),
                COALESCE(backend_type, '')
            FROM pg_stat_activity
            ORDER BY CASE WHEN state = 'active' THEN 0 ELSE 1 END, query_start ASC NULLS LAST
            LIMIT 200
            "#,
            &[],
        )
        .await
        .unwrap_or_default();

    let sessions: Vec<ActiveSession> = sess_rows
        .into_iter()
        .map(|r| ActiveSession {
            pid: r.get(0),
            database: r.get(1),
            username: r.get(2),
            application_name: r.get(3),
            client_addr: r.get(4),
            state: r.get(5),
            wait_event_type: r.get(6),
            wait_event: r.get(7),
            duration_ms: r.get(8),
            query: r.get(9),
            backend_type: r.get(10),
        })
        .collect();

    let lock_rows = client
        .query(
            r#"
            SELECT
                l.pid,
                COALESCE(l.locktype, ''),
                COALESCE(l.relation::regclass::text, '-'),
                COALESCE(l.mode, ''),
                l.granted,
                COALESCE(a.usename, ''),
                COALESCE(a.query, ''),
                COALESCE(a.state, '')
            FROM pg_locks l
            LEFT JOIN pg_stat_activity a ON a.pid = l.pid
            WHERE l.pid <> pg_backend_pid()
            ORDER BY l.granted ASC, l.pid
            LIMIT 150
            "#,
            &[],
        )
        .await
        .unwrap_or_default();

    let locks: Vec<LockInfo> = lock_rows
        .into_iter()
        .map(|r| LockInfo {
            pid: r.get(0),
            locktype: r.get(1),
            relation: r.get(2),
            mode: r.get(3),
            granted: r.get(4),
            username: r.get(5),
            query: r.get(6),
            state: r.get(7),
        })
        .collect();

    let storage_rows = client
        .query(
            r#"
            SELECT
                schemaname,
                relname,
                pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
                pg_total_relation_size(relid)::bigint AS total_bytes,
                pg_size_pretty(pg_table_size(relid)) AS table_size,
                pg_size_pretty(pg_indexes_size(relid)) AS index_size,
                COALESCE(n_live_tup, 0)::bigint,
                COALESCE(n_dead_tup, 0)::bigint,
                COALESCE(seq_scan, 0)::bigint,
                COALESCE(idx_scan, 0)::bigint
            FROM pg_stat_user_tables
            ORDER BY pg_total_relation_size(relid) DESC
            LIMIT 50
            "#,
            &[],
        )
        .await
        .unwrap_or_default();

    let table_storage: Vec<TableBloatInfo> = storage_rows
        .into_iter()
        .map(|r| {
            let live: i64 = r.get(6);
            let dead: i64 = r.get(7);
            let seq: i64 = r.get(8);
            let idx: i64 = r.get(9);
            let dead_ratio_pct = if live + dead > 0 {
                (dead as f64 / (live + dead) as f64) * 100.0
            } else {
                0.0
            };
            let index_usage_pct = if seq + idx > 0 {
                (idx as f64 / (seq + idx) as f64) * 100.0
            } else {
                100.0
            };
            TableBloatInfo {
                schema: r.get(0),
                table: r.get(1),
                total_size: r.get(2),
                total_bytes: r.get(3),
                table_size: r.get(4),
                index_size: r.get(5),
                live_tuples: live,
                dead_tuples: dead,
                dead_ratio_pct,
                seq_scans: seq,
                idx_scans: idx,
                index_usage_pct,
            }
        })
        .collect();

    Ok(DashboardSnapshot {
        timestamp_ms: Utc::now().timestamp_millis(),
        server_version: overview.get(0),
        uptime_seconds: overview.get(1),
        active_connections: overview.get(2),
        idle_connections: overview.get(3),
        max_connections: overview.get(4),
        db_size_bytes: overview.get(5),
        db_size_pretty: overview.get(6),
        cache_hit_ratio,
        xact_commit: overview.get(7),
        xact_rollback: overview.get(8),
        tup_fetched: overview.get(9),
        tup_inserted: overview.get(10),
        tup_updated: overview.get(11),
        tup_deleted: overview.get(12),
        blks_hit,
        blks_read,
        sessions,
        locks,
        table_storage,
    })
}

pub async fn cancel_backend(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    pid: i32,
) -> PgResult<bool> {
    let active = mgr.get_client(connection_id, database).await?;
    let row = active
        .client
        .query_one("SELECT pg_cancel_backend($1)", &[&pid])
        .await
        .map_err(PgForgeError::from_pg)?;
    Ok(row.get(0))
}

pub async fn terminate_backend(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    pid: i32,
) -> PgResult<bool> {
    let active = mgr.get_client(connection_id, database).await?;
    if active.read_only {
        return Err(PgForgeError::ReadOnlyViolation);
    }
    let row = active
        .client
        .query_one("SELECT pg_terminate_backend($1)", &[&pid])
        .await
        .map_err(PgForgeError::from_pg)?;
    Ok(row.get(0))
}

pub async fn list_roles(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
) -> PgResult<Vec<RoleInfo>> {
    let active = mgr.get_client(connection_id, database).await?;
    let rows = active
        .client
        .query(
            r#"
            SELECT
                r.rolname,
                r.rolsuper,
                r.rolcanlogin,
                r.rolcreatedb,
                r.rolcreaterole,
                r.rolreplication,
                r.rolbypassrls,
                r.rolconnlimit,
                r.rolvaliduntil::text,
                COALESCE(
                    ARRAY(
                        SELECT b.rolname
                        FROM pg_catalog.pg_auth_members m
                        JOIN pg_catalog.pg_roles b ON b.oid = m.roleid
                        WHERE m.member = r.oid
                        ORDER BY b.rolname
                    ),
                    ARRAY[]::text[]
                ) AS member_of
            FROM pg_catalog.pg_roles r
            ORDER BY r.rolsuper DESC, r.rolcanlogin DESC, r.rolname
            "#,
            &[],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    Ok(rows
        .into_iter()
        .map(|r| RoleInfo {
            name: r.get(0),
            is_superuser: r.get(1),
            can_login: r.get(2),
            can_create_db: r.get(3),
            can_create_role: r.get(4),
            is_replication: r.get(5),
            bypass_rls: r.get(6),
            conn_limit: r.get(7),
            valid_until: r.get(8),
            member_of: r.get(9),
        })
        .collect())
}

pub async fn create_role(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    name: &str,
    password: Option<&str>,
    can_login: bool,
    is_superuser: bool,
    can_create_db: bool,
) -> PgResult<()> {
    let active = mgr.get_client(connection_id, database).await?;
    if active.read_only {
        return Err(PgForgeError::ReadOnlyViolation);
    }
    let mut opts = Vec::new();
    if can_login {
        opts.push("LOGIN".to_string());
    } else {
        opts.push("NOLOGIN".to_string());
    }
    if is_superuser {
        opts.push("SUPERUSER".to_string());
    }
    if can_create_db {
        opts.push("CREATEDB".to_string());
    }
    if let Some(pw) = password.filter(|p| !p.is_empty()) {
        opts.push(format!("PASSWORD {}", quote_literal(pw)));
    }
    let sql = format!("CREATE ROLE {} WITH {}", quote_ident(name), opts.join(" "));
    active
        .client
        .batch_execute(&sql)
        .await
        .map_err(PgForgeError::from_pg)?;
    Ok(())
}

pub async fn list_extensions(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
) -> PgResult<Vec<ExtensionInfo>> {
    let active = mgr.get_client(connection_id, database).await?;
    let rows = active
        .client
        .query(
            r#"
            SELECT name, default_version, installed_version, comment
            FROM pg_catalog.pg_available_extensions
            ORDER BY (installed_version IS NOT NULL) DESC, name
            "#,
            &[],
        )
        .await
        .map_err(PgForgeError::from_pg)?;

    Ok(rows
        .into_iter()
        .map(|r| ExtensionInfo {
            name: r.get(0),
            default_version: r.get(1),
            installed_version: r.get(2),
            comment: r.get(3),
        })
        .collect())
}

pub async fn toggle_extension(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    name: &str,
    install: bool,
) -> PgResult<()> {
    let active = mgr.get_client(connection_id, database).await?;
    if active.read_only {
        return Err(PgForgeError::ReadOnlyViolation);
    }
    let sql = if install {
        format!("CREATE EXTENSION IF NOT EXISTS {}", quote_ident(name))
    } else {
        format!("DROP EXTENSION IF EXISTS {}", quote_ident(name))
    };
    active
        .client
        .batch_execute(&sql)
        .await
        .map_err(PgForgeError::from_pg)?;
    Ok(())
}

pub async fn run_maintenance(
    mgr: &ConnectionManager,
    req: MaintenanceRequest,
) -> PgResult<String> {
    let active = mgr.get_client(&req.connection_id, &req.database).await?;
    if active.read_only {
        return Err(PgForgeError::ReadOnlyViolation);
    }

    let target = match (&req.schema, &req.table) {
        (Some(s), Some(t)) if !s.is_empty() && !t.is_empty() => {
            Some(format!("{}.{}", quote_ident(s), quote_ident(t)))
        }
        _ => None,
    };

    let sql = match req.action.to_uppercase().as_str() {
        "VACUUM" => match target {
            Some(t) => format!("VACUUM (VERBOSE) {t}"),
            None => "VACUUM".to_string(),
        },
        "VACUUM FULL" => match target {
            Some(t) => format!("VACUUM (FULL, ANALYZE) {t}"),
            None => "VACUUM (FULL, ANALYZE)".to_string(),
        },
        "ANALYZE" => match target {
            Some(t) => format!("ANALYZE {t}"),
            None => "ANALYZE".to_string(),
        },
        "VACUUM ANALYZE" => match target {
            Some(t) => format!("VACUUM (ANALYZE) {t}"),
            None => "VACUUM (ANALYZE)".to_string(),
        },
        "REINDEX" => match target {
            Some(t) => format!("REINDEX TABLE {t}"),
            None => format!("REINDEX DATABASE {}", quote_ident(&req.database)),
        },
        other => {
            return Err(PgForgeError::InvalidInput(format!(
                "Unsupported maintenance action: {other}"
            )));
        }
    };

    active
        .client
        .batch_execute(&sql)
        .await
        .map_err(PgForgeError::from_pg)?;
    Ok(format!("Completed: {sql}"))
}

pub async fn create_database(
    mgr: &ConnectionManager,
    connection_id: &str,
    current_db: &str,
    new_db: &str,
) -> PgResult<()> {
    let active = mgr.get_client(connection_id, current_db).await?;
    if active.read_only {
        return Err(PgForgeError::ReadOnlyViolation);
    }
    let sql = format!("CREATE DATABASE {}", quote_ident(new_db));
    active
        .client
        .batch_execute(&sql)
        .await
        .map_err(PgForgeError::from_pg)?;
    Ok(())
}

pub async fn drop_table(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    schema: &str,
    table: &str,
    cascade: bool,
) -> PgResult<()> {
    let active = mgr.get_client(connection_id, database).await?;
    if active.read_only {
        return Err(PgForgeError::ReadOnlyViolation);
    }
    let suffix = if cascade { " CASCADE" } else { "" };
    let sql = format!(
        "DROP TABLE {}.{}{}",
        quote_ident(schema),
        quote_ident(table),
        suffix
    );
    active
        .client
        .batch_execute(&sql)
        .await
        .map_err(PgForgeError::from_pg)?;
    Ok(())
}

pub async fn truncate_table(
    mgr: &ConnectionManager,
    connection_id: &str,
    database: &str,
    schema: &str,
    table: &str,
    cascade: bool,
) -> PgResult<()> {
    let active = mgr.get_client(connection_id, database).await?;
    if active.read_only {
        return Err(PgForgeError::ReadOnlyViolation);
    }
    let suffix = if cascade { " CASCADE" } else { "" };
    let sql = format!(
        "TRUNCATE TABLE {}.{}{}",
        quote_ident(schema),
        quote_ident(table),
        suffix
    );
    active
        .client
        .batch_execute(&sql)
        .await
        .map_err(PgForgeError::from_pg)?;
    Ok(())
}
