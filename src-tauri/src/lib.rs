use pg_core::error::PgForgeError;
use pg_core::io::PgBinariesStatus;
use pg_core::types::*;
use pg_core::PgForgeEngine;
use tauri::State;

type CmdRes<T> = Result<T, PgForgeError>;

#[tauri::command]
fn list_connections(engine: State<'_, PgForgeEngine>) -> CmdRes<Vec<ConnectionProfile>> {
    engine.list_connections()
}

#[tauri::command]
fn save_connection(
    engine: State<'_, PgForgeEngine>,
    profile: ConnectionProfile,
) -> CmdRes<ConnectionProfile> {
    engine.save_connection(profile)
}

#[tauri::command]
fn delete_connection(engine: State<'_, PgForgeEngine>, id: String) -> CmdRes<bool> {
    engine.delete_connection(&id)?;
    Ok(true)
}

#[tauri::command]
fn parse_uri(engine: State<'_, PgForgeEngine>, uri: String) -> CmdRes<ConnectionProfile> {
    engine.parse_uri(&uri)
}

#[tauri::command]
async fn test_connection(
    engine: State<'_, PgForgeEngine>,
    profile: ConnectionProfile,
) -> CmdRes<TestConnectionResult> {
    engine.test_connection(&profile).await
}

#[tauri::command]
async fn connect(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: Option<String>,
    password_override: Option<String>,
    save_password: Option<bool>,
) -> CmdRes<ConnectResponse> {
    engine
        .connect(
            &connection_id,
            database.as_deref(),
            password_override,
            save_password.unwrap_or(false),
        )
        .await
}

#[tauri::command]
async fn disconnect(engine: State<'_, PgForgeEngine>, id: String) -> CmdRes<bool> {
    engine.disconnect(&id).await?;
    Ok(true)
}

#[tauri::command]
async fn list_databases(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
) -> CmdRes<Vec<DatabaseInfo>> {
    engine.list_databases(&connection_id, &database).await
}

#[tauri::command]
async fn list_schemas(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    include_system: bool,
) -> CmdRes<Vec<SchemaOverview>> {
    engine
        .list_schemas(&connection_id, &database, include_system)
        .await
}

#[tauri::command]
async fn get_table_detail(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    schema: String,
    table: String,
) -> CmdRes<TableDetail> {
    engine
        .get_table_detail(&connection_id, &database, &schema, &table)
        .await
}

#[tauri::command]
async fn get_erd_graph(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    schema: Option<String>,
) -> CmdRes<ErdGraph> {
    engine
        .get_erd_graph(&connection_id, &database, schema.as_deref())
        .await
}

#[tauri::command]
async fn get_autocomplete(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
) -> CmdRes<AutocompleteSchema> {
    engine
        .get_autocomplete_schema(&connection_id, &database)
        .await
}

#[tauri::command]
async fn execute_sql(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    sql: String,
    query_id: Option<String>,
    max_rows: Option<usize>,
) -> CmdRes<QueryResult> {
    engine
        .execute_sql(&connection_id, &database, &sql, query_id, max_rows)
        .await
}

#[tauri::command]
async fn cancel_query(engine: State<'_, PgForgeEngine>, query_id: String) -> CmdRes<bool> {
    engine.cancel_query(&query_id).await
}

#[tauri::command]
async fn explain_sql(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    sql: String,
    analyze: bool,
) -> CmdRes<ExplainResult> {
    engine
        .explain_sql(&connection_id, &database, &sql, analyze)
        .await
}

#[tauri::command]
async fn fetch_table_data(
    engine: State<'_, PgForgeEngine>,
    req: TableDataRequest,
) -> CmdRes<TableDataResponse> {
    engine.fetch_table_data(req).await
}

#[tauri::command]
async fn apply_table_edits(
    engine: State<'_, PgForgeEngine>,
    req: ApplyTableEditsRequest,
) -> CmdRes<ApplyTableEditsResult> {
    engine.apply_table_edits(req).await
}

#[tauri::command]
fn list_history(engine: State<'_, PgForgeEngine>) -> CmdRes<Vec<QueryHistoryEntry>> {
    engine.list_history()
}

#[tauri::command]
fn clear_history(engine: State<'_, PgForgeEngine>) -> CmdRes<bool> {
    engine.clear_history()?;
    Ok(true)
}

#[tauri::command]
async fn get_dashboard(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
) -> CmdRes<DashboardSnapshot> {
    engine.get_dashboard_snapshot(&connection_id, &database).await
}

#[tauri::command]
async fn cancel_backend(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    pid: i32,
) -> CmdRes<bool> {
    engine.cancel_backend(&connection_id, &database, pid).await
}

#[tauri::command]
async fn terminate_backend(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    pid: i32,
) -> CmdRes<bool> {
    engine
        .terminate_backend(&connection_id, &database, pid)
        .await
}

