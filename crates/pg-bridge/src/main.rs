use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use pg_core::error::PgForgeError;
use pg_core::types::*;
use pg_core::PgForgeEngine;
use serde::Deserialize;
use std::net::SocketAddr;
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::ServeDir;

struct ApiError(PgForgeError);

impl From<PgForgeError> for ApiError {
    fn from(e: PgForgeError) -> Self {
        Self(e)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = match &self.0 {
            PgForgeError::ConnectionNotFound(_) => StatusCode::NOT_FOUND,
            PgForgeError::InvalidInput(_) | PgForgeError::ReadOnlyViolation => {
                StatusCode::BAD_REQUEST
            }
            _ => StatusCode::INTERNAL_SERVER_ERROR,
        };
        (status, Json(self.0.to_payload())).into_response()
    }
}

type ApiRes<T> = Result<Json<T>, ApiError>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct IdReq {
    id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UriReq {
    uri: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConnectReq {
    connection_id: String,
    database: Option<String>,
    password_override: Option<String>,
    #[serde(default)]
    save_password: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ControlServiceReq {
    service_name: String,
    action: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConnDbReq {
    connection_id: String,
    database: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SchemasReq {
    connection_id: String,
    database: String,
    #[serde(default)]
    include_system: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TableDetailReq {
    connection_id: String,
    database: String,
    schema: String,
    table: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ErdReq {
    connection_id: String,
    database: String,
    schema: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExecSqlReq {
    connection_id: String,
    database: String,
    sql: String,
    query_id: Option<String>,
    max_rows: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CancelQueryReq {
    query_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExplainReq {
    connection_id: String,
    database: String,
    sql: String,
    #[serde(default = "default_true")]
    analyze: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PidReq {
    connection_id: String,
    database: String,
    pid: i32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateRoleReq {
    connection_id: String,
    database: String,
    name: String,
    password: Option<String>,
    can_login: bool,
    is_superuser: bool,
    can_create_db: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToggleExtReq {
    connection_id: String,
    database: String,
    name: String,
    install: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateDbReq {
    connection_id: String,
    current_db: String,
    new_db: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TableOpReq {
    connection_id: String,
    database: String,
    schema: String,
    table: String,
    #[serde(default)]
    cascade: bool,
}

async fn health() -> &'static str {
    "ok"
}

async fn list_connections(State(e): State<PgForgeEngine>) -> ApiRes<Vec<ConnectionProfile>> {
    Ok(Json(e.list_connections()?))
}

async fn save_connection(
    State(e): State<PgForgeEngine>,
    Json(p): Json<ConnectionProfile>,
) -> ApiRes<ConnectionProfile> {
    Ok(Json(e.save_connection(p)?))
}

async fn delete_connection(
    State(e): State<PgForgeEngine>,
    Json(req): Json<IdReq>,
) -> ApiRes<bool> {
    e.delete_connection(&req.id)?;
    Ok(Json(true))
}

async fn parse_uri(
    State(e): State<PgForgeEngine>,
    Json(req): Json<UriReq>,
) -> ApiRes<ConnectionProfile> {
    Ok(Json(e.parse_uri(&req.uri)?))
}

async fn test_connection(
    State(e): State<PgForgeEngine>,
    Json(p): Json<ConnectionProfile>,
) -> ApiRes<TestConnectionResult> {
    Ok(Json(e.test_connection(&p).await?))
}

async fn connect(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ConnectReq>,
) -> ApiRes<ConnectResponse> {
    Ok(Json(
        e.connect(
            &req.connection_id,
            req.database.as_deref(),
            req.password_override,
            req.save_password,
        )
        .await?,
    ))
}

async fn disconnect(
    State(e): State<PgForgeEngine>,
    Json(req): Json<IdReq>,
) -> ApiRes<bool> {
    e.disconnect(&req.id).await?;
    Ok(Json(true))
}

async fn list_databases(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ConnDbReq>,
) -> ApiRes<Vec<DatabaseInfo>> {
    Ok(Json(
        e.list_databases(&req.connection_id, &req.database).await?,
    ))
}

async fn list_schemas(
    State(e): State<PgForgeEngine>,
    Json(req): Json<SchemasReq>,
) -> ApiRes<Vec<SchemaOverview>> {
    Ok(Json(
        e.list_schemas(&req.connection_id, &req.database, req.include_system)
            .await?,
    ))
}

async fn get_table_detail(
    State(e): State<PgForgeEngine>,
    Json(req): Json<TableDetailReq>,
) -> ApiRes<TableDetail> {
    Ok(Json(
        e.get_table_detail(&req.connection_id, &req.database, &req.schema, &req.table)
            .await?,
    ))
}

async fn get_erd_graph(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ErdReq>,
) -> ApiRes<ErdGraph> {
    Ok(Json(
        e.get_erd_graph(&req.connection_id, &req.database, req.schema.as_deref())
            .await?,
    ))
}

async fn get_autocomplete(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ConnDbReq>,
) -> ApiRes<AutocompleteSchema> {
    Ok(Json(
        e.get_autocomplete_schema(&req.connection_id, &req.database)
            .await?,
    ))
}

async fn execute_sql(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ExecSqlReq>,
) -> ApiRes<QueryResult> {
    Ok(Json(
        e.execute_sql(
            &req.connection_id,
            &req.database,
            &req.sql,
            req.query_id,
            req.max_rows,
        )
        .await?,
    ))
}

async fn cancel_query(
    State(e): State<PgForgeEngine>,
    Json(req): Json<CancelQueryReq>,
) -> ApiRes<bool> {
    Ok(Json(e.cancel_query(&req.query_id).await?))
}

async fn explain_sql(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ExplainReq>,
) -> ApiRes<ExplainResult> {
    Ok(Json(
        e.explain_sql(&req.connection_id, &req.database, &req.sql, req.analyze)
            .await?,
    ))
}

async fn fetch_table_data(
    State(e): State<PgForgeEngine>,
    Json(req): Json<TableDataRequest>,
) -> ApiRes<TableDataResponse> {
    Ok(Json(e.fetch_table_data(req).await?))
}

async fn apply_table_edits(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ApplyTableEditsRequest>,
) -> ApiRes<ApplyTableEditsResult> {
    Ok(Json(e.apply_table_edits(req).await?))
}

async fn list_history(State(e): State<PgForgeEngine>) -> ApiRes<Vec<QueryHistoryEntry>> {
    Ok(Json(e.list_history()?))
}

async fn clear_history(State(e): State<PgForgeEngine>) -> ApiRes<bool> {
    e.clear_history()?;
    Ok(Json(true))
}

async fn get_dashboard(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ConnDbReq>,
) -> ApiRes<DashboardSnapshot> {
    Ok(Json(
        e.get_dashboard_snapshot(&req.connection_id, &req.database)
            .await?,
    ))
}

async fn cancel_backend(
    State(e): State<PgForgeEngine>,
    Json(req): Json<PidReq>,
) -> ApiRes<bool> {
    Ok(Json(
        e.cancel_backend(&req.connection_id, &req.database, req.pid)
            .await?,
    ))
}

async fn terminate_backend(
    State(e): State<PgForgeEngine>,
    Json(req): Json<PidReq>,
) -> ApiRes<bool> {
    Ok(Json(
        e.terminate_backend(&req.connection_id, &req.database, req.pid)
            .await?,
    ))
}

async fn list_roles(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ConnDbReq>,
) -> ApiRes<Vec<RoleInfo>> {
    Ok(Json(e.list_roles(&req.connection_id, &req.database).await?))
}

async fn create_role(
    State(e): State<PgForgeEngine>,
    Json(req): Json<CreateRoleReq>,
) -> ApiRes<bool> {
    e.create_role(
        &req.connection_id,
        &req.database,
        &req.name,
        req.password.as_deref(),
        req.can_login,
        req.is_superuser,
        req.can_create_db,
    )
    .await?;
    Ok(Json(true))
}

async fn list_extensions(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ConnDbReq>,
) -> ApiRes<Vec<ExtensionInfo>> {
    Ok(Json(
        e.list_extensions(&req.connection_id, &req.database).await?,
    ))
}

async fn toggle_extension(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ToggleExtReq>,
) -> ApiRes<bool> {
    e.toggle_extension(&req.connection_id, &req.database, &req.name, req.install)
        .await?;
    Ok(Json(true))
}

async fn run_maintenance(
    State(e): State<PgForgeEngine>,
    Json(req): Json<MaintenanceRequest>,
) -> ApiRes<String> {
    Ok(Json(e.run_maintenance(req).await?))
}

async fn create_database(
    State(e): State<PgForgeEngine>,
    Json(req): Json<CreateDbReq>,
) -> ApiRes<bool> {
    e.create_database(&req.connection_id, &req.current_db, &req.new_db)
        .await?;
    Ok(Json(true))
}

async fn drop_table(
    State(e): State<PgForgeEngine>,
    Json(req): Json<TableOpReq>,
) -> ApiRes<bool> {
    e.drop_table(
        &req.connection_id,
        &req.database,
        &req.schema,
        &req.table,
        req.cascade,
    )
    .await?;
    Ok(Json(true))
}

async fn truncate_table(
    State(e): State<PgForgeEngine>,
    Json(req): Json<TableOpReq>,
) -> ApiRes<bool> {
    e.truncate_table(
        &req.connection_id,
        &req.database,
        &req.schema,
        &req.table,
        req.cascade,
    )
    .await?;
    Ok(Json(true))
}

async fn check_pg_binaries(
    State(e): State<PgForgeEngine>,
) -> ApiRes<pg_core::io::PgBinariesStatus> {
    Ok(Json(e.check_pg_binaries()))
}

async fn run_pg_dump(
    State(e): State<PgForgeEngine>,
    Json(req): Json<BackupRequest>,
) -> ApiRes<ToolExecutionResult> {
    Ok(Json(e.run_pg_dump(req).await?))
}

async fn import_table_data(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ImportDataRequest>,
) -> ApiRes<u64> {
    Ok(Json(e.import_table_data(req).await?))
}

async fn list_saved_queries(State(e): State<PgForgeEngine>) -> ApiRes<Vec<SavedQuery>> {
    Ok(Json(e.list_saved_queries()?))
}

async fn save_query(
    State(e): State<PgForgeEngine>,
    Json(q): Json<SavedQuery>,
) -> ApiRes<SavedQuery> {
    Ok(Json(e.save_query(q)?))
}

async fn delete_saved_query(
    State(e): State<PgForgeEngine>,
    Json(req): Json<IdReq>,
) -> ApiRes<bool> {
    e.delete_saved_query(&req.id)?;
    Ok(Json(true))
}

async fn discover_local_services(State(e): State<PgForgeEngine>) -> ApiRes<Vec<LocalServiceInfo>> {
    let list = tokio::task::spawn_blocking(move || e.discover_local_services())
        .await
        .map_err(|err| PgForgeError::ProcessError(err.to_string()))?;
    Ok(Json(list))
}

async fn control_local_service(
    State(e): State<PgForgeEngine>,
    Json(req): Json<ControlServiceReq>,
) -> ApiRes<String> {
    let msg = tokio::task::spawn_blocking(move || {
        e.control_local_service(&req.service_name, &req.action)
    })
    .await
    .map_err(|err| PgForgeError::ProcessError(err.to_string()))??;
    Ok(Json(msg))
}

#[tokio::main]
async fn main() {
    let engine = PgForgeEngine::new();
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let api = Router::new()
        .route("/health", get(health))
        .route("/discover_local_services", post(discover_local_services))
        .route("/control_local_service", post(control_local_service))
        .route("/list_connections", post(list_connections))
        .route("/save_connection", post(save_connection))
        .route("/delete_connection", post(delete_connection))
        .route("/parse_uri", post(parse_uri))
        .route("/test_connection", post(test_connection))
        .route("/connect", post(connect))
        .route("/disconnect", post(disconnect))
        .route("/list_databases", post(list_databases))
        .route("/list_schemas", post(list_schemas))
        .route("/get_table_detail", post(get_table_detail))
        .route("/get_erd_graph", post(get_erd_graph))
        .route("/get_autocomplete", post(get_autocomplete))
        .route("/execute_sql", post(execute_sql))
        .route("/cancel_query", post(cancel_query))
        .route("/explain_sql", post(explain_sql))
        .route("/fetch_table_data", post(fetch_table_data))
        .route("/apply_table_edits", post(apply_table_edits))
        .route("/list_history", post(list_history))
        .route("/clear_history", post(clear_history))
        .route("/list_saved_queries", post(list_saved_queries))
        .route("/save_query", post(save_query))
        .route("/delete_saved_query", post(delete_saved_query))
        .route("/get_dashboard", post(get_dashboard))
        .route("/cancel_backend", post(cancel_backend))
        .route("/terminate_backend", post(terminate_backend))
        .route("/list_roles", post(list_roles))
        .route("/create_role", post(create_role))
        .route("/list_extensions", post(list_extensions))
        .route("/toggle_extension", post(toggle_extension))
        .route("/run_maintenance", post(run_maintenance))
        .route("/create_database", post(create_database))
        .route("/drop_table", post(drop_table))
        .route("/truncate_table", post(truncate_table))
        .route("/check_pg_binaries", post(check_pg_binaries))
        .route("/run_pg_dump", post(run_pg_dump))
        .route("/import_table_data", post(import_table_data));

    let mut app = Router::new()
        .nest("/api", api)
        .layer(cors)
        .with_state(engine);

    let dist_dir = std::env::var("GJSQL_DIST_DIR")
        .or_else(|_| std::env::var("XQL_DIST_DIR"))
        .unwrap_or_else(|_| "dist".to_string());
    if std::path::Path::new(&dist_dir).exists() {
        app = app.fallback_service(ServeDir::new(dist_dir));
    }

    let port: u16 = std::env::var("GJSQL_PORT")
        .or_else(|_| std::env::var("XQL_PORT"))
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4190);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    println!("GJSQL Rust bridge listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
