import { invoke } from '@tauri-apps/api/core';
import type {
  ApplyTableEditsResult,
  AutocompleteSchema,
  ConnectionProfile,
  ConnectResponse,
  DashboardSnapshot,
  DatabaseInfo,
  ErdGraph,
  ExplainResult,
  ExtensionInfo,
  LocalServiceInfo,
  PgBinariesStatus,
  PgErrorPayload,
  QueryHistoryEntry,
  QueryResult,
  RoleInfo,
  SavedQuery,
  SchemaOverview,
  TableDataResponse,
  TableDetail,
  TestConnectionResult,
  ToolExecutionResult,
} from '../types/pg';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export class ApiClientError extends Error {
  detail?: string | null;
  hint?: string | null;
  code?: string | null;
  position?: number | null;

  constructor(payload: PgErrorPayload | string) {
    if (typeof payload === 'string') {
      super(payload);
    } else {
      super(payload.message || 'Database request failed');
      this.detail = payload.detail;
      this.hint = payload.hint;
      this.code = payload.code;
      this.position = payload.position;
    }
    this.name = 'ApiClientError';
  }
}

async function callBackend<T>(
  command: string,
  payload?: Record<string, unknown>,
  tauriArgs?: Record<string, unknown>
): Promise<T> {
  if (isTauriRuntime()) {
    try {
      return await invoke<T>(command, tauriArgs ?? payload ?? {});
    } catch (err) {
      if (err && typeof err === 'object' && 'message' in err) {
        throw new ApiClientError(err as PgErrorPayload);
      }
      throw new ApiClientError(String(err));
    }
  }

  const res = await fetch(`/api/${command}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });

  if (!res.ok) {
    const rawText = await res.text();
    let errBody: PgErrorPayload | string = rawText || `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(rawText) as PgErrorPayload;
      if (parsed && typeof parsed === 'object' && 'message' in parsed) {
        errBody = parsed;
      }
    } catch {
      // keep rawText
    }
    throw new ApiClientError(errBody);
  }
  return (await res.json()) as T;
}

