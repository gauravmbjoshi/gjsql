pub mod admin;
pub mod catalog;
pub mod error;
pub mod io;
pub mod manager;
pub mod mysql_engine;
pub mod query;
pub mod services;
pub mod sqlite_engine;
pub mod storage;
pub mod types;

use crate::error::PgResult;
use crate::io::PgBinariesStatus;
use crate::manager::ConnectionManager;
use crate::storage::LocalStore;
use crate::types::*;
use chrono::Utc;
use std::sync::Arc;

#[derive(Clone)]
pub struct PgForgeEngine {
    pub manager: Arc<ConnectionManager>,
}

impl PgForgeEngine {
    pub fn new() -> Self {
        Self {
            manager: Arc::new(ConnectionManager::new(LocalStore::new())),
        }
    }

    pub fn discover_local_services(&self) -> Vec<LocalServiceInfo> {
        services::discover_local_services()
    }

    pub fn control_local_service(&self, service_name: &str, action: &str) -> PgResult<String> {
        services::control_local_service(service_name, action)
    }

    pub fn list_connections(&self) -> PgResult<Vec<ConnectionProfile>> {
        self.manager.store.load_connections()
    }

    pub fn save_connection(&self, profile: ConnectionProfile) -> PgResult<ConnectionProfile> {
        self.manager.store.upsert_connection(profile)
    }

    pub fn delete_connection(&self, id: &str) -> PgResult<()> {
        self.manager.store.delete_connection(id)
    }

    pub fn parse_uri(&self, uri: &str) -> PgResult<ConnectionProfile> {
        manager::parse_connection_uri(uri)
    }

    pub async fn test_connection(&self, profile: &ConnectionProfile) -> PgResult<TestConnectionResult> {
        match profile.engine {
            DbEngine::Postgres => self.manager.test_connection(profile).await,
            DbEngine::Mysql => mysql_engine::test_connection(profile).await,
            DbEngine::Sqlite => sqlite_engine::test_connection(profile.clone()).await,
        }
    }

    pub async fn connect(
        &self,
        connection_id: &str,
        database: Option<&str>,
        password_override: Option<String>,
        save_password: bool,
    ) -> PgResult<ConnectResponse> {
        if let Some(pw) = password_override {
            self.manager.set_session_password(connection_id, pw.clone());
            if save_password {
                if let Ok(mut prof) = self.manager.get_profile(connection_id) {
                    prof.password = pw;
                    let _ = self.manager.store.upsert_connection(prof);
                }
            }
        }

        let profile = self.manager.get_profile(connection_id)?;
        match profile.engine {
            DbEngine::Postgres => self.manager.connect(connection_id, database).await,
            DbEngine::Mysql => mysql_engine::connect(&profile, database).await,
            DbEngine::Sqlite => sqlite_engine::connect(profile).await,
        }
    }

    pub async fn disconnect(&self, connection_id: &str) -> PgResult<()> {
        self.manager.disconnect(connection_id).await
    }

    pub async fn list_databases(
        &self,
        connection_id: &str,
        database: &str,
    ) -> PgResult<Vec<DatabaseInfo>> {
        let profile = self.manager.get_profile(connection_id)?;
        match profile.engine {
            DbEngine::Postgres => catalog::list_databases(&self.manager, connection_id, database).await,
            DbEngine::Mysql => mysql_engine::list_databases(&profile, database).await,
            DbEngine::Sqlite => Ok(sqlite_engine::connect(profile).await?.databases),
        }
    }

    pub async fn list_schemas(
        &self,
        connection_id: &str,
        database: &str,
        include_system: bool,
    ) -> PgResult<Vec<SchemaOverview>> {
        let profile = self.manager.get_profile(connection_id)?;
        match profile.engine {
            DbEngine::Postgres => {
                catalog::list_schemas_overview(&self.manager, connection_id, database, include_system)
                    .await
            }
            DbEngine::Mysql => mysql_engine::list_schemas(&profile, database).await,
            DbEngine::Sqlite => sqlite_engine::list_schemas(profile).await,
        }
    }