#[tauri::command]
async fn list_roles(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
) -> CmdRes<Vec<RoleInfo>> {
    engine.list_roles(&connection_id, &database).await
}

#[tauri::command]
async fn create_role(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    name: String,
    password: Option<String>,
    can_login: bool,
    is_superuser: bool,
    can_create_db: bool,
) -> CmdRes<bool> {
    engine
        .create_role(
            &connection_id,
            &database,
            &name,
            password.as_deref(),
            can_login,
            is_superuser,
            can_create_db,
        )
        .await?;
    Ok(true)
}

#[tauri::command]
async fn list_extensions(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
) -> CmdRes<Vec<ExtensionInfo>> {
    engine.list_extensions(&connection_id, &database).await
}

#[tauri::command]
async fn toggle_extension(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    name: String,
    install: bool,
) -> CmdRes<bool> {
    engine
        .toggle_extension(&connection_id, &database, &name, install)
        .await?;
    Ok(true)
}

#[tauri::command]
async fn run_maintenance(
    engine: State<'_, PgForgeEngine>,
    req: MaintenanceRequest,
) -> CmdRes<String> {
    engine.run_maintenance(req).await
}

#[tauri::command]
async fn create_database(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    current_db: String,
    new_db: String,
) -> CmdRes<bool> {
    engine
        .create_database(&connection_id, &current_db, &new_db)
        .await?;
    Ok(true)
}

#[tauri::command]
async fn drop_table(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    schema: String,
    table: String,
    cascade: bool,
) -> CmdRes<bool> {
    engine
        .drop_table(&connection_id, &database, &schema, &table, cascade)
        .await?;
    Ok(true)
}

#[tauri::command]
async fn truncate_table(
    engine: State<'_, PgForgeEngine>,
    connection_id: String,
    database: String,
    schema: String,
    table: String,
    cascade: bool,
) -> CmdRes<bool> {
    engine
        .truncate_table(&connection_id, &database, &schema, &table, cascade)
        .await?;
    Ok(true)
}

#[tauri::command]
fn check_pg_binaries(engine: State<'_, PgForgeEngine>) -> PgBinariesStatus {
    engine.check_pg_binaries()
}

#[tauri::command]
async fn run_pg_dump(
    engine: State<'_, PgForgeEngine>,
    req: BackupRequest,
) -> CmdRes<ToolExecutionResult> {
    engine.run_pg_dump(req).await
}

#[tauri::command]
async fn import_table_data(
    engine: State<'_, PgForgeEngine>,
    req: ImportDataRequest,
) -> CmdRes<u64> {
    engine.import_table_data(req).await
}

#[tauri::command]
fn list_saved_queries(engine: State<'_, PgForgeEngine>) -> CmdRes<Vec<SavedQuery>> {
    engine.list_saved_queries()
}

#[tauri::command]
fn save_query(engine: State<'_, PgForgeEngine>, query: SavedQuery) -> CmdRes<SavedQuery> {
    engine.save_query(query)
}

#[tauri::command]
fn delete_saved_query(engine: State<'_, PgForgeEngine>, id: String) -> CmdRes<bool> {
    engine.delete_saved_query(&id)?;
    Ok(true)
}

#[tauri::command]
async fn discover_local_services(engine: State<'_, PgForgeEngine>) -> CmdRes<Vec<LocalServiceInfo>> {
    let eng = engine.inner().clone();
    tokio::task::spawn_blocking(move || eng.discover_local_services())
        .await
        .map_err(|e| PgForgeError::ProcessError(e.to_string()))
}

#[tauri::command]
async fn control_local_service(
    engine: State<'_, PgForgeEngine>,
    service_name: String,
    action: String,
) -> CmdRes<String> {
    let eng = engine.inner().clone();
    tokio::task::spawn_blocking(move || eng.control_local_service(&service_name, &action))
        .await
        .map_err(|e| PgForgeError::ProcessError(e.to_string()))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(PgForgeEngine::new())
        .invoke_handler(tauri::generate_handler![
            discover_local_services,
            control_local_service,
            list_connections,
            save_connection,
            delete_connection,
            parse_uri,
            test_connection,
            connect,
            disconnect,
            list_databases,
            list_schemas,
            get_table_detail,
            get_erd_graph,
            get_autocomplete,
            execute_sql,
            cancel_query,
            explain_sql,
            fetch_table_data,
            apply_table_edits,
            list_history,
            clear_history,
            list_saved_queries,
            save_query,
            delete_saved_query,
            get_dashboard,
            cancel_backend,
            terminate_backend,
            list_roles,
            create_role,
            list_extensions,
            toggle_extension,
            run_maintenance,
            create_database,
            drop_table,
            truncate_table,
            check_pg_binaries,
            run_pg_dump,
            import_table_data,
        ])
        .run(tauri::generate_context!())
        .expect("error while running GJSQL desktop application");
}
