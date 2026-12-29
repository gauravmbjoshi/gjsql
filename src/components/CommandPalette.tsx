import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Database,
  Eye,
  GitBranch,
  Layers,
  Plus,
  Search,
  Server,
  Table2,
  TerminalSquare,
  Wrench,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

interface PaletteItem {
  id: string;
  label: string;
  sublabel?: string;
  category: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    showCommandPalette,
    setShowCommandPalette,
    connections,
    activeConnectionId,
    activeDatabase,
    schemas,
    openTab,
    connectToServer,
    openConnectionModal,
    openCreateTableModal,
    toggleTheme,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette(!useAppStore.getState().showCommandPalette);
      } else if (e.key === 'Escape' && useAppStore.getState().showCommandPalette) {
        setShowCommandPalette(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setShowCommandPalette]);

  useEffect(() => {
    if (showCommandPalette) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [showCommandPalette]);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];

    if (activeConnectionId && activeDatabase) {
      list.push({
        id: 'act-new-query',
        label: 'New SQL Query Tab',
        sublabel: activeDatabase,
        category: 'Actions',
        icon: <TerminalSquare className="w-3.5 h-3.5 text-sky-400" />,
        run: () =>
          openTab({
            type: 'query',
            title: `Query ${useAppStore.getState().tabs.filter((t) => t.type === 'query').length + 1}`,
            connectionId: activeConnectionId,
            database: activeDatabase,
            initialSql: '',
          }),
      });
      list.push({
        id: 'act-dashboard',
        label: 'Open Live Server Monitor & Activity',
        sublabel: 'Sessions, locks, cache hit ratio, table bloat',
        category: 'Actions',
        icon: <Activity className="w-3.5 h-3.5 text-emerald-400" />,
        run: () =>
          openTab({
            type: 'dashboard',
            title: `Dashboard (${activeDatabase})`,
            connectionId: activeConnectionId,
            database: activeDatabase,
          }),
      });
      list.push({
        id: 'act-erd',
        label: 'Open Interactive ER Diagram',
        sublabel: 'Visualize tables & foreign keys',
        category: 'Actions',
        icon: <GitBranch className="w-3.5 h-3.5 text-violet-400" />,
        run: () =>
          openTab({
            type: 'erd',
            title: `ERD (${activeDatabase})`,
            connectionId: activeConnectionId,
            database: activeDatabase,
          }),
      });
      list.push({
        id: 'act-admin',
        label: 'Open Admin Tools (Roles, Extensions, Backup, Vacuum)',
        category: 'Actions',
        icon: <Wrench className="w-3.5 h-3.5 text-amber-400" />,
        run: () =>
          openTab({
            type: 'admin',
            title: `Admin (${activeDatabase})`,
            connectionId: activeConnectionId,
            database: activeDatabase,
          }),
      });
      list.push({
        id: 'act-create-table',
        label: 'Create New Table (Visual Builder)',
        category: 'Actions',
        icon: <Plus className="w-3.5 h-3.5 text-sky-400" />,
        run: () => openCreateTableModal('public'),
      });

      for (const s of schemas) {
        for (const t of s.tables) {
          list.push({
            id: `tbl-data-${s.name}.${t.name}`,
            label: `${s.name}.${t.name}`,
            sublabel: `Browse Data · ~${t.rowEstimate.toLocaleString()} rows · ${t.totalSize}`,
            category: 'Tables',
            icon: <Table2 className="w-3.5 h-3.5 text-sky-400" />,
            run: () =>
              openTab({
                type: 'table-data',
                title: t.name,
                connectionId: activeConnectionId,
                database: activeDatabase,
                schema: s.name,
                table: t.name,
              }),
          });
          list.push({
            id: `tbl-struct-${s.name}.${t.name}`,
            label: `${s.name}.${t.name} (Structure & DDL)`,
            sublabel: 'Columns, Indexes, Constraints, Triggers',
            category: 'Table Structure',
            icon: <Layers className="w-3.5 h-3.5 text-indigo-400" />,
            run: () =>
              openTab({
                type: 'table-structure',
                title: `${t.name} [DDL]`,
                connectionId: activeConnectionId,
                database: activeDatabase,
                schema: s.name,
                table: t.name,
              }),
          });
        }
        for (const v of [...s.views, ...s.materializedViews]) {
          list.push({
            id: `view-${s.name}.${v.name}`,
            label: `${s.name}.${v.name}`,
            sublabel: v.isMaterialized ? 'Materialized View' : 'View',
            category: 'Views',
            icon: <Eye className="w-3.5 h-3.5 text-teal-400" />,
            run: () =>
              openTab({
                type: 'query',
                title: v.name,
                connectionId: activeConnectionId,
                database: activeDatabase,
                initialSql: `SELECT * FROM "${s.name}"."${v.name}" LIMIT 100;`,
              }),
          });
        }
      }
    }

    for (const c of connections) {
      list.push({
        id: `conn-${c.id}`,
        label: `Connect: ${c.name}`,
        sublabel: `${c.username}@${c.host}:${c.port}/${c.database}`,
        category: 'Servers',
        icon: <Server className="w-3.5 h-3.5 text-emerald-400" />,
        run: () => void connectToServer(c.id),
      });
    }

    list.push({
      id: 'act-new-conn',
      label: 'Add New PostgreSQL Connection',
      category: 'Actions',
      icon: <Database className="w-3.5 h-3.5 text-sky-400" />,
      run: () => openConnectionModal(null),
    });
    list.push({
      id: 'act-theme',
      label: 'Toggle Dark / Light Theme',
      category: 'Preferences',
      icon: <Search className="w-3.5 h-3.5 text-slate-400" />,
      run: () => toggleTheme(),
    });

    return list;
  }, [
    activeConnectionId,
    activeDatabase,
    schemas,
    connections,
    openTab,
    connectToServer,
    openConnectionModal,
    openCreateTableModal,
    toggleTheme,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 16);
    return items
      .filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q) ||
          (it.sublabel?.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 20);
  }, [items, query]);

  if (!showCommandPalette) return null;

  const execute = (item?: PaletteItem) => {
    if (!item) return;
    setShowCommandPalette(false);
    item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] bg-black/55 backdrop-blur-xs p-4"
      onClick={() => setShowCommandPalette(false)}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11161f] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-sky-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(filtered[selectedIdx]);
              }
            }}
            placeholder="Type a table name, view, server, or command..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">No matches found</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                onClick={() => execute(item)}
                onMouseEnter={() => setSelectedIdx(idx)}
                className={`w-full flex items-center gap-3 px-4 py-2 text-left text-xs transition-colors cursor-pointer ${
                  idx === selectedIdx
                    ? 'bg-sky-500/15 text-slate-900 dark:text-white'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                <span className="shrink-0">{item.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{item.label}</div>
                  {item.sublabel && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.sublabel}
                    </div>
                  )}
                </div>
                <span className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 shrink-0">
                  {item.category}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