    pub async fn get_table_detail(
        &self,
        connection_id: &str,
        database: &str,
        schema: &str,
        table: &str,
    ) -> PgResult<TableDetail> {
        let profile = self.manager.get_profile(connection_id)?;
        match profile.engine {
            DbEngine::Postgres => {
                catalog::get_table_detail(&self.manager, connection_id, database, schema, table).await
            }
            DbEngine::Mysql => mysql_engine::get_table_detail(&profile, database, table).await,
            DbEngine::Sqlite => sqlite_engine::get_table_detail(profile, table.to_string()).await,
        }
    }

    pub async fn get_erd_graph(
        &self,
        connection_id: &str,
        database: &str,
        schema: Option<&str>,
    ) -> PgResult<ErdGraph> {
        let profile = self.manager.get_profile(connection_id)?;
        match profile.engine {
            DbEngine::Postgres => {
                catalog::get_erd_graph(&self.manager, connection_id, database, schema).await
            }
            DbEngine::Mysql => mysql_engine::get_erd_graph(&profile, database).await,
            DbEngine::Sqlite => sqlite_engine::get_erd_graph(profile).await,
        }
    }

    pub async fn get_autocomplete_schema(
        &self,
        connection_id: &str,
        database: &str,
    ) -> PgResult<AutocompleteSchema> {
        let profile = self.manager.get_profile(connection_id)?;
        match profile.engine {
            DbEngine::Postgres => {
                catalog::get_autocomplete_schema(&self.manager, connection_id, database).await
            }
            DbEngine::Mysql => mysql_engine::get_autocomplete(&profile, database).await,
            DbEngine::Sqlite => sqlite_engine::get_autocomplete(profile).await,
        }
    }

    pub async fn execute_sql(
        &self,
        connection_id: &str,
        database: &str,
        sql: &str,
        query_id: Option<String>,
        max_rows: Option<usize>,
    ) -> PgResult<QueryResult> {
        let profile = self.manager.get_profile(connection_id)?;
        match profile.engine {
            DbEngine::Postgres => {
                query::execute_sql(&self.manager, connection_id, database, sql, query_id, max_rows, true)
                    .await
            }
            DbEngine::Mysql => {
                let qid = query_id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
                let res = mysql_engine::execute_sql(
                    &profile,
                    database,
                    sql,
                    qid.clone(),
                    max_rows.unwrap_or(50_000),
                )
                .await;
                if let Ok(ref ok) = res {
                    let _ = self.manager.store.append_history(QueryHistoryEntry {
                        id: qid,
                        connection_id: connection_id.to_string(),
                        database: database.to_string(),
                        sql: sql.to_string(),
                        timestamp: Utc::now().to_rfc3339(),
                        execution_time_ms: ok.execution_time_ms,
                        row_count: ok.row_count,
                        success: true,
                        error: None,
                    });
                }
                res
            }
            DbEngine::Sqlite => {
                let qid = query_id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
                let res = sqlite_engine::execute_sql(
                    profile,
                    sql.to_string(),
                    qid.clone(),
                    max_rows.unwrap_or(50_000),
                )
                .await;
                if let Ok(ref ok) = res {
                    let _ = self.manager.store.append_history(QueryHistoryEntry {
                        id: qid,
                        connection_id: connection_id.to_string(),
                        database: database.to_string(),
                        sql: sql.to_string(),
                        timestamp: Utc::now().to_rfc3339(),
                        execution_time_ms: ok.execution_time_ms,
                        row_count: ok.row_count,
                        success: true,
                        error: None,
                    });
                }
                res
            }
        }
    }

    pub async fn cancel_query(&self, query_id: &str) -> PgResult<bool> {
        self.manager.cancel_query(query_id).await
    }

