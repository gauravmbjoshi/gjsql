import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Code2,
  Database,
  Edit3,
  Eye,
  FolderTree,
  Hash,
  Layers,
  Loader2,
  Play,
  PlugZap,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Server,
  Shapes,
  Square,
  Table2,
  Trash2,
  Unplug,
} from 'lucide-react';
import { api } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import type { ConnectionProfile, DbEngine, LocalServiceInfo } from '../types/pg';

const ENGINE_BADGE: Record<DbEngine, { label: string; cls: string }> = {
  postgres: { label: 'PG', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/30' },
  mysql: { label: 'MY', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  sqlite: { label: 'SQLite', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
};

export const SidebarExplorer: React.FC = () => {
  const {
    connections,
    localServices,
    loadingServices,
    controllingService,
    savedQueries,
    activeConnectionId,
    activeDatabase,
    databases,
    connectingId,
    schemas,
    loadingSchemas,
    includeSystemSchemas,
    setIncludeSystemSchemas,
    connectToServer,
    disconnectServer,
    switchDatabase,
    deleteConnection,
    deleteSavedQuery,
    refreshLocalServices,
    controlService,
    openConnectionModal,
    refreshSchemas,
    openTab,
    openCreateTableModal,
    pushToast,
  } = useAppStore();

  const [filter, setFilter] = useState('');
  const [dbsExpanded, setDbsExpanded] = useState(true);
  const [expandedSchemas, setExpandedSchemas] = useState<Record<string, boolean>>({
    public: true,
    main: true,
    analytics: true,
  });
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    'public:tables': true,
    'main:tables': true,
    'analytics:tables': true,
  });

  const toggleSchema = (name: string) =>
    setExpandedSchemas((s) => ({ ...s, [name]: !s[name] }));

  const toggleGroup = (key: string) =>
    setExpandedGroups((s) => ({ ...s, [key]: !s[key] }));

  const findMatchingService = (conn: ConnectionProfile): LocalServiceInfo | undefined => {
    const engine = conn.engine ?? 'postgres';
    return localServices.find(
      (s) =>
        (conn.serviceName && s.serviceName === conn.serviceName) ||
        (s.engine === engine &&
          (conn.host === '127.0.0.1' || conn.host === 'localhost') &&
          s.port === conn.port)
    );
  };

  const filteredSchemas = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return schemas;
    return schemas
      .map((s) => ({
        ...s,
        tables: s.tables.filter((t) => t.name.toLowerCase().includes(q)),
        views: s.views.filter((v) => v.name.toLowerCase().includes(q)),
        materializedViews: s.materializedViews.filter((v) => v.name.toLowerCase().includes(q)),
        functions: s.functions.filter((f) => f.name.toLowerCase().includes(q)),
        sequences: s.sequences.filter((sq) => sq.name.toLowerCase().includes(q)),
        customTypes: s.customTypes.filter((ct) => ct.name.toLowerCase().includes(q)),
      }))
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.tables.length > 0 ||
          s.views.length > 0 ||
          s.materializedViews.length > 0 ||
          s.functions.length > 0 ||
          s.sequences.length > 0 ||
          s.customTypes.length > 0
      );
  }, [schemas, filter]);

  const handleDropTable = async (schema: string, table: string) => {
    if (!activeConnectionId || !activeDatabase) return;
    if (!window.confirm(`Drop table "${schema}"."${table}"? This cannot be undone.`)) return;
    try {
      await api.dropTable(activeConnectionId, activeDatabase, schema, table, false);
      pushToast('success', `Dropped table ${schema}.${table}`);
      await refreshSchemas();
    } catch (e) {
      pushToast('error', (e as Error).message);
    }
  };

  const activeConn = connections.find((c) => c.id === activeConnectionId);
  const activeEngine = activeConn?.engine ?? 'postgres';

  return (
    <aside className="h-full flex flex-col select-none bg-slate-50 dark:bg-[#0d1117] border-r border-slate-200 dark:border-slate-800/90">
      {/* Servers & Local Services Section */}
      <div className="p-2.5 border-b border-slate-200 dark:border-slate-800/80">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Server className="w-3 h-3" />
            Servers ({connections.length})
          </span>
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => void refreshLocalServices()}
              title="Scan local PostgreSQL / MySQL services & refresh status"
              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-emerald-400 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loadingServices ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => openConnectionModal(null)}
              title="Add New Server Connection (PostgreSQL, MySQL, SQLite)"
              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-sky-400 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="space-y-1.5 max-h-56 overflow-y-auto">
          {connections.length === 0 ? (
            <button
              onClick={() => openConnectionModal(null)}
              className="w-full py-2 px-2.5 rounded-md border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 hover:border-sky-500 hover:text-sky-400 transition-colors cursor-pointer"
            >
              + Add Database Connection
            </button>
          ) : (
            connections.map((conn) => {
              const isActive = activeConnectionId === conn.id;
              const isConnecting = connectingId === conn.id;
              const engine: DbEngine = conn.engine ?? 'postgres';
              const badge = ENGINE_BADGE[engine];
              const svc = findMatchingService(conn);
              const isSvcBusy = svc && controllingService === svc.serviceName;
              const isStopped = svc?.status === 'stopped';

              return (
                <div
                  key={conn.id}
                  className={`group rounded-md border transition-colors ${
                    isActive
                      ? 'bg-sky-500/12 text-sky-700 dark:text-sky-200 border-sky-500/35'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 border-slate-200/60 dark:border-slate-800/80'
                  }`}
                >
                  <div
                    onClick={() => {
                      if (isStopped && svc?.canControl) {
                        pushToast(
                          'info',
                          `${svc.displayName} service is stopped. Click Start below to launch it.`
                        );
                        return;
                      }
                      if (!isActive) void connectToServer(conn.id);
                    }}
                    className="flex items-center gap-2 px-2 py-1.5 text-xs cursor-pointer"
                  >
                    <span
                      className={`px-1 py-0.5 rounded text-[9px] font-bold border shrink-0 ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate leading-tight flex items-center gap-1.5">
                        <span className="truncate">{conn.name}</span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {engine === 'sqlite'
                          ? conn.filePath || conn.database
                          : `${conn.host}:${conn.port}/${conn.database}`}
                      </div>
                    </div>

                    {isConnecting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                    ) : (
                      <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                        {isActive ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void disconnectServer(conn.id);
                            }}
                            title="Disconnect"
                            className="p-1 rounded hover:bg-slate-700/60 text-slate-400 hover:text-amber-400"
                          >
                            <Unplug className="w-3 h-3" />
                          </button>
                        ) : (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void connectToServer(conn.id);
                            }}
                            title="Connect"
                            className="p-1 rounded hover:bg-slate-700/60 text-slate-400 hover:text-emerald-400"
                          >
                            <PlugZap className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openConnectionModal(conn);
                          }}
                          title="Edit Connection"
                          className="p-1 rounded hover:bg-slate-700/60 text-slate-400 hover:text-sky-400"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (window.confirm(`Delete connection "${conn.name}"?`)) {
                              void deleteConnection(conn.id);
                            }
                          }}
                          title="Delete Connection"
                          className="p-1 rounded hover:bg-slate-700/60 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Live Local Service Status & Start/Stop/Restart Controls */}
                  {svc && (
                    <div className="flex items-center justify-between px-2 py-1 border-t border-slate-200/70 dark:border-slate-800/80 bg-slate-100/60 dark:bg-[#0b0e14]/70 rounded-b-md text-[10px]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            svc.status === 'running'
                              ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.7)]'
                              : 'bg-rose-500'
                          }`}
                        />
                        <span
                          className={
                            svc.status === 'running' ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {svc.status === 'running' ? 'Running' : 'Stopped'}
                        </span>
                      </span>

                      {svc.canControl && (
                        <div className="flex items-center gap-1">
                          {isSvcBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                          ) : svc.status === 'running' ? (
                            <>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void controlService(svc.serviceName, 'restart');
                                }}
                                title={`Restart ${svc.serviceName}`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 hover:bg-amber-500/20 text-slate-500 dark:text-slate-300 hover:text-amber-400 cursor-pointer"
                              >
                                <RotateCw className="w-2.5 h-2.5" />
                                Restart
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void controlService(svc.serviceName, 'stop');
                                }}
                                title={`Stop ${svc.serviceName}`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 hover:bg-rose-500/20 text-slate-500 dark:text-slate-300 hover:text-rose-400 cursor-pointer"
                              >
                                <Square className="w-2.5 h-2.5 fill-current" />
                                Stop
                              </button>
                            </>
                          ) : (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                void controlService(svc.serviceName, 'start');
                              }}
                              title={`Start ${svc.serviceName}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium cursor-pointer"
                            >
                              <Play className="w-2.5 h-2.5 fill-current" />
                              Start Service
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Databases + Schema Explorer Section */}
      {activeConnectionId && activeDatabase ? (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Databases List (pgAdmin 4 style) */}
          {databases.length > 1 && (
            <div className="border-b border-slate-200 dark:border-slate-800/80 p-1.5">
              <button
                onClick={() => setDbsExpanded((v) => !v)}
                className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                {dbsExpanded ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
                <span>Databases ({databases.length})</span>
              </button>
              {dbsExpanded && (
                <div className="mt-0.5 space-y-0.5 max-h-32 overflow-y-auto pl-1">
                  {databases.map((db) => {
                    const isCur = db.name === activeDatabase;
                    return (
                      <button
                        key={db.name}
                        onClick={() => !isCur && void switchDatabase(db.name)}
                        className={`w-full flex items-center gap-1.5 px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                          isCur
                            ? 'bg-sky-500/15 text-sky-400 font-medium'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 hover:text-slate-200'
                        }`}
                      >
                        <Database
                          className={`w-3 h-3 shrink-0 ${
                            isCur ? 'text-sky-400' : 'text-amber-400/70'
                          }`}
                        />
                        <span className="truncate font-mono text-[11.5px] flex-1 text-left">
                          {db.name}
                        </span>
                        <span className="text-[10px] font-mono opacity-60">{db.sizePretty}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Explorer Filter Bar */}
          <div className="p-2 border-b border-slate-200 dark:border-slate-800/80 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <FolderTree className="w-3 h-3" />
                {activeDatabase}
              </span>
              <div className="flex items-center gap-1">
                {activeEngine === 'postgres' && (
                  <label
                    title="Include pg_catalog & information_schema"
                    className="flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer mr-1"
                  >
                    <input
                      type="checkbox"
                      checked={includeSystemSchemas}
                      onChange={(e) => void setIncludeSystemSchemas(e.target.checked)}
                      className="w-3 h-3 rounded"
                    />
                    sys
                  </label>
                )}
                <button
                  onClick={() => openCreateTableModal(schemas[0]?.name ?? 'public')}
                  title="New Table"
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 hover:text-sky-400 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => void refreshSchemas()}
                  title="Refresh Catalog"
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 hover:text-sky-400 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingSchemas ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter tables, views, functions..."
                className="w-full h-7 pl-7 pr-2 rounded-md text-xs bg-white dark:bg-[#161b22] border border-slate-200 dark:border-slate-700/70 text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5 text-xs">
            {filteredSchemas.map((schema) => {
              const isOpen =
                expandedSchemas[schema.name] ?? (filter.length > 0 || schemas.length === 1);
              return (
                <div key={schema.name}>
                  <button
                    onClick={() => toggleSchema(schema.name)}
                    className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-200 font-medium cursor-pointer"
                  >
                    {isOpen ? (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <Database className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">{schema.name}</span>
                    <span className="ml-auto text-[10px] text-slate-500 font-mono">
                      {schema.tables.length}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="pl-3.5 mt-0.5 space-y-0.5">
                      {/* Tables */}
                      <TreeGroup
                        label="Tables"
                        count={schema.tables.length}
                        open={
                          expandedGroups[`${schema.name}:tables`] ??
                          (filter.length > 0 || schemas.length === 1)
                        }
                        onToggle={() => toggleGroup(`${schema.name}:tables`)}
                      >
                        {schema.tables.map((tbl) => (
                          <div
                            key={tbl.name}
                            onClick={() =>
                              openTab({
                                type: 'table-data',
                                title: tbl.name,
                                connectionId: activeConnectionId,
                                database: activeDatabase,
                                schema: schema.name,
                                table: tbl.name,
                              })
                            }
                            className="group flex items-center gap-1.5 px-2 py-1 rounded hover:bg-sky-500/10 text-slate-700 dark:text-slate-300 cursor-pointer"
                          >
                            <Table2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            <span className="truncate flex-1 font-mono text-[12px]">
                              {tbl.name}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono group-hover:hidden">
                              {tbl.rowEstimate > 0
                                ? tbl.rowEstimate.toLocaleString()
                                : tbl.totalSize}
                            </span>
                            <div className="hidden group-hover:flex items-center gap-0.5">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openTab({
                                    type: 'table-structure',
                                    title: `${tbl.name} [DDL]`,
                                    connectionId: activeConnectionId,
                                    database: activeDatabase,
                                    schema: schema.name,
                                    table: tbl.name,
                                  });
                                }}
                                title="Inspect Columns, Indexes & DDL"
                                className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-indigo-300"
                              >
                                <Layers className="w-3 h-3" />
                              </button>
                              {activeEngine === 'postgres' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDropTable(schema.name, tbl.name);
                                  }}
                                  title="Drop Table"
                                  className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-rose-400"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </TreeGroup>

                      {/* Views */}
                      {schema.views.length > 0 && (
                        <TreeGroup
                          label="Views"
                          count={schema.views.length}
                          open={expandedGroups[`${schema.name}:views`] ?? filter.length > 0}
                          onToggle={() => toggleGroup(`${schema.name}:views`)}
                        >
                          {schema.views.map((v) => (
                            <button
                              key={v.name}
                              onClick={() =>
                                openTab({
                                  type: 'query',
                                  title: v.name,
                                  connectionId: activeConnectionId,
                                  database: activeDatabase,
                                  initialSql:
                                    activeEngine === 'mysql'
                                      ? `SELECT * FROM \`${schema.name}\`.\`${v.name}\` LIMIT 100;`
                                      : `SELECT * FROM "${schema.name}"."${v.name}" LIMIT 100;`,
                                })
                              }
                              className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-sky-500/10 text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                              <span className="truncate font-mono text-[12px]">{v.name}</span>
                            </button>
                          ))}
                        </TreeGroup>
                      )}

                      {/* Materialized Views */}
                      {schema.materializedViews.length > 0 && (
                        <TreeGroup
                          label="Materialized Views"
                          count={schema.materializedViews.length}
                          open={expandedGroups[`${schema.name}:mviews`] ?? filter.length > 0}
                          onToggle={() => toggleGroup(`${schema.name}:mviews`)}
                        >
                          {schema.materializedViews.map((v) => (
                            <button
                              key={v.name}
                              onClick={() =>
                                openTab({
                                  type: 'query',
                                  title: v.name,
                                  connectionId: activeConnectionId,
                                  database: activeDatabase,
                                  initialSql: `SELECT * FROM "${schema.name}"."${v.name}" LIMIT 100;`,
                                })
                              }
                              className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-sky-500/10 text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                              <span className="truncate font-mono text-[12px]">{v.name}</span>
                            </button>
                          ))}
                        </TreeGroup>
                      )}

                      {/* Functions */}
                      {schema.functions.length > 0 && (
                        <TreeGroup
                          label="Functions"
                          count={schema.functions.length}
                          open={expandedGroups[`${schema.name}:funcs`] ?? filter.length > 0}
                          onToggle={() => toggleGroup(`${schema.name}:funcs`)}
                        >
                          {schema.functions.map((f) => (
                            <button
                              key={f.oid}
                              onClick={() =>
                                openTab({
                                  type: 'query',
                                  title: `${f.name}()`,
                                  connectionId: activeConnectionId,
                                  database: activeDatabase,
                                  initialSql:
                                    f.definition ??
                                    `-- ${f.kind} ${schema.name}.${f.name}(${f.arguments}) RETURNS ${f.returnType}`,
                                })
                              }
                              className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-sky-500/10 text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              <Code2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              <span className="truncate font-mono text-[12px]">{f.name}</span>
                            </button>
                          ))}
                        </TreeGroup>
                      )}

                      {/* Sequences */}
                      {schema.sequences.length > 0 && (
                        <TreeGroup
                          label="Sequences"
                          count={schema.sequences.length}
                          open={expandedGroups[`${schema.name}:seqs`] ?? filter.length > 0}
                          onToggle={() => toggleGroup(`${schema.name}:seqs`)}
                        >
                          {schema.sequences.map((sq) => (
                            <div
                              key={sq.name}
                              className="flex items-center gap-1.5 px-2 py-1 text-slate-600 dark:text-slate-400"
                            >
                              <Hash className="w-3 h-3 text-slate-500 shrink-0" />
                              <span className="truncate font-mono text-[11px] flex-1">
                                {sq.name}
                              </span>
                              <span className="text-[10px] font-mono text-slate-500">
                                {sq.lastValue ?? sq.startValue}
                              </span>
                            </div>
                          ))}
                        </TreeGroup>
                      )}

                      {/* Custom Types & Enums */}
                      {schema.customTypes.length > 0 && (
                        <TreeGroup
                          label="Types / Enums"
                          count={schema.customTypes.length}
                          open={expandedGroups[`${schema.name}:types`] ?? filter.length > 0}
                          onToggle={() => toggleGroup(`${schema.name}:types`)}
                        >
                          {schema.customTypes.map((ct) => (
                            <div
                              key={ct.name}
                              title={ct.values.length > 0 ? ct.values.join(', ') : ct.kind}
                              className="flex items-center gap-1.5 px-2 py-1 text-slate-600 dark:text-slate-400"
                            >
                              <Shapes className="w-3 h-3 text-pink-400 shrink-0" />
                              <span className="truncate font-mono text-[11px] flex-1">
                                {ct.name}
                              </span>
                              <span className="text-[10px] text-slate-500">{ct.kind}</span>
                            </div>
                          ))}
                        </TreeGroup>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-500">
          <Database className="w-8 h-8 mb-2 opacity-30" />
          <p className="text-xs">
            Click a detected server above (or add PostgreSQL, MySQL, or SQLite) to browse databases.
          </p>
        </div>
      )}

      {/* Saved Queries Section */}
      {savedQueries.length > 0 && (
        <div className="shrink-0 max-h-40 border-t border-slate-200 dark:border-slate-800/80 p-2 flex flex-col">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Bookmark className="w-3 h-3 text-violet-400" />
              Saved Queries ({savedQueries.length})
            </span>
          </div>
          <div className="overflow-y-auto space-y-0.5 text-xs">
            {savedQueries.map((sq) => (
              <div
                key={sq.id}
                onClick={() => {
                  const cid = activeConnectionId ?? sq.connectionId;
                  const db = activeDatabase ?? sq.database;
                  if (!cid || !db) {
                    pushToast('info', 'Connect to a server first to open this saved query');
                    return;
                  }
                  openTab({
                    type: 'query',
                    title: sq.name,
                    connectionId: cid,
                    database: db,
                    initialSql: sq.sql,
                  });
                }}
                className="group flex items-center gap-1.5 px-2 py-1 rounded hover:bg-violet-500/10 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                <Bookmark className="w-3 h-3 text-violet-400 shrink-0" />
                <span className="truncate flex-1">{sq.name}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteSavedQuery(sq.id);
                  }}
                  title="Delete saved query"
                  className="hidden group-hover:block p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-rose-400"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
};

const TreeGroup: React.FC<{
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ label, count, open, onToggle, children }) => (
  <div>
    <button
      onClick={onToggle}
      className="w-full flex items-center gap-1 px-1 py-0.5 rounded text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
    >
      {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
      <span>{label}</span>
      <span className="ml-auto text-[10px] font-mono opacity-75">{count}</span>
    </button>
    {open && <div className="pl-2 mt-0.5 space-y-0.5">{children}</div>}
  </div>
);
