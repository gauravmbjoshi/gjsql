export type SslMode = 'disable' | 'prefer' | 'require';
export type EnvironmentTag = 'local' | 'development' | 'staging' | 'production';
export type DbEngine = 'postgres' | 'mysql' | 'sqlite';

export interface LocalServiceInfo {
  id: string;
  serviceName: string;
  displayName: string;
  engine: DbEngine;
  version?: string | null;
  status: 'running' | 'stopped' | 'unknown';
  host: string;
  port: number;
  defaultUser: string;
  defaultDatabase: string;
  dataDir?: string | null;
  canControl: boolean;
}

export interface SshTunnelConfig {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  keyPath?: string | null;
}

export interface ConnectionProfile {
  id: string;
  name: string;
  group: string;
  engine?: DbEngine;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  filePath?: string | null;
  serviceName?: string | null;
  sslMode: SslMode;
  environment: EnvironmentTag;
  readOnly: boolean;
  connectTimeoutSecs: number;
  sshTunnel?: SshTunnelConfig | null;
  color?: string | null;
}

export interface TestConnectionResult {
  ok: boolean;
  latencyMs: number;
  serverVersion: string;
  currentDatabase: string;
  currentUser: string;
}

export interface DatabaseInfo {
  name: string;
  owner: string;
  encoding: string;
  sizeBytes: number;
  sizePretty: string;
  isTemplate: boolean;
  allowConnections: boolean;
  activeConnections: number;
}

export interface ConnectResponse {
  connectionId: string;
  database: string;
  serverVersion: string;
  serverVersionNum: number;
  isSuperuser: boolean;
  databases: DatabaseInfo[];
}

export interface TableSummary {
  schema: string;
  name: string;
  owner: string;
  rowEstimate: number;
  totalSize: string;
  totalSizeBytes: number;
  comment?: string | null;
  hasPrimaryKey: boolean;
}

export interface ViewSummary {
  schema: string;
  name: string;
  owner: string;
  isMaterialized: boolean;
  definition?: string | null;
}

export interface FunctionSummary {
  oid: number;
  schema: string;
  name: string;
  arguments: string;
  returnType: string;
  language: string;
  kind: string;
  definition?: string | null;
}

export interface SequenceSummary {
  schema: string;
  name: string;
  dataType: string;
  startValue: number;
  minValue: number;
  maxValue: number;
  incrementBy: number;
  lastValue?: number | null;
}

export interface CustomTypeSummary {
  schema: string;
  name: string;
  kind: string;
  values: string[];
}

export interface SchemaOverview {
  name: string;
  owner: string;
  tables: TableSummary[];
  views: ViewSummary[];
  materializedViews: ViewSummary[];
  functions: FunctionSummary[];
  sequences: SequenceSummary[];
  customTypes: CustomTypeSummary[];
}

export interface ColumnDetail {
  name: string;
  ordinalPosition: number;
  dataType: string;
  udtName: string;
  isNullable: boolean;
  defaultValue?: string | null;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  fkTarget?: string | null;
  comment?: string | null;
  maxLength?: number | null;
}

export interface ConstraintDetail {
  name: string;
  constraintType: string;
  definition: string;
  columns: string[];
}

export interface IndexDetail {
  name: string;
  method: string;
  isUnique: boolean;
  isPrimary: boolean;
  isValid: boolean;
  sizePretty: string;
  scans: number;
  definition: string;
}

export interface TriggerDetail {
  name: string;
  timing: string;
  events: string;
  enabled: boolean;
  definition: string;
}

export interface TableStats {
  rowEstimate: number;
  liveTuples: number;
  deadTuples: number;
  tableSize: string;
  indexSize: string;
  toastSize: string;
  totalSize: string;
  seqScans: number;
  idxScans: number;
  lastVacuum?: string | null;
  lastAutovacuum?: string | null;
  lastAnalyze?: string | null;
}

export interface TableDetail {
  schema: string;
  name: string;
  owner: string;
  comment?: string | null;
  columns: ColumnDetail[];
  constraints: ConstraintDetail[];
  indexes: IndexDetail[];
  triggers: TriggerDetail[];
  stats: TableStats;
  ddl: string;
}

