use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SslMode {
    Disable,
    Prefer,
    Require,
}

impl Default for SslMode {
    fn default() -> Self {
        SslMode::Prefer
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum EnvironmentTag {
    Local,
    Development,
    Staging,
    Production,
}

impl Default for EnvironmentTag {
    fn default() -> Self {
        EnvironmentTag::Local
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshTunnelConfig {
    pub enabled: bool,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub key_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DbEngine {
    Postgres,
    Mysql,
    Sqlite,
}

impl Default for DbEngine {
    fn default() -> Self {
        DbEngine::Postgres
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalServiceInfo {
    pub id: String,
    pub service_name: String,
    pub display_name: String,
    pub engine: DbEngine,
    pub version: Option<String>,
    pub status: String, // "running" | "stopped" | "unknown"
    pub host: String,
    pub port: u16,
    pub default_user: String,
    pub default_database: String,
    pub data_dir: Option<String>,
    pub can_control: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionProfile {
    pub id: String,
    pub name: String,
    pub group: String,
    #[serde(default)]
    pub engine: DbEngine,
    pub host: String,
    pub port: u16,
    pub database: String,
    pub username: String,
    pub password: String,
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub service_name: Option<String>,
    #[serde(default)]
    pub ssl_mode: SslMode,
    #[serde(default)]
    pub environment: EnvironmentTag,
    #[serde(default)]
    pub read_only: bool,
    #[serde(default = "default_timeout")]
    pub connect_timeout_secs: u64,
    pub ssh_tunnel: Option<SshTunnelConfig>,
    pub color: Option<String>,
}

fn default_timeout() -> u64 {
    10
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestConnectionResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub server_version: String,
    pub current_database: String,
    pub current_user: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectResponse {
    pub connection_id: String,
    pub database: String,
    pub server_version: String,
    pub server_version_num: i64,
    pub is_superuser: bool,
    pub databases: Vec<DatabaseInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseInfo {
    pub name: String,
    pub owner: String,
    pub encoding: String,
    pub size_bytes: i64,
    pub size_pretty: String,
    pub is_template: bool,
    pub allow_connections: bool,
    pub active_connections: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaOverview {
    pub name: String,
    pub owner: String,
    pub tables: Vec<TableSummary>,
    pub views: Vec<ViewSummary>,
    pub materialized_views: Vec<ViewSummary>,
    pub functions: Vec<FunctionSummary>,
    pub sequences: Vec<SequenceSummary>,
    pub custom_types: Vec<CustomTypeSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableSummary {
    pub schema: String,
    pub name: String,
    pub owner: String,
    pub row_estimate: i64,
    pub total_size: String,
    pub total_size_bytes: i64,
    pub comment: Option<String>,
    pub has_primary_key: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewSummary {
    pub schema: String,
    pub name: String,
    pub owner: String,
    pub is_materialized: bool,
    pub definition: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FunctionSummary {
    pub oid: u32,
    pub schema: String,
    pub name: String,
    pub arguments: String,
    pub return_type: String,
    pub language: String,
    pub kind: String,
    pub definition: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SequenceSummary {
    pub schema: String,
    pub name: String,
    pub data_type: String,
    pub start_value: i64,
    pub min_value: i64,
    pub max_value: i64,
    pub increment_by: i64,
    pub last_value: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomTypeSummary {
    pub schema: String,
    pub name: String,
    pub kind: String,
    pub values: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnDetail {
    pub name: String,
    pub ordinal_position: i32,
    pub data_type: String,
    pub udt_name: String,
    pub is_nullable: bool,
    pub default_value: Option<String>,
    pub is_primary_key: bool,
    pub is_foreign_key: bool,
    pub fk_target: Option<String>,
    pub comment: Option<String>,
    pub max_length: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConstraintDetail {
    pub name: String,
    pub constraint_type: String,
    pub definition: String,
    pub columns: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexDetail {
    pub name: String,
    pub method: String,
    pub is_unique: bool,
    pub is_primary: bool,
    pub is_valid: bool,
    pub size_pretty: String,
    pub scans: i64,
    pub definition: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TriggerDetail {
    pub name: String,
    pub timing: String,
    pub events: String,
    pub enabled: bool,
    pub definition: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableStats {
    pub row_estimate: i64,
    pub live_tuples: i64,
    pub dead_tuples: i64,
    pub table_size: String,
    pub index_size: String,
    pub toast_size: String,
    pub total_size: String,
    pub seq_scans: i64,
    pub idx_scans: i64,
    pub last_vacuum: Option<String>,
    pub last_autovacuum: Option<String>,
    pub last_analyze: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableDetail {
    pub schema: String,
    pub name: String,
    pub owner: String,
    pub comment: Option<String>,
    pub columns: Vec<ColumnDetail>,
    pub constraints: Vec<ConstraintDetail>,
    pub indexes: Vec<IndexDetail>,
    pub triggers: Vec<TriggerDetail>,
    pub stats: TableStats,
    pub ddl: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryColumn {
    pub name: String,
    pub type_oid: u32,
    pub type_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryResult {
    pub query_id: String,
    pub columns: Vec<QueryColumn>,
    pub rows: Vec<Vec<Option<String>>>,
    pub row_count: usize,
    pub rows_affected: Option<u64>,
    pub execution_time_ms: f64,
    pub truncated: bool,
    pub notices: Vec<String>,
    pub command_tag: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableDataRequest {
    pub connection_id: String,
    pub database: String,
    pub schema: String,
    pub table: String,
    pub limit: i64,
    pub offset: i64,
    pub where_clause: Option<String>,
    pub order_by: Option<String>,
    pub order_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableDataResponse {
    pub columns: Vec<ColumnDetail>,
    pub result: QueryResult,
    pub total_estimate: i64,
    pub primary_keys: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RowUpdateOp {
    pub pk_values: HashMap<String, Option<String>>,
    pub changes: HashMap<String, Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RowDeleteOp {
    pub pk_values: HashMap<String, Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyTableEditsRequest {
    pub connection_id: String,
    pub database: String,
    pub schema: String,
    pub table: String,
    pub updates: Vec<RowUpdateOp>,
    pub inserts: Vec<HashMap<String, Option<String>>>,
    pub deletes: Vec<RowDeleteOp>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyTableEditsResult {
    pub updated: u64,
    pub inserted: u64,
    pub deleted: u64,
    pub executed_sql: Vec<String>,
    pub execution_time_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExplainResult {
    pub plan_json: serde_json::Value,
    pub execution_time_ms: f64,
    pub planning_time_ms: Option<f64>,
    pub total_cost: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ErdTable {
    pub schema: String,
    pub name: String,
    pub columns: Vec<ErdColumn>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ErdColumn {
    pub name: String,
    pub data_type: String,
    pub is_primary_key: bool,
    pub is_foreign_key: bool,
    pub is_nullable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ErdRelation {
    pub constraint_name: String,
    pub source_schema: String,
    pub source_table: String,
    pub source_column: String,
    pub target_schema: String,
    pub target_table: String,
    pub target_column: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ErdGraph {
    pub tables: Vec<ErdTable>,
    pub relations: Vec<ErdRelation>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveSession {
    pub pid: i32,
    pub database: String,
    pub username: String,
    pub application_name: String,
    pub client_addr: String,
    pub state: String,
    pub wait_event_type: Option<String>,
    pub wait_event: Option<String>,
    pub duration_ms: f64,
    pub query: String,
    pub backend_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LockInfo {
    pub pid: i32,
    pub locktype: String,
    pub relation: String,
    pub mode: String,
    pub granted: bool,
    pub username: String,
    pub query: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableBloatInfo {
    pub schema: String,
    pub table: String,
    pub total_size: String,
    pub total_bytes: i64,
    pub table_size: String,
    pub index_size: String,
    pub live_tuples: i64,
    pub dead_tuples: i64,
    pub dead_ratio_pct: f64,
    pub seq_scans: i64,
    pub idx_scans: i64,
    pub index_usage_pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardSnapshot {
    pub timestamp_ms: i64,
    pub server_version: String,
    pub uptime_seconds: f64,
    pub active_connections: i64,
    pub idle_connections: i64,
    pub max_connections: i64,
    pub db_size_bytes: i64,
    pub db_size_pretty: String,
    pub cache_hit_ratio: f64,
    pub xact_commit: i64,
    pub xact_rollback: i64,
    pub tup_fetched: i64,
    pub tup_inserted: i64,
    pub tup_updated: i64,
    pub tup_deleted: i64,
    pub blks_hit: i64,
    pub blks_read: i64,
    pub sessions: Vec<ActiveSession>,
    pub locks: Vec<LockInfo>,
    pub table_storage: Vec<TableBloatInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleInfo {
    pub name: String,
    pub is_superuser: bool,
    pub can_login: bool,
    pub can_create_db: bool,
    pub can_create_role: bool,
    pub is_replication: bool,
    pub bypass_rls: bool,
    pub conn_limit: i32,
    pub valid_until: Option<String>,
    pub member_of: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionInfo {
    pub name: String,
    pub default_version: Option<String>,
    pub installed_version: Option<String>,
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryHistoryEntry {
    pub id: String,
    pub connection_id: String,
    pub database: String,
    pub sql: String,
    pub timestamp: String,
    pub execution_time_ms: f64,
    pub row_count: usize,
    pub success: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaintenanceRequest {
    pub connection_id: String,
    pub database: String,
    pub schema: Option<String>,
    pub table: Option<String>,
    pub action: String, // VACUUM, VACUUM FULL, ANALYZE, VACUUM ANALYZE, REINDEX
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRequest {
    pub connection_id: String,
    pub database: String,
    pub output_path: String,
    pub format: String, // plain, custom, tar, directory
    pub schema_only: bool,
    pub data_only: bool,
    pub schema_filter: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolExecutionResult {
    pub success: bool,
    pub command: String,
    pub stdout: String,
    pub stderr: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportDataRequest {
    pub connection_id: String,
    pub database: String,
    pub schema: String,
    pub table: String,
    pub format: String, // csv or json
    pub content: String,
    pub has_header: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutocompleteSchema {
    pub schemas: Vec<String>,
    pub tables: HashMap<String, Vec<String>>, // "schema.table" and "table" -> column names
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedQuery {
    pub id: String,
    pub name: String,
    pub folder: String,
    pub sql: String,
    pub connection_id: Option<String>,
    pub database: Option<String>,
    pub updated_at: String,
}