    pub async fn explain_sql(
        &self,
        connection_id: &str,
        database: &str,
        sql: &str,
        analyze: bool,
    ) -> PgResult<ExplainResult> {
        let profile = self.manager.get_profile(connection_id)?;
        match profile.engine {
            DbEngine::Postgres => {
                query::explain_sql(&self.manager, connection_id, database, sql, analyze).await
            }
            DbEngine::Mysql => mysql_engine::explain_sql(&profile, database, sql).await,
            DbEngine::Sqlite => sqlite_engine::explain_sql(profile, sql.to_string()).await,
        }
    }

    pub async fn fetch_table_data(&self, req: TableDataRequest) -> PgResult<TableDataResponse> {
        let profile = self.manager.get_profile(&req.connection_id)?;
        match profile.engine {
            DbEngine::Postgres => query::fetch_table_data(&self.manager, req).await,
            DbEngine::Mysql => mysql_engine::fetch_table_data(&profile, req).await,
            DbEngine::Sqlite => sqlite_engine::fetch_table_data(profile, req).await,
        }
    }

    pub async fn apply_table_edits(
        &self,
        req: ApplyTableEditsRequest,
    ) -> PgResult<ApplyTableEditsResult> {
        let profile = self.manager.get_profile(&req.connection_id)?;
        match profile.engine {
            DbEngine::Postgres => query::apply_table_edits(&self.manager, req).await,
            DbEngine::Mysql => mysql_engine::apply_table_edits(&profile, req).await,
            DbEngine::Sqlite => sqlite_engine::apply_table_edits(profile, req).await,
        }
    }

    pub fn list_history(&self) -> PgResult<Vec<QueryHistoryEntry>> {
        self.manager.store.load_history()
    }

    pub fn clear_history(&self) -> PgResult<()> {
        self.manager.store.clear_history()
    }

    pub fn list_saved_queries(&self) -> PgResult<Vec<SavedQuery>> {
        self.manager.store.load_saved_queries()
    }

    pub fn save_query(&self, query: SavedQuery) -> PgResult<SavedQuery> {
        self.manager.store.upsert_saved_query(query)
    }

    pub fn delete_saved_query(&self, id: &str) -> PgResult<()> {
        self.manager.store.delete_saved_query(id)
    }

    pub async fn get_dashboard_snapshot(
        &self,
        connection_id: &str,
        database: &str,
    ) -> PgResult<DashboardSnapshot> {
        admin::get_dashboard_snapshot(&self.manager, connection_id, database).await
    }

    pub async fn cancel_backend(
        &self,
        connection_id: &str,
        database: &str,
        pid: i32,
    ) -> PgResult<bool> {
        admin::cancel_backend(&self.manager, connection_id, database, pid).await
    }

    pub async fn terminate_backend(
        &self,
        connection_id: &str,
        database: &str,
        pid: i32,
    ) -> PgResult<bool> {
        admin::terminate_backend(&self.manager, connection_id, database, pid).await
    }

    pub async fn list_roles(
        &self,
        connection_id: &str,
        database: &str,
    ) -> PgResult<Vec<RoleInfo>> {
        admin::list_roles(&self.manager, connection_id, database).await
    }

    pub async fn create_role(
        &self,
        connection_id: &str,
        database: &str,
        name: &str,
        password: Option<&str>,
        can_login: bool,
        is_superuser: bool,
        can_create_db: bool,
    ) -> PgResult<()> {
        admin::create_role(
            &self.manager,
            connection_id,
            database,
            name,
            password,
            can_login,
            is_superuser,
            can_create_db,
        )
        .await
    }

    pub async fn list_extensions(
        &self,
        connection_id: &str,
        database: &str,
    ) -> PgResult<Vec<ExtensionInfo>> {
        admin::list_extensions(&self.manager, connection_id, database).await
    }

    pub async fn toggle_extension(
        &self,
        connection_id: &str,
        database: &str,
        name: &str,
        install: bool,
    ) -> PgResult<()> {
        admin::toggle_extension(&self.manager, connection_id, database, name, install).await
    }

