pub mod admin;
pub mod catalog;
pub mod error;
pub mod io;
pub mod manager;
pub mod query;
pub mod storage;
pub mod types;

use crate::error::PgResult;
use crate::io::PgBinariesStatus;
use crate::manager::ConnectionManager;
use crate::storage::LocalStore;
use crate::types::*;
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
        self.manager.test_connection(profile).await
    }

    pub async fn connect(
        &self,
        connection_id: &str,
        database: Option<&str>,
    ) -> PgResult<ConnectResponse> {
        self.manager.connect(connection_id, database).await
    }

    pub async fn disconnect(&self, connection_id: &str) -> PgResult<()> {
        self.manager.disconnect(connection_id).await
    }

    pub async fn list_databases(
        &self,
        connection_id: &str,
        database: &str,
    ) -> PgResult<Vec<DatabaseInfo>> {
        catalog::list_databases(&self.manager, connection_id, database).await
    }

    pub async fn list_schemas(
        &self,
        connection_id: &str,
        database: &str,
        include_system: bool,
    ) -> PgResult<Vec<SchemaOverview>> {
        catalog::list_schemas_overview(&self.manager, connection_id, database, include_system).await
    }

    pub async fn get_table_detail(
        &self,
        connection_id: &str,
        database: &str,
        schema: &str,
        table: &str,
    ) -> PgResult<TableDetail> {
        catalog::get_table_detail(&self.manager, connection_id, database, schema, table).await
    }

    pub async fn get_erd_graph(
        &self,
        connection_id: &str,
        database: &str,
        schema: Option<&str>,
    ) -> PgResult<ErdGraph> {
        catalog::get_erd_graph(&self.manager, connection_id, database, schema).await
    }

    pub async fn get_autocomplete_schema(
        &self,
        connection_id: &str,
        database: &str,
    ) -> PgResult<AutocompleteSchema> {
        catalog::get_autocomplete_schema(&self.manager, connection_id, database).await
    }

    pub async fn execute_sql(
        &self,
        connection_id: &str,
        database: &str,
        sql: &str,
        query_id: Option<String>,
        max_rows: Option<usize>,
    ) -> PgResult<QueryResult> {
        query::execute_sql(&self.manager, connection_id, database, sql, query_id, max_rows, true)
            .await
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
        query::explain_sql(&self.manager, connection_id, database, sql, analyze).await
    }

    pub async fn fetch_table_data(&self, req: TableDataRequest) -> PgResult<TableDataResponse> {
        query::fetch_table_data(&self.manager, req).await
    }

    pub async fn apply_table_edits(
        &self,
        req: ApplyTableEditsRequest,
    ) -> PgResult<ApplyTableEditsResult> {
        query::apply_table_edits(&self.manager, req).await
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
    use super::types::SslMode;

    #[test]
    fn test_quote_helpers() {
        assert_eq!(quote_ident("users"), "\"users\"");
        assert_eq!(quote_ident("my\"table"), "\"my\"\"table\"");
        assert_eq!(quote_literal("O'Brien"), "'O''Brien'");
    }

    #[test]
    fn test_parse_uri() {
        let p = parse_connection_uri("postgres://admin:secret@db.example.com:5433/prod?sslmode=require").unwrap();
        assert_eq!(p.host, "db.example.com");
        assert_eq!(p.port, 5433);
        assert_eq!(p.username, "admin");
        assert_eq!(p.password, "secret");
        assert_eq!(p.database, "prod");
        assert_eq!(p.ssl_mode, SslMode::Require);
    }
}
