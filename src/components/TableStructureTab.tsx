import React, { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  Table2,
  TerminalSquare,
  Wrench,
} from 'lucide-react';
import { api } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import type { TableDetail } from '../types/pg';

interface TableStructureTabProps {
  connectionId: string;
  database: string;
  schema: string;
  table: string;
}

export const TableStructureTab: React.FC<TableStructureTabProps> = ({
  connectionId,
  database,
  schema,
  table,
}) => {
  const { openTab, pushToast } = useAppStore();
  const [detail, setDetail] = useState<TableDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<
    'columns' | 'constraints' | 'indexes' | 'triggers' | 'stats' | 'ddl'
  >('columns');
  const [maintBusy, setMaintBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getTableDetail(connectionId, database, schema, table);
      setDetail(res);
    } catch (e) {
      pushToast('error', (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [connectionId, database, schema, table, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const runTableMaintenance = async (action: string) => {
    setMaintBusy(true);
    try {
      const msg = await api.runMaintenance({
        connectionId,
        database,
        schema,
        table,
        action,
      });
      pushToast('success', msg);
      await load();
    } catch (e) {
      pushToast('error', (e as Error).message);
    } finally {
      setMaintBusy(false);
    }
  };

  if (loading && !detail) {
    return (
      <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
        Inspecting {schema}.{table}...
      </div>
    );
  }

  if (!detail) return null;

  return (
    <div className="h-full flex flex-col min-h-0 bg-white dark:bg-[#0b0e14]">
      {/* Header Strip */}
      <div className="shrink-0 flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0f131a]">
        <div className="flex items-center gap-3">
          <div>
            <div className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100">
              {detail.schema}.{detail.name}
            </div>
            <div className="text-[11px] text-slate-500">
              Owner: <span className="font-mono">{detail.owner}</span> · Total Size:{' '}
              <span className="font-mono text-sky-400">{detail.stats.totalSize}</span> · ~
              {detail.stats.rowEstimate.toLocaleString()} rows
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() =>
              openTab({
                type: 'table-data',
                title: table,
                connectionId,
                database,
                schema,
                table,
              })
            }
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
          >
            <Table2 className="w-3.5 h-3.5" />
            Browse Data
          </button>
          <button
            onClick={() =>
              openTab({
                type: 'query',
                title: `DDL ${table}`,
                connectionId,
                database,
                initialSql: detail.ddl,
              })
            }
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <TerminalSquare className="w-3.5 h-3.5 text-sky-400" />
            Open DDL in SQL
          </button>
          <button
            onClick={() => void load()}
            className="h-7 w-7 flex items-center justify-center rounded text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="shrink-0 flex items-center gap-1 px-4 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0d1117]">
        {(
          [
            { id: 'columns', label: `Columns (${detail.columns.length})` },
            { id: 'constraints', label: `Constraints (${detail.constraints.length})` },
            { id: 'indexes', label: `Indexes (${detail.indexes.length})` },
            { id: 'triggers', label: `Triggers (${detail.triggers.length})` },
            { id: 'stats', label: 'Storage & Maintenance' },
            { id: 'ddl', label: 'DDL SQL' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id)}
            className={`h-7 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              subTab === t.id
                ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-auto p-4">
        {subTab === 'columns' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 px-3">#</th>
                <th className="py-2 px-3">Column</th>
                <th className="py-2 px-3">Data Type</th>
                <th className="py-2 px-3">Nullable</th>
                <th className="py-2 px-3">Default</th>
                <th className="py-2 px-3">Keys / References</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono">
              {detail.columns.map((c) => (
                <tr key={c.name} className="hover:bg-sky-500/5">
                  <td className="py-2 px-3 text-slate-500">{c.ordinalPosition}</td>
                  <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">
                    {c.name}
                  </td>
                  <td className="py-2 px-3 text-sky-400">{c.dataType}</td>
                  <td className="py-2 px-3">
                    {c.isNullable ? (
                      <span className="text-slate-500">YES</span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/15 text-amber-400">
                        NOT NULL
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-slate-500 max-w-xs truncate">
                    {c.defaultValue ?? '—'}
                  </td>
                  <td className="py-2 px-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {c.isPrimaryKey && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-400">
                          <KeyRound className="w-2.5 h-2.5" />
                          PK
                        </span>
                      )}
                      {c.isForeignKey && c.fkTarget && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-violet-500/20 text-violet-300">
                          <Link2 className="w-2.5 h-2.5" />
                          {c.fkTarget}
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {subTab === 'constraints' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 px-3">Name</th>
                <th className="py-2 px-3">Type</th>
                <th className="py-2 px-3">Definition</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono">
              {detail.constraints.map((con) => (
                <tr key={con.name} className="hover:bg-sky-500/5">
                  <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">
                    {con.name}
                  </td>
                  <td className="py-2 px-3">
                    <span className="px-2 py-0.5 rounded text-[10px] bg-indigo-500/15 text-indigo-400">
                      {con.constraintType}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{con.definition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {subTab === 'indexes' && (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 px-3">Index Name</th>
                <th className="py-2 px-3">Method</th>
                <th className="py-2 px-3">Flags</th>
                <th className="py-2 px-3">Size</th>
                <th className="py-2 px-3">Scans</th>
                <th className="py-2 px-3">Definition</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono">
              {detail.indexes.map((idx) => (
                <tr key={idx.name} className="hover:bg-sky-500/5">
                  <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">
                    {idx.name}
                  </td>
                  <td className="py-2 px-3 text-sky-400">{idx.method}</td>
                  <td className="py-2 px-3 space-x-1">
                    {idx.isPrimary && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-400">
                        PRIMARY
                      </span>
                    )}
                    {idx.isUnique && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-400">
                        UNIQUE
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3">{idx.sizePretty}</td>
                  <td className="py-2 px-3">{idx.scans.toLocaleString()}</td>
                  <td className="py-2 px-3 text-slate-500 text-[11px]">{idx.definition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {subTab === 'triggers' && (
          detail.triggers.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No user-defined triggers on this table.
            </div>
          ) : (
            <div className="space-y-2.5">
              {detail.triggers.map((tr) => (
                <div
                  key={tr.name}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11161f]"
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-mono font-semibold text-xs text-slate-100">{tr.name}</span>
                    <span className="text-[11px] font-mono text-amber-400">
                      {tr.timing} {tr.events}
                    </span>
                  </div>
                  <pre className="text-[11px] font-mono text-slate-400 whitespace-pre-wrap">
                    {tr.definition}
                  </pre>
                </div>
              ))}
            </div>
          )
        )}

        {subTab === 'stats' && (
          <div className="space-y-5 max-w-4xl">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Total Size', val: detail.stats.totalSize },
                { label: 'Table Data', val: detail.stats.tableSize },
                { label: 'Indexes Size', val: detail.stats.indexSize },
                { label: 'TOAST Size', val: detail.stats.toastSize },
                { label: 'Live Tuples', val: detail.stats.liveTuples.toLocaleString() },
                { label: 'Dead Tuples', val: detail.stats.deadTuples.toLocaleString() },
                { label: 'Seq Scans', val: detail.stats.seqScans.toLocaleString() },
                { label: 'Index Scans', val: detail.stats.idxScans.toLocaleString() },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11161f]"
                >
                  <div className="text-[11px] text-slate-500">{stat.label}</div>
                  <div className="text-base font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {stat.val}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11161f] space-y-3">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Wrench className="w-3.5 h-3.5 text-amber-400" />
                Table Maintenance Actions
              </div>
              <div className="flex flex-wrap gap-2">
                {['VACUUM', 'VACUUM ANALYZE', 'ANALYZE', 'REINDEX', 'VACUUM FULL'].map((act) => (
                  <button
                    key={act}
                    disabled={maintBusy}
                    onClick={() => void runTableMaintenance(act)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border border-slate-300 dark:border-slate-700 hover:border-sky-500 text-slate-800 dark:text-slate-200 hover:bg-sky-500/10 disabled:opacity-50 cursor-pointer"
                  >
                    <Play className="w-3 h-3 text-emerald-400" />
                    {act}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {subTab === 'ddl' && (
          <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11161f] p-4">
            <button
              onClick={() => {
                void navigator.clipboard?.writeText(detail.ddl);
                pushToast('success', 'Copied table DDL to clipboard');
              }}
              className="absolute top-3 right-3 inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy DDL
            </button>
            <pre className="text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
              {detail.ddl}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