export interface QueryColumn {
  name: string;
  typeOid: number;
  typeName: string;
}

export interface QueryResult {
  queryId: string;
  columns: QueryColumn[];
  rows: (string | null)[][];
  rowCount: number;
  rowsAffected?: number | null;
  executionTimeMs: number;
  truncated: boolean;
  notices: string[];
  commandTag: string;
}

export interface TableDataResponse {
  columns: ColumnDetail[];
  result: QueryResult;
  totalEstimate: number;
  primaryKeys: string[];
}

export interface ApplyTableEditsResult {
  updated: number;
  inserted: number;
  deleted: number;
  executedSql: string[];
  executionTimeMs: number;
}

export interface ExplainResult {
  planJson: unknown;
  executionTimeMs: number;
  planningTimeMs?: number | null;
  totalCost?: number | null;
}

export interface ErdColumn {
  name: string;
  dataType: string;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  isNullable: boolean;
}

export interface ErdTable {
  schema: string;
  name: string;
  columns: ErdColumn[];
}

export interface ErdRelation {
  constraintName: string;
  sourceSchema: string;
  sourceTable: string;
  sourceColumn: string;
  targetSchema: string;
  targetTable: string;
  targetColumn: string;
}

export interface ErdGraph {
  tables: ErdTable[];
  relations: ErdRelation[];
}

export interface ActiveSession {
  pid: number;
  database: string;
  username: string;
  applicationName: string;
  clientAddr: string;
  state: string;
  waitEventType?: string | null;
  waitEvent?: string | null;
  durationMs: number;
  query: string;
  backendType: string;
}

export interface LockInfo {
  pid: number;
  locktype: string;
  relation: string;
  mode: string;
  granted: boolean;
  username: string;
  query: string;
  state: string;
}

export interface TableBloatInfo {
  schema: string;
  table: string;
  totalSize: string;
  totalBytes: number;
  tableSize: string;
  indexSize: string;
  liveTuples: number;
  deadTuples: number;
  deadRatioPct: number;
  seqScans: number;
  idxScans: number;
  indexUsagePct: number;
}

export interface DashboardSnapshot {
  timestampMs: number;
  serverVersion: string;
  uptimeSeconds: number;
  activeConnections: number;
  idleConnections: number;
  maxConnections: number;
  dbSizeBytes: number;
  dbSizePretty: string;
  cacheHitRatio: number;
  xactCommit: number;
  xactRollback: number;
  tupFetched: number;
  tupInserted: number;
  tupUpdated: number;
  tupDeleted: number;
  blksHit: number;
  blksRead: number;
  sessions: ActiveSession[];
  locks: LockInfo[];
  tableStorage: TableBloatInfo[];
}

export interface RoleInfo {
  name: string;
  isSuperuser: boolean;
  canLogin: boolean;
  canCreateDb: boolean;
  canCreateRole: boolean;
  isReplication: boolean;
  bypassRls: boolean;
  connLimit: number;
  validUntil?: string | null;
  memberOf: string[];
}

export interface ExtensionInfo {
  name: string;
  defaultVersion?: string | null;
  installedVersion?: string | null;
  comment?: string | null;
}

export interface QueryHistoryEntry {
  id: string;
  connectionId: string;
  database: string;
  sql: string;
  timestamp: string;
  executionTimeMs: number;
  rowCount: number;
  success: boolean;
  error?: string | null;
}

export interface PgBinariesStatus {
  pgDump?: string | null;
  pgRestore?: string | null;
  psql?: string | null;
}

export interface ToolExecutionResult {
  success: boolean;
  command: string;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface AutocompleteSchema {
  schemas: string[];
  tables: Record<string, string[]>;
}

export interface PgErrorPayload {
  message: string;
  detail?: string | null;
  hint?: string | null;
  code?: string | null;
  position?: number | null;
}

export interface SavedQuery {
  id: string;
  name: string;
  folder: string;
  sql: string;
  connectionId?: string | null;
  database?: string | null;
  updatedAt: string;
}
