import React from 'react';
import {
  Activity,
  Database,
  GitBranch,
  Moon,
  Plus,
  Search,
  ShieldAlert,
  Sun,
  TerminalSquare,
  Wrench,
  Lock,
  Table2,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { EnvironmentTag } from '../types/pg';

const ENV_STYLES: Record<EnvironmentTag, { badge: string; dot: string; border: string; label: string }> = {
  local: {
    badge: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
    dot: 'bg-sky-400',
    border: 'border-b-sky-500/30',
    label: 'LOCAL',
  },
  development: {
    badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    dot: 'bg-emerald-400',
    border: 'border-b-emerald-500/30',
    label: 'DEV',
  },
  staging: {
    badge: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    dot: 'bg-amber-400',
    border: 'border-b-amber-500/40',
    label: 'STAGING',
  },
  production: {
    badge: 'bg-rose-500/20 text-rose-400 border-rose-500/40',
    dot: 'bg-rose-500 animate-pulse',
    border: 'border-b-rose-500/60',
    label: 'PROD',
  },
};

export const TitleBar: React.FC = () => {
  const {
    theme,
    toggleTheme,
    connections,
    activeConnectionId,
    activeDatabase,
    databases,
    connectionMeta,
    switchDatabase,
    openTab,
    openConnectionModal,
    setShowCommandPalette,
    openCreateTableModal,
  } = useAppStore();

  const activeConn = connections.find((c) => c.id === activeConnectionId);
  const meta = activeConnectionId ? connectionMeta[activeConnectionId] : null;
  const envStyle = activeConn ? ENV_STYLES[activeConn.environment] : null;

  const handleNewQuery = () => {
    if (!activeConnectionId || !activeDatabase) {
      openConnectionModal(null);
      return;
    }
    const queryCount = useAppStore.getState().tabs.filter((t) => t.type === 'query').length + 1;
    openTab({
      type: 'query',
      title: `Query ${queryCount}`,
      connectionId: activeConnectionId,
      database: activeDatabase,
      initialSql: '',
    });
  };

  return (
    <header
      className={`h-11 shrink-0 flex items-center justify-between px-3 border-b select-none transition-colors
        bg-white dark:bg-[#0f131a] border-slate-200 dark:border-slate-800/90
        ${envStyle ? envStyle.border : ''}`}
    >
      {/* Left: Brand + Active Connection & Database Switcher */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2 pr-2 border-r border-slate-200 dark:border-slate-800">
          <div className="w-6 h-6 rounded-md bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center shadow-sm shadow-sky-500/20">
            <Database className="w-3.5 h-3.5 text-white" />
          </div>
          <span className="font-semibold tracking-tight text-[13px] text-slate-900 dark:text-slate-100">
            GJSQL
          </span>
          <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500">
            v1.2.1
          </span>
        </div>

        {activeConn && activeDatabase ? (
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium border ${envStyle?.badge}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${envStyle?.dot}`} />
              {envStyle?.label}
            </span>

            <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate max-w-[160px]">
              {activeConn.name}
            </span>

            {activeConn.readOnly && (
              <span
                title="Read-Only safety mode is enabled"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/15 text-amber-500 border border-amber-500/30"
              >
                <Lock className="w-2.5 h-2.5" />
                READ-ONLY
              </span>
            )}

            {activeConn.environment === 'production' && (
              <span className="inline-flex items-center gap-1 text-[10px] text-rose-400 font-medium">
                <ShieldAlert className="w-3 h-3" />
              </span>
            )}

            <span className="text-slate-400 dark:text-slate-600">/</span>

            <select
              aria-label="Active Database"
              value={activeDatabase}
              onChange={(e) => switchDatabase(e.target.value)}
              className="h-7 px-2 rounded-md text-xs font-mono bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
            >
              {databases.map((db) => (
                <option key={db.name} value={db.name}>
                  {db.name} ({db.sizePretty})
                </option>
              ))}
            </select>

            {meta && (
              <span className="hidden xl:inline text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                {meta.serverVersion.match(/(PostgreSQL|MySQL|SQLite)\s+([\d.]+)/)?.[0] ?? ''}
              </span>
            )}
          </div>
        ) : (
          <button
            onClick={() => openConnectionModal(null)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 border border-sky-500/30 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Connect Database
          </button>
        )}
      </div>

      {/* Center: Quick Command Palette Trigger */}
      <button
        onClick={() => setShowCommandPalette(true)}
        className="hidden md:flex items-center gap-2 h-7 w-64 lg:w-80 px-2.5 rounded-md border text-xs transition-colors cursor-pointer
          bg-slate-100/80 dark:bg-[#161b22] border-slate-200 dark:border-slate-700/80
          text-slate-500 dark:text-slate-400 hover:border-sky-500/50 hover:text-slate-700 dark:hover:text-slate-200"
      >
        <Search className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate flex-1 text-left">Jump to table, query, or action...</span>
        <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
          Ctrl K
        </kbd>
      </button>

      {/* Right: Quick Workspace Actions */}
      <div className="flex items-center gap-1">
        {activeConnectionId && activeDatabase && (
          <>
            <button
              onClick={handleNewQuery}
              title="New SQL Query Tab"
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors cursor-pointer"
            >
              <TerminalSquare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">SQL</span>
            </button>

            <button
              onClick={() => openCreateTableModal('public')}
              title="Visual Table Builder"
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Table2 className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">New Table</span>
            </button>

            {(activeConn?.engine ?? 'postgres') === 'postgres' && (
              <button
                onClick={() =>
                  openTab({
                    type: 'dashboard',
                    title: `Dashboard (${activeDatabase})`,
                    connectionId: activeConnectionId,
                    database: activeDatabase,
                  })
                }
                title="Live Server Dashboard & Activity Monitor"
                className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden lg:inline">Monitor</span>
              </button>
            )}

            <button
              onClick={() =>
                openTab({
                  type: 'erd',
                  title: `ERD (${activeDatabase})`,
                  connectionId: activeConnectionId,
                  database: activeDatabase,
                })
              }
              title="Interactive Entity-Relationship Diagram"
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <GitBranch className="w-3.5 h-3.5 text-violet-400" />
              <span className="hidden lg:inline">ERD</span>
            </button>

            {(activeConn?.engine ?? 'postgres') === 'postgres' && (
              <button
                onClick={() =>
                  openTab({
                    type: 'admin',
                    title: `Admin (${activeDatabase})`,
                    connectionId: activeConnectionId,
                    database: activeDatabase,
                  })
                }
                title="Roles, Extensions, Maintenance & pg_dump Backup"
                className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden lg:inline">Admin</span>
              </button>
            )}
          </>
        )}

        <button
          onClick={toggleTheme}
          title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
          className="h-7 w-7 flex items-center justify-center rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer ml-1"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </header>
  );
};