    pub async fn run_maintenance(&self, req: MaintenanceRequest) -> PgResult<String> {
        admin::run_maintenance(&self.manager, req).await
    }

    pub async fn create_database(
        &self,
        connection_id: &str,
        current_db: &str,
        new_db: &str,
    ) -> PgResult<()> {
        admin::create_database(&self.manager, connection_id, current_db, new_db).await
    }

    pub async fn drop_table(
        &self,
        connection_id: &str,
        database: &str,
        schema: &str,
        table: &str,
        cascade: bool,
    ) -> PgResult<()> {
        admin::drop_table(&self.manager, connection_id, database, schema, table, cascade).await
    }

    pub async fn truncate_table(
        &self,
        connection_id: &str,
        database: &str,
        schema: &str,
        table: &str,
        cascade: bool,
    ) -> PgResult<()> {
        admin::truncate_table(&self.manager, connection_id, database, schema, table, cascade).await
    }

    pub fn check_pg_binaries(&self) -> PgBinariesStatus {
        io::check_pg_binaries()
    }

    pub async fn run_pg_dump(&self, req: BackupRequest) -> PgResult<ToolExecutionResult> {
        io::run_pg_dump(&self.manager, req).await
    }

    pub async fn import_table_data(&self, req: ImportDataRequest) -> PgResult<u64> {
        io::import_table_data(&self.manager, req).await
    }
}

impl Default for PgForgeEngine {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::manager::{parse_connection_uri, quote_ident, quote_literal};
    use super::types::{DbEngine, SslMode};

    #[test]
    fn test_quote_helpers() {
        assert_eq!(quote_ident("users"), "\"users\"");
        assert_eq!(quote_ident("my\"table"), "\"my\"\"table\"");
        assert_eq!(quote_literal("O'Brien"), "'O''Brien'");
    }

    #[test]
    fn test_parse_uri() {
        let p = parse_connection_uri("postgres://admin:secret@db.example.com:5433/prod?sslmode=require").unwrap();
        assert_eq!(p.engine, DbEngine::Postgres);
        assert_eq!(p.host, "db.example.com");
        assert_eq!(p.port, 5433);
        assert_eq!(p.username, "admin");
        assert_eq!(p.password, "secret");
        assert_eq!(p.database, "prod");
        assert_eq!(p.ssl_mode, SslMode::Require);

        let m = parse_connection_uri("mysql://root:pw@127.0.0.1:3306/shop").unwrap();
        assert_eq!(m.engine, DbEngine::Mysql);
        assert_eq!(m.port, 3306);
        assert_eq!(m.database, "shop");

        let s = parse_connection_uri("sqlite:///tmp/test.db").unwrap();
        assert_eq!(s.engine, DbEngine::Sqlite);
        assert_eq!(s.file_path.as_deref(), Some("/tmp/test.db"));
    }

    #[test]
    fn test_extract_pg_version_and_service_validation() {
        let _ = super::services::discover_local_services();
        assert!(super::services::control_local_service("bad;rm -rf", "start").is_err());
        assert!(super::services::control_local_service("", "start").is_err());
        assert!(super::services::control_local_service("postgresql", "destroy").is_err());
    }

