import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Filter,
  Layers,
  Loader2,
  RefreshCw,
  TerminalSquare,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import type { TableDataResponse } from '../types/pg';
import { formatDuration } from '../utils/sqlFormat';
import { PendingGridEdits, VirtualDataGrid } from './VirtualDataGrid';

interface TableDataTabProps {
  connectionId: string;
  database: string;
  schema: string;
  table: string;
}

export const TableDataTab: React.FC<TableDataTabProps> = ({
  connectionId,
  database,
  schema,
  table,
}) => {
  const { openTab, pushToast } = useAppStore();
  const [data, setData] = useState<TableDataResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [limit, setLimit] = useState(200);
  const [offset, setOffset] = useState(0);
  const [whereInput, setWhereInput] = useState('');
  const [appliedWhere, setAppliedWhere] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [showImport, setShowImport] = useState(false);
  const [importFormat, setImportFormat] = useState<'csv' | 'json'>('csv');
  const [importContent, setImportContent] = useState('');
  const [importing, setImporting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await api.fetchTableData({
        connectionId,
        database,
        schema,
        table,
        limit,
        offset,
        whereClause: appliedWhere || null,
        orderBy: sortCol,
        orderDir: sortCol ? sortDir : null,
      });
      setData(resp);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [connectionId, database, schema, table, limit, offset, appliedWhere, sortCol, sortDir]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
    setOffset(0);
  };

  const handleCommitEdits = async (edits: PendingGridEdits) => {
    if (!data) return;
    const cols = data.result.columns;
    const rows = data.result.rows;
    const pkIndices = data.primaryKeys.map((pk) => ({
      name: pk,
      idx: cols.findIndex((c) => c.name === pk),
    }));

    const buildPkMap = (rowIdx: number) => {
      const m: Record<string, string | null> = {};
      for (const pk of pkIndices) {
        m[pk.name] = rows[rowIdx]?.[pk.idx] ?? null;
      }
      return m;
    };

    const updatesPayload = Object.entries(edits.updates).map(([rIdxStr, changes]) => ({
      pkValues: buildPkMap(Number(rIdxStr)),
      changes,
    }));

    const deletesPayload = Array.from(edits.deletes).map((rIdx) => ({
      pkValues: buildPkMap(rIdx),
    }));

    const insertsPayload = edits.inserts.map((row) => {
      const cleaned: Record<string, string | null> = {};
      for (const [k, v] of Object.entries(row)) {
        if (v !== null && v !== '') cleaned[k] = v;
      }
      return cleaned;
    });

    try {
      const res = await api.applyTableEdits({
        connectionId,
        database,
        schema,
        table,
        updates: updatesPayload,
        inserts: insertsPayload,
        deletes: deletesPayload,
      });
      pushToast(
        'success',
        `Committed: ${res.updated} updated, ${res.inserted} inserted, ${res.deleted} deleted (${formatDuration(res.executionTimeMs)})`
      );
      await loadData();
    } catch (e) {
      pushToast('error', `Commit failed (rolled back): ${(e as Error).message}`);
      throw e;
    }
  };

  const handleImport = async () => {
    if (!importContent.trim()) return;
    setImporting(true);
    try {
      const count = await api.importTableData({
        connectionId,
        database,
        schema,
        table,
        format: importFormat,
        content: importContent,
        hasHeader: true,
      });
      pushToast('success', `Imported ${count} rows into ${schema}.${table}`);
      setShowImport(false);
      setImportContent('');
      await loadData();
    } catch (e) {
      pushToast('error', `Import failed: ${(e as Error).message}`);
    } finally {
      setImporting(false);
    }
  };

  const page = Math.floor(offset / limit) + 1;
  const totalPages = Math.max(1, Math.ceil((data?.totalEstimate ?? 0) / limit));

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* Table Data Toolbar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0f131a]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setOffset(0);
            setAppliedWhere(whereInput.trim());
          }}
          className="flex items-center gap-1.5 flex-1 min-w-[260px] max-w-xl"
        >
          <div className="relative flex-1">
            <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={whereInput}
              onChange={(e) => setWhereInput(e.target.value)}
              placeholder={`WHERE filter (e.g. id > 10 AND country = 'US')`}
              className="w-full h-7 pl-8 pr-2.5 rounded-md text-xs font-mono bg-white dark:bg-[#161b22] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </div>
          <button
            type="submit"
            className="h-7 px-2.5 rounded-md text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
          >
            Apply
          </button>
          {appliedWhere && (
            <button
              type="button"
              onClick={() => {
                setWhereInput('');
                setAppliedWhere('');
                setOffset(0);
              }}
              className="h-7 px-2 rounded-md text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              Clear
            </button>
          )}
        </form>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowImport(true)}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-400" />
            Import
          </button>
          <button
            onClick={() =>
              openTab({
                type: 'table-structure',
                title: `${table} [DDL]`,
                connectionId,
                database,
                schema,
                table,
              })
            }
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-indigo-400" />
            Structure
          </button>
          <button
            onClick={() =>
              openTab({
                type: 'query',
                title: `Query ${table}`,
                connectionId,
                database,
                initialSql: `SELECT *\nFROM "${schema}"."${table}"\n${appliedWhere ? `WHERE ${appliedWhere}\n` : ''}LIMIT 100;`,
              })
            }
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <TerminalSquare className="w-3.5 h-3.5 text-sky-400" />
            SQL
          </button>
          <button
            onClick={() => void loadData()}
            className="h-7 w-7 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Grid Area */}
      <div className="flex-1 min-h-0 overflow-hidden relative">
        {error ? (
          <div className="p-4 text-xs font-mono text-rose-400">{error}</div>
        ) : loading && !data ? (
          <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
            Loading {schema}.{table}...
          </div>
        ) : (
          <VirtualDataGrid
            columns={data?.result.columns ?? []}
            rows={data?.result.rows ?? []}
            tableName={`${schema}.${table}`}
            primaryKeys={data?.primaryKeys ?? []}
            editable={true}
            sortCol={sortCol}
            sortDir={sortDir}
            onSort={handleSort}
            onCommitEdits={handleCommitEdits}
            onCopySuccess={(msg) => pushToast('success', msg)}
          />
        )}
      </div>

      {/* Pagination Footer */}
      <div className="h-8 shrink-0 flex items-center justify-between px-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0f131a] text-[11px] font-mono text-slate-500">
        <div className="flex items-center gap-3">
          <span>
            {schema}.{table} · ~{(data?.totalEstimate ?? 0).toLocaleString()} total rows
          </span>
          {data && (
            <span className="text-emerald-400">
              {formatDuration(data.result.executionTimeMs)}
            </span>
          )}
          {data && data.primaryKeys.length === 0 && (
            <span className="text-amber-400">No primary key (read-only grid)</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={limit}
            onChange={(e) => {
              setLimit(Number(e.target.value));
              setOffset(0);
            }}
            className="h-6 px-1.5 rounded bg-white dark:bg-[#161b22] border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300"
          >
            {[50, 100, 200, 500, 1000].map((n) => (
              <option key={n} value={n}>
                {n} / page
              </option>
            ))}
          </select>
          <button
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - limit))}
            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span>
            Page {page} / {totalPages}
          </span>
          <button
            disabled={!data || data.result.rowCount < limit}
            onClick={() => setOffset(offset + limit)}
            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* CSV / JSON Import Modal */}
      {showImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-white dark:bg-[#11161f] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Import CSV / JSON into {schema}.{table}
              </div>
              <button
                onClick={() => setShowImport(false)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="flex gap-2">
                {(['csv', 'json'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    onClick={() => setImportFormat(fmt)}
                    className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                      importFormat === fmt
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {fmt.toUpperCase()}
                  </button>
                ))}
              </div>
              <textarea
                rows={8}
                value={importContent}
                onChange={(e) => setImportContent(e.target.value)}
                placeholder={
                  importFormat === 'csv'
                    ? 'email,full_name,country\nalice@example.com,Alice,US'
                    : '[{"email": "alice@example.com", "full_name": "Alice", "country": "US"}]'
                }
                className="w-full p-2.5 rounded-lg text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
            <div className="flex justify-end gap-2 px-4 py-3 border-t border-slate-200 dark:border-slate-800">
              <button
                onClick={() => setShowImport(false)}
                className="h-8 px-3 rounded text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleImport()}
                disabled={importing}
                className="h-8 px-4 rounded text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
              >
                {importing ? 'Importing...' : 'Run Import'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