export const api = {
  discoverLocalServices: () => callBackend<LocalServiceInfo[]>('discover_local_services'),
  controlLocalService: (serviceName: string, action: 'start' | 'stop' | 'restart') =>
    callBackend<string>('control_local_service', { serviceName, action }),
  listConnections: () => callBackend<ConnectionProfile[]>('list_connections'),
  saveConnection: (profile: ConnectionProfile) =>
    callBackend<ConnectionProfile>('save_connection', profile as unknown as Record<string, unknown>, {
      profile,
    }),
  deleteConnection: (id: string) => callBackend<boolean>('delete_connection', { id }),
  parseUri: (uri: string) => callBackend<ConnectionProfile>('parse_uri', { uri }),
  testConnection: (profile: ConnectionProfile) =>
    callBackend<TestConnectionResult>(
      'test_connection',
      profile as unknown as Record<string, unknown>,
      { profile }
    ),
  connect: (
    connectionId: string,
    database?: string,
    passwordOverride?: string | null,
    savePassword = false
  ) =>
    callBackend<ConnectResponse>('connect', {
      connectionId,
      database: database ?? null,
      passwordOverride: passwordOverride ?? null,
      savePassword,
    }),
  disconnect: (id: string) => callBackend<boolean>('disconnect', { id }),
  listDatabases: (connectionId: string, database: string) =>
    callBackend<DatabaseInfo[]>('list_databases', { connectionId, database }),
  listSchemas: (connectionId: string, database: string, includeSystem = false) =>
    callBackend<SchemaOverview[]>('list_schemas', { connectionId, database, includeSystem }),
  getTableDetail: (connectionId: string, database: string, schema: string, table: string) =>
    callBackend<TableDetail>('get_table_detail', { connectionId, database, schema, table }),
  getErdGraph: (connectionId: string, database: string, schema?: string | null) =>
    callBackend<ErdGraph>('get_erd_graph', { connectionId, database, schema: schema ?? null }),
  getAutocomplete: (connectionId: string, database: string) =>
    callBackend<AutocompleteSchema>('get_autocomplete', { connectionId, database }),
  executeSql: (
    connectionId: string,
    database: string,
    sql: string,
    queryId?: string,
    maxRows?: number
  ) =>
    callBackend<QueryResult>('execute_sql', {
      connectionId,
      database,
      sql,
      queryId: queryId ?? null,
      maxRows: maxRows ?? null,
    }),
  cancelQuery: (queryId: string) => callBackend<boolean>('cancel_query', { queryId }),
  explainSql: (connectionId: string, database: string, sql: string, analyze = true) =>
    callBackend<ExplainResult>('explain_sql', { connectionId, database, sql, analyze }),
  fetchTableData: (req: {
    connectionId: string;
    database: string;
    schema: string;
    table: string;
    limit: number;
    offset: number;
    whereClause?: string | null;
    orderBy?: string | null;
    orderDir?: 'asc' | 'desc' | null;
  }) => callBackend<TableDataResponse>('fetch_table_data', req, { req }),
  applyTableEdits: (req: {
    connectionId: string;
    database: string;
    schema: string;
    table: string;
    updates: { pkValues: Record<string, string | null>; changes: Record<string, string | null> }[];
    inserts: Record<string, string | null>[];
    deletes: { pkValues: Record<string, string | null> }[];
  }) => callBackend<ApplyTableEditsResult>('apply_table_edits', req, { req }),
  listHistory: () => callBackend<QueryHistoryEntry[]>('list_history'),
  clearHistory: () => callBackend<boolean>('clear_history'),
  listSavedQueries: () => callBackend<SavedQuery[]>('list_saved_queries'),
  saveQuery: (query: SavedQuery) =>
    callBackend<SavedQuery>('save_query', query as unknown as Record<string, unknown>, { query }),
  deleteSavedQuery: (id: string) => callBackend<boolean>('delete_saved_query', { id }),
  getDashboard: (connectionId: string, database: string) =>
    callBackend<DashboardSnapshot>('get_dashboard', { connectionId, database }),
  cancelBackend: (connectionId: string, database: string, pid: number) =>
    callBackend<boolean>('cancel_backend', { connectionId, database, pid }),
  terminateBackend: (connectionId: string, database: string, pid: number) =>
    callBackend<boolean>('terminate_backend', { connectionId, database, pid }),
  listRoles: (connectionId: string, database: string) =>
    callBackend<RoleInfo[]>('list_roles', { connectionId, database }),
  createRole: (params: {
    connectionId: string;
    database: string;
    name: string;
    password?: string;
    canLogin: boolean;
    isSuperuser: boolean;
    canCreateDb: boolean;
  }) => callBackend<boolean>('create_role', params),
  listExtensions: (connectionId: string, database: string) =>
    callBackend<ExtensionInfo[]>('list_extensions', { connectionId, database }),
  toggleExtension: (connectionId: string, database: string, name: string, install: boolean) =>
    callBackend<boolean>('toggle_extension', { connectionId, database, name, install }),
  runMaintenance: (req: {
    connectionId: string;
    database: string;
    schema?: string | null;
    table?: string | null;
    action: string;
  }) => callBackend<string>('run_maintenance', req, { req }),
  createDatabase: (connectionId: string, currentDb: string, newDb: string) =>
    callBackend<boolean>('create_database', { connectionId, currentDb, newDb }),
  dropTable: (
    connectionId: string,
    database: string,
    schema: string,
    table: string,
    cascade = false
  ) => callBackend<boolean>('drop_table', { connectionId, database, schema, table, cascade }),
  truncateTable: (
    connectionId: string,
    database: string,
    schema: string,
    table: string,
    cascade = false
  ) => callBackend<boolean>('truncate_table', { connectionId, database, schema, table, cascade }),
  checkPgBinaries: () => callBackend<PgBinariesStatus>('check_pg_binaries'),
  runPgDump: (req: {
    connectionId: string;
    database: string;
    outputPath: string;
    format: string;
    schemaOnly: boolean;
    dataOnly: boolean;
    schemaFilter?: string | null;
  }) => callBackend<ToolExecutionResult>('run_pg_dump', req, { req }),
  importTableData: (req: {
    connectionId: string;
    database: string;
    schema: string;
    table: string;
    format: 'csv' | 'json';
    content: string;
    hasHeader: boolean;
  }) => callBackend<number>('import_table_data', req, { req }),
};
