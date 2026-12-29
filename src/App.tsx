import React, { useEffect, useState } from 'react';
import {
  Activity,
  Database,
  GitBranch,
  Layers,
  Plus,
  Table2,
  TerminalSquare,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { AdminToolsTab } from './components/AdminToolsTab';
import { CommandPalette } from './components/CommandPalette';
import { ConnectionModal } from './components/ConnectionModal';
import { CreateTableModal } from './components/CreateTableModal';
import { DashboardTab } from './components/DashboardTab';
import { ErdCanvas } from './components/ErdCanvas';
import { PasswordPromptModal } from './components/PasswordPromptModal';
import { QueryEditorTab } from './components/QueryEditorTab';
import { SidebarExplorer } from './components/SidebarExplorer';
import { TableDataTab } from './components/TableDataTab';
import { TableStructureTab } from './components/TableStructureTab';
import { TitleBar } from './components/TitleBar';
import { useAppStore, type WorkspaceTab } from './store/useAppStore';

export default function App() {
  const {
    loadConnections,
    connections,
    activeConnectionId,
    activeDatabase,
    tabs,
    activeTabId,
    setActiveTab,
    closeTab,
    openTab,
    openConnectionModal,
    connectToServer,
    toasts,
    dismissToast,
  } = useAppStore();

  const [sidebarWidth, setSidebarWidth] = useState(268);

  useEffect(() => {
    void loadConnections();
  }, [loadConnections]);

  const startResizeSidebar = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (me: MouseEvent) => {
      setSidebarWidth(Math.max(200, Math.min(460, startW + (me.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const tabIcon = (type: WorkspaceTab['type']) => {
    switch (type) {
      case 'query':
        return <TerminalSquare className="w-3.5 h-3.5 text-sky-400" />;
      case 'table-data':
        return <Table2 className="w-3.5 h-3.5 text-emerald-400" />;
      case 'table-structure':
        return <Layers className="w-3.5 h-3.5 text-indigo-400" />;
      case 'dashboard':
        return <Activity className="w-3.5 h-3.5 text-emerald-400" />;
      case 'erd':
        return <GitBranch className="w-3.5 h-3.5 text-violet-400" />;
      case 'admin':
        return <Wrench className="w-3.5 h-3.5 text-amber-400" />;
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-white dark:bg-[#0b0e14] text-slate-900 dark:text-slate-100">
      <TitleBar />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar */}
        <div style={{ width: sidebarWidth }} className="shrink-0 h-full overflow-hidden">
          <SidebarExplorer />
        </div>

        {/* Sidebar Resize Handle */}
        <div
          onMouseDown={startResizeSidebar}
          className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-sky-500/50 transition-colors"
        />

        {/* Right Main Workspace */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Tab Strip */}
          {tabs.length > 0 && (
            <div className="h-9 shrink-0 flex items-center gap-0.5 px-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-[#0d1117] overflow-x-auto select-none">
              {tabs.map((tab) => {
                const active = tab.id === activeTabId;
                return (
                  <div
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`group h-7.5 px-2.5 rounded-t-md flex items-center gap-2 text-xs cursor-pointer shrink-0 max-w-[200px] border-t border-x transition-colors ${
                      active
                        ? 'bg-white dark:bg-[#0b0e14] border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span className="shrink-0">{tabIcon(tab.type)}</span>
                    <span className="truncate">{tab.title}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-100 opacity-70 group-hover:opacity-100"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}

              {activeConnectionId && activeDatabase && (
                <button
                  onClick={() =>
                    openTab({
                      type: 'query',
                      title: `Query ${tabs.filter((t) => t.type === 'query').length + 1}`,
                      connectionId: activeConnectionId,
                      database: activeDatabase,
                      initialSql: '',
                    })
                  }
                  title="New SQL Query Tab"
                  className="h-7 w-7 flex items-center justify-center rounded text-slate-500 hover:text-sky-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer shrink-0 ml-0.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Active Tab Content (keep mounted tabs alive via CSS display so SQL buffers & results persist!) */}
          <div className="flex-1 min-h-0 relative overflow-hidden">
            {tabs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-8 text-center">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-sky-500/20 to-indigo-600/20 border border-sky-500/30 flex items-center justify-center mb-4">
                  <Database className="w-7 h-7 text-sky-400" />
                </div>
                <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  GJSQL Studio <span className="text-xs font-mono text-sky-400 ml-1">v1.2.1</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mt-1.5 leading-relaxed">
                  Native Rust-powered relational SQL studio for PostgreSQL, MySQL / MariaDB, and
                  SQLite. Auto-detects local database services with Start/Stop controls, 60fps
                  virtualized data grids, visual EXPLAIN, and interactive ERDs.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    onClick={() => openConnectionModal(null)}
                    className="inline-flex items-center gap-2 h-9 px-4 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white shadow-sm cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    New Connection
                  </button>

                  {connections.length > 0 && !activeConnectionId && (
                    <button
                      onClick={() => void connectToServer(connections[0].id)}
                      className="inline-flex items-center gap-2 h-9 px-4 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 hover:border-sky-500 text-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      <Zap className="w-4 h-4 text-emerald-400" />
                      Quick Connect: {connections[0].name}
                    </button>
                  )}
                </div>

                <div className="mt-8 grid grid-cols-3 gap-3 max-w-xl text-left">
                  {[
                    {
                      title: 'Native Rust Wire Engine',
                      desc: 'Direct async PostgreSQL protocol with instant query cancellation and zero Python server.',
                    },
                    {
                      title: '60fps Virtual Grid + CRUD',
                      desc: 'Inline cell editing, JSONB inspector, SQL/CSV/JSON export, and transaction rollback safety.',
                    },
                    {
                      title: 'Full pgAdmin Toolset',
                      desc: 'Visual EXPLAIN trees, interactive ERD, live pg_stat_activity, locks, roles, extensions & pg_dump.',
                    },
                  ].map((card) => (
                    <div
                      key={card.title}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11161f]"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {card.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                        {card.desc}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              tabs.map((tab) => {
                const isActive = tab.id === activeTabId;
                return (
                  <div
                    key={tab.id}
                    className={isActive ? 'h-full w-full' : 'hidden'}
                  >
                    {tab.type === 'query' && (
                      <QueryEditorTab
                        connectionId={tab.connectionId}
                        database={tab.database}
                        initialSql={tab.initialSql}
                      />
                    )}
                    {tab.type === 'table-data' && tab.schema && tab.table && (
                      <TableDataTab
                        connectionId={tab.connectionId}
                        database={tab.database}
                        schema={tab.schema}
                        table={tab.table}
                      />
                    )}
                    {tab.type === 'table-structure' && tab.schema && tab.table && (
                      <TableStructureTab
                        connectionId={tab.connectionId}
                        database={tab.database}
                        schema={tab.schema}
                        table={tab.table}
                      />
                    )}
                    {tab.type === 'dashboard' && (
                      <DashboardTab
                        connectionId={tab.connectionId}
                        database={tab.database}
                      />
                    )}
                    {tab.type === 'erd' && (
                      <ErdCanvas
                        connectionId={tab.connectionId}
                        database={tab.database}
                      />
                    )}
                    {tab.type === 'admin' && (
                      <AdminToolsTab
                        connectionId={tab.connectionId}
                        database={tab.database}
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>
        </main>
      </div>

      {/* Modals */}
      <ConnectionModal />
      <PasswordPromptModal />
      <CommandPalette />
      <CreateTableModal />

      {/* Toast Notifications */}
      <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className={`px-3.5 py-2.5 rounded-lg border shadow-xl text-xs cursor-pointer backdrop-blur-md ${
              t.type === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200'
                : t.type === 'error'
                ? 'bg-rose-950/90 border-rose-500/40 text-rose-200'
                : 'bg-slate-900/90 border-sky-500/40 text-slate-200'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