    #[tokio::test]
    async fn test_sqlite_engine_end_to_end() {
        use super::sqlite_engine;
        use super::types::*;
        use std::collections::HashMap;

        let db_path = std::env::temp_dir()
            .join(format!("gjsql_test_{}.db", uuid::Uuid::new_v4()));
        let path_str = db_path.to_string_lossy().to_string();

        let profile = ConnectionProfile {
            id: "sqlite-test".to_string(),
            name: "SQLite Test".to_string(),
            group: "Test".to_string(),
            engine: DbEngine::Sqlite,
            host: "local".to_string(),
            port: 0,
            database: path_str.clone(),
            username: "local".to_string(),
            password: String::new(),
            file_path: Some(path_str.clone()),
            service_name: None,
            ssl_mode: SslMode::Disable,
            environment: EnvironmentTag::Local,
            read_only: false,
            connect_timeout_secs: 5,
            ssh_tunnel: None,
            color: None,
        };

        let conn_resp = sqlite_engine::connect(profile.clone()).await.unwrap();
        assert!(conn_resp.server_version.starts_with("SQLite "));
        assert_eq!(conn_resp.databases.len(), 1);

        let setup_sql = r#"
            CREATE TABLE users (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL
            );
            CREATE TABLE orders (
                id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id),
                amount REAL NOT NULL
            );
            INSERT INTO users (id, name) VALUES (1, 'Alice'), (2, 'Bob');
            INSERT INTO orders (id, user_id, amount) VALUES (10, 1, 49.5);
        "#;
        sqlite_engine::execute_sql(profile.clone(), setup_sql.to_string(), "q1".to_string(), 100)
            .await
            .unwrap();

        let schemas = sqlite_engine::list_schemas(profile.clone()).await.unwrap();
        assert_eq!(schemas.len(), 1);
        assert_eq!(schemas[0].name, "main");
        assert_eq!(schemas[0].tables.len(), 2);

        let tdata = sqlite_engine::fetch_table_data(
            profile.clone(),
            TableDataRequest {
                connection_id: profile.id.clone(),
                database: conn_resp.database.clone(),
                schema: "main".to_string(),
                table: "users".to_string(),
                limit: 50,
                offset: 0,
                where_clause: None,
                order_by: Some("id".to_string()),
                order_dir: Some("asc".to_string()),
            },
        )
        .await
        .unwrap();
        assert_eq!(tdata.result.row_count, 2);
        assert_eq!(tdata.primary_keys, vec!["id".to_string()]);

        // Test update + insert + delete in one transaction
        let mut upd_pk = HashMap::new();
        upd_pk.insert("id".to_string(), Some("1".to_string()));
        let mut upd_changes = HashMap::new();
        upd_changes.insert("name".to_string(), Some("Alice Updated".to_string()));

        let mut ins_row = HashMap::new();
        ins_row.insert("id".to_string(), Some("3".to_string()));
        ins_row.insert("name".to_string(), Some("Charlie".to_string()));

        let mut del_pk = HashMap::new();
        del_pk.insert("id".to_string(), Some("2".to_string()));

        let edit_res = sqlite_engine::apply_table_edits(
            profile.clone(),
            ApplyTableEditsRequest {
                connection_id: profile.id.clone(),
                database: conn_resp.database.clone(),
                schema: "main".to_string(),
                table: "users".to_string(),
                updates: vec![RowUpdateOp {
                    pk_values: upd_pk,
                    changes: upd_changes,
                }],
                inserts: vec![ins_row],
                deletes: vec![RowDeleteOp { pk_values: del_pk }],
            },
        )
        .await
        .unwrap();
        assert_eq!(edit_res.updated, 1);
        assert_eq!(edit_res.inserted, 1);
        assert_eq!(edit_res.deleted, 1);

        let detail = sqlite_engine::get_table_detail(profile.clone(), "orders".to_string())
            .await
            .unwrap();
        assert_eq!(detail.columns.len(), 3);
        assert!(detail.ddl.contains("CREATE TABLE orders"));
        assert!(detail.columns.iter().any(|c| c.is_foreign_key));

        let erd = sqlite_engine::get_erd_graph(profile.clone()).await.unwrap();
        assert_eq!(erd.tables.len(), 2);
        assert_eq!(erd.relations.len(), 1);
        assert_eq!(erd.relations[0].source_table, "orders");
        assert_eq!(erd.relations[0].target_table, "users");

        let explain = sqlite_engine::explain_sql(
            profile,
            "SELECT * FROM orders WHERE user_id = 1".to_string(),
        )
        .await
        .unwrap();
        assert!(explain.plan_json.is_array());

        let _ = std::fs::remove_file(&db_path);
    }
}
