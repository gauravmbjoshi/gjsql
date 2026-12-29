import React, { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  FileCode2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { QueryColumn } from '../types/pg';
import {
  exportAsCsv,
  exportAsJson,
  exportAsMarkdown,
  exportAsSqlInserts,
  triggerFileDownload,
} from '../utils/sqlFormat';

export interface PendingGridEdits {
  updates: Record<number, Record<string, string | null>>;
  inserts: Record<string, string | null>[];
  deletes: Set<number>;
}

interface VirtualDataGridProps {
  columns: QueryColumn[];
  rows: (string | null)[][];
  tableName?: string;
  primaryKeys?: string[];
  editable?: boolean;
  sortCol?: string | null;
  sortDir?: 'asc' | 'desc' | null;
  onSort?: (col: string) => void;
  onCommitEdits?: (edits: PendingGridEdits) => Promise<void>;
  onCopySuccess?: (msg: string) => void;
}

const ROW_HEIGHT = 31;

export const VirtualDataGrid: React.FC<VirtualDataGridProps> = ({
  columns,
  rows,
  tableName = 'query_result',
  primaryKeys = [],
  editable = false,
  sortCol,
  sortDir,
  onSort,
  onCommitEdits,
  onCopySuccess,
}) => {
  const parentRef = useRef<HTMLDivElement>(null);
  const [quickFilter, setQuickFilter] = useState('');
  const [editingCell, setEditingCell] = useState<{
    rowIdx: number;
    colIdx: number;
    isInsert?: boolean;
    insertIdx?: number;
  } | null>(null);
  const [draftVal, setDraftVal] = useState<string>('');
  const [selectedCell, setSelectedCell] = useState<{
    rowIdx: number;
    colIdx: number;
    value: string | null;
    col: QueryColumn;
  } | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);

  const [updates, setUpdates] = useState<Record<number, Record<string, string | null>>>({});
  const [inserts, setInserts] = useState<Record<string, string | null>[]>([]);
  const [deletes, setDeletes] = useState<Set<number>>(new Set());
  const [committing, setCommitting] = useState(false);

  const canEdit = editable && primaryKeys.length > 0;
  const dirtyCount =
    Object.keys(updates).length + inserts.length + deletes.size;

  // Reset pending edits when source rows change completely
  React.useEffect(() => {
    setUpdates({});
    setInserts([]);
    setDeletes(new Set());
    setEditingCell(null);
  }, [rows]);

  const filteredRowIndices = useMemo(() => {
    const q = quickFilter.trim().toLowerCase();
    if (!q) return rows.map((_, i) => i);
    const out: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.some((v) => v !== null && v.toLowerCase().includes(q))) {
        out.push(i);
      }
    }
    return out;
  }, [rows, quickFilter]);

  const totalDisplayRows = inserts.length + filteredRowIndices.length;

  const rowVirtualizer = useVirtualizer({
    count: totalDisplayRows,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 18,
  });

  const colWidths = useMemo(() => {
    return columns.map((col, ci) => {
      let maxLen = Math.max(col.name.length, col.typeName.length) + 4;
      const sampleCount = Math.min(rows.length, 40);
      for (let r = 0; r < sampleCount; r++) {
        const v = rows[r]?.[ci];
        if (v) maxLen = Math.max(maxLen, Math.min(v.length, 42));
      }
      return Math.max(110, Math.min(340, maxLen * 7.8 + 24));
    });
  }, [columns, rows]);

  const totalWidth = useMemo(
    () => 52 + colWidths.reduce((a, b) => a + b, 0),
    [colWidths]
  );

  const startEdit = (rowIdx: number, colIdx: number, currentVal: string | null, isInsert = false, insertIdx?: number) => {
    if (!canEdit) return;
    setEditingCell({ rowIdx, colIdx, isInsert, insertIdx });
    setDraftVal(currentVal ?? '');
  };

  const commitCellDraft = (setNull = false) => {
    if (!editingCell) return;
    const col = columns[editingCell.colIdx];
    const nextVal = setNull ? null : draftVal;

    if (editingCell.isInsert && editingCell.insertIdx !== undefined) {
      setInserts((prev) =>
        prev.map((row, idx) =>
          idx === editingCell.insertIdx ? { ...row, [col.name]: nextVal } : row
        )
      );
    } else {
      const origVal = rows[editingCell.rowIdx]?.[editingCell.colIdx] ?? null;
      setUpdates((prev) => {
        const next = { ...prev };
        const rowMap = { ...(next[editingCell.rowIdx] ?? {}) };
        if (nextVal === origVal) {
          delete rowMap[col.name];
        } else {
          rowMap[col.name] = nextVal;
        }
        if (Object.keys(rowMap).length === 0) {
          delete next[editingCell.rowIdx];
        } else {
          next[editingCell.rowIdx] = rowMap;
        }
        return next;
      });
    }
    setEditingCell(null);
  };

  const handleAddRow = () => {
    if (!canEdit) return;
    const blank: Record<string, string | null> = {};
    columns.forEach((c) => {
      if (!primaryKeys.includes(c.name)) {
        blank[c.name] = null;
      }
    });
    setInserts((prev) => [blank, ...prev]);
  };

  const toggleDeleteRow = (origIdx: number) => {
    if (!canEdit) return;
    setDeletes((prev) => {
      const next = new Set(prev);
      if (next.has(origIdx)) next.delete(origIdx);
      else next.add(origIdx);
      return next;
    });
  };

  const handleCommitAll = async () => {
    if (!onCommitEdits || dirtyCount === 0) return;
    setCommitting(true);
    try {
      await onCommitEdits({ updates, inserts, deletes });
      setUpdates({});
      setInserts([]);
      setDeletes(new Set());
    } finally {
      setCommitting(false);
    }
  };

  const handleExport = (fmt: 'csv' | 'json' | 'sql' | 'md', copyOnly: boolean) => {
    setShowExportMenu(false);
    const activeRows = filteredRowIndices.map((i) => rows[i]);
    let content = '';
    let ext = fmt;
    let mime = 'text/plain';
    if (fmt === 'csv') {
      content = exportAsCsv(columns, activeRows);
      mime = 'text/csv';
    } else if (fmt === 'json') {
      content = exportAsJson(columns, activeRows);
      mime = 'application/json';
    } else if (fmt === 'sql') {
      content = exportAsSqlInserts(tableName, columns, activeRows);
    } else {
      content = exportAsMarkdown(columns, activeRows);
      ext = 'md';
    }
    if (copyOnly) {
      void navigator.clipboard?.writeText(content);
      onCopySuccess?.(`Copied ${activeRows.length} rows as ${fmt.toUpperCase()}`);
    } else {
      triggerFileDownload(`${tableName.replace(/[^a-zA-Z0-9_.-]/g, '_')}.${ext}`, content, mime);
      onCopySuccess?.(`Exported ${activeRows.length} rows to .${ext}`);
    }
  };

  const prettyInspectorVal = useMemo(() => {
    if (!selectedCell || selectedCell.value === null) return null;
    const t = selectedCell.col.typeName.toLowerCase();
    if (t.includes('json') || selectedCell.value.startsWith('{') || selectedCell.value.startsWith('[')) {
      try {
        return JSON.stringify(JSON.parse(selectedCell.value), null, 2);
      } catch {
        return selectedCell.value;
      }
    }
    return selectedCell.value;
  }, [selectedCell]);

  if (columns.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-slate-500">
        No tabular result to display.
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col min-h-0 bg-white dark:bg-[#0b0e14]">
      {/* Grid Action Toolbar */}
      <div className="h-9 shrink-0 flex items-center justify-between gap-2 px-2.5 border-b border-slate-200 dark:border-slate-800/90 bg-slate-50 dark:bg-[#0f131a]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="relative w-52">
            <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={quickFilter}
              onChange={(e) => setQuickFilter(e.target.value)}
              placeholder="Quick filter loaded rows..."
              className="w-full h-6.5 pl-6.5 pr-2 rounded text-[11px] bg-white dark:bg-[#161b22] border border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            {filteredRowIndices.length.toLocaleString()}
            {quickFilter ? ` / ${rows.length.toLocaleString()}` : ''} rows
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {canEdit && (
            <>
              <button
                onClick={handleAddRow}
                className="inline-flex items-center gap-1 h-6.5 px-2 rounded text-[11px] font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="w-3 h-3 text-emerald-400" />
                Insert Row
              </button>
              {dirtyCount > 0 && (
                <>
                  <button
                    onClick={() => {
                      setUpdates({});
                      setInserts([]);
                      setDeletes(new Set());
                    }}
                    className="inline-flex items-center gap-1 h-6.5 px-2 rounded text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Discard
                  </button>
                  <button
                    onClick={() => void handleCommitAll()}
                    disabled={committing}
                    className="inline-flex items-center gap-1 h-6.5 px-2.5 rounded text-[11px] font-medium bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3 h-3" />
                    Commit ({dirtyCount})
                  </button>
                </>
              )}
            </>
          )}

          {/* Export Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowExportMenu((v) => !v)}
              className="inline-flex items-center gap-1 h-6.5 px-2 rounded text-[11px] font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              Export
            </button>
            {showExportMenu && (
              <div
                className="absolute right-0 mt-1 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] shadow-xl py-1 z-30 text-xs"
                onMouseLeave={() => setShowExportMenu(false)}
              >
                <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-500">
                  Download File
                </div>
                {(['csv', 'json', 'sql', 'md'] as const).map((fmt) => (
                  <button
                    key={`dl-${fmt}`}
                    onClick={() => handleExport(fmt, false)}
                    className="w-full px-3 py-1.5 text-left hover:bg-sky-500/15 text-slate-700 dark:text-slate-200 flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-3 h-3 text-sky-400" />
                    Download {fmt.toUpperCase()}
                  </button>
                ))}
                <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-500">
                  Copy to Clipboard
                </div>
                {(['csv', 'json', 'sql', 'md'] as const).map((fmt) => (
                  <button
                    key={`cp-${fmt}`}
                    onClick={() => handleExport(fmt, true)}
                    className="w-full px-3 py-1.5 text-left hover:bg-sky-500/15 text-slate-700 dark:text-slate-200 flex items-center gap-2 cursor-pointer"
                  >
                    <Copy className="w-3 h-3 text-emerald-400" />
                    Copy {fmt.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Virtualized Grid + Optional Cell Inspector */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div ref={parentRef} className="flex-1 overflow-auto relative">
          <div style={{ width: totalWidth, minWidth: '100%' }}>
            {/* Sticky Header */}
            <div className="sticky top-0 z-10 flex border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#131822] text-[11px] font-medium text-slate-700 dark:text-slate-300 select-none">
              <div className="w-[52px] shrink-0 px-2 py-1.5 border-r border-slate-200 dark:border-slate-800 text-center text-slate-500 font-mono">
                #
              </div>
              {columns.map((col, ci) => {
                const isPk = primaryKeys.includes(col.name);
                const isSorted = sortCol === col.name;
                return (
                  <div
                    key={`${col.name}-${ci}`}
                    style={{ width: colWidths[ci] }}
                    onClick={() => onSort?.(col.name)}
                    className={`shrink-0 px-2.5 py-1.5 border-r border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1 ${
                      onSort ? 'cursor-pointer hover:bg-slate-200/60 dark:hover:bg-slate-800/70' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        {isPk && (
                          <span className="px-1 rounded text-[9px] font-bold bg-amber-500/20 text-amber-400">
                            PK
                          </span>
                        )}
                        <span className="font-mono font-semibold truncate">{col.name}</span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate">
                        {col.typeName}
                      </div>
                    </div>
                    {isSorted &&
                      (sortDir === 'desc' ? (
                        <ArrowDown className="w-3 h-3 text-sky-400 shrink-0" />
                      ) : (
                        <ArrowUp className="w-3 h-3 text-sky-400 shrink-0" />
                      ))}
                  </div>
                );
              })}
            </div>

            {/* Virtual Rows */}
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const isInsertRow = vRow.index < inserts.length;
                const insertIdx = isInsertRow ? vRow.index : -1;
                const origRowIdx = isInsertRow
                  ? -1
                  : filteredRowIndices[vRow.index - inserts.length];
                const isDeleted = !isInsertRow && deletes.has(origRowIdx);
                const rowUpdates = !isInsertRow ? updates[origRowIdx] : undefined;

                return (
                  <div
                    key={vRow.key}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${ROW_HEIGHT}px`,
                      transform: `translateY(${vRow.start}px)`,
                    }}
                    className={`flex items-center border-b border-slate-100 dark:border-slate-800/60 text-[12px] font-mono ${
                      isInsertRow
                        ? 'bg-emerald-500/10'
                        : isDeleted
                        ? 'bg-rose-500/10 line-through opacity-60'
                        : vRow.index % 2 === 0
                        ? 'bg-white dark:bg-[#0b0e14]'
                        : 'bg-slate-50/70 dark:bg-[#0e121a]'
                    } hover:bg-sky-500/8`}
                  >
                    {/* Row number / Delete action */}
                    <div className="w-[52px] h-full shrink-0 px-1.5 border-r border-slate-200 dark:border-slate-800/70 flex items-center justify-center text-[10px] text-slate-500 group">
                      {isInsertRow ? (
                        <button
                          onClick={() =>
                            setInserts((prev) => prev.filter((_, i) => i !== insertIdx))
                          }
                          title="Remove unsaved row"
                          className="text-emerald-400 hover:text-rose-400 cursor-pointer"
                        >
                          +NEW
                        </button>
                      ) : canEdit ? (
                        <button
                          onClick={() => toggleDeleteRow(origRowIdx)}
                          title={isDeleted ? 'Undo delete' : 'Mark row for deletion'}
                          className="w-full h-full flex items-center justify-center hover:text-rose-400 cursor-pointer"
                        >
                          {isDeleted ? (
                            <Trash2 className="w-3 h-3 text-rose-400" />
                          ) : (
                            origRowIdx + 1
                          )}
                        </button>
                      ) : (
                        origRowIdx + 1
                      )}
                    </div>

                    {/* Data Cells */}
                    {columns.map((col, ci) => {
                      const rawVal = isInsertRow
                        ? inserts[insertIdx]?.[col.name] ?? null
                        : rowUpdates && col.name in rowUpdates
                        ? rowUpdates[col.name]
                        : rows[origRowIdx]?.[ci] ?? null;

                      const isModified =
                        !isInsertRow && rowUpdates && col.name in rowUpdates;

                      const isEditing =
                        editingCell &&
                        editingCell.colIdx === ci &&
                        (isInsertRow
                          ? editingCell.isInsert && editingCell.insertIdx === insertIdx
                          : !editingCell.isInsert && editingCell.rowIdx === origRowIdx);

                      const isSelected =
                        selectedCell &&
                        selectedCell.colIdx === ci &&
                        selectedCell.rowIdx === origRowIdx &&
                        !isInsertRow;

                      return (
                        <div
                          key={ci}
                          style={{ width: colWidths[ci] }}
                          onClick={() =>
                            !isInsertRow &&
                            setSelectedCell({
                              rowIdx: origRowIdx,
                              colIdx: ci,
                              value: rawVal,
                              col,
                            })
                          }
                          onDoubleClick={() =>
                            startEdit(origRowIdx, ci, rawVal, isInsertRow, insertIdx)
                          }
                          className={`h-full shrink-0 px-2.5 border-r border-slate-100 dark:border-slate-800/60 flex items-center overflow-hidden ${
                            isModified
                              ? 'bg-amber-500/15 text-amber-300'
                              : isSelected
                              ? 'ring-1 ring-inset ring-sky-500 bg-sky-500/10'
                              : ''
                          }`}
                        >
                          {isEditing ? (
                            <div className="flex items-center w-full gap-1">
                              <input
                                autoFocus
                                value={draftVal}
                                onChange={(e) => setDraftVal(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitCellDraft(false);
                                  if (e.key === 'Escape') setEditingCell(null);
                                }}
                                onBlur={() => commitCellDraft(false)}
                                className="flex-1 min-w-0 h-6 px-1 text-xs font-mono bg-slate-900 text-white border border-sky-500 rounded focus:outline-none"
                              />
                              <button
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  commitCellDraft(true);
                                }}
                                title="Set NULL"
                                className="px-1 text-[9px] rounded bg-slate-700 text-slate-300 hover:bg-slate-600"
                              >
                                NULL
                              </button>
                            </div>
                          ) : rawVal === null ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] italic bg-slate-200/70 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500">
                              NULL
                            </span>
                          ) : col.typeName === 'boolean' ? (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                rawVal === 't' || rawVal === 'true'
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-slate-500/15 text-slate-400'
                              }`}
                            >
                              {rawVal === 't' ? 'true' : rawVal === 'f' ? 'false' : rawVal}
                            </span>
                          ) : (
                            <span className="truncate text-slate-800 dark:text-slate-200">
                              {rawVal}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Side Cell / JSON Inspector */}
        {selectedCell && (
          <div className="w-72 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0f131a] flex flex-col">
            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <div className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 truncate flex items-center gap-1.5">
                  <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  {selectedCell.col.name}
                </div>
                <div className="text-[10px] font-mono text-slate-500">
                  Row #{selectedCell.rowIdx + 1} · {selectedCell.col.typeName}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => {
                    void navigator.clipboard?.writeText(selectedCell.value ?? 'NULL');
                    onCopySuccess?.('Copied cell value');
                  }}
                  title="Copy value"
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 hover:text-sky-400 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setSelectedCell(null)}
                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-3">
              {selectedCell.value === null ? (
                <span className="text-xs italic text-slate-500">NULL</span>
              ) : (
                <pre className="text-[11px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-all leading-relaxed">
                  {prettyInspectorVal}
                </pre>
              )}
            </div>
            {canEdit && (
              <div className="p-2 border-t border-slate-200 dark:border-slate-800 text-[10px] text-slate-500 flex items-center gap-1">
                <Check className="w-3 h-3 text-emerald-400" />
                Double-click any cell in the grid to edit inline
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
