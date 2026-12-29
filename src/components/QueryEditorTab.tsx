import React, { useEffect, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { MySQL, PostgreSQL, SQLite, sql } from '@codemirror/lang-sql';
import { oneDark } from '@codemirror/theme-one-dark';
import { autocompletion, closeBrackets } from '@codemirror/autocomplete';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  Clock,
  Flame,
  History,
  Loader2,
  Play,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { api, ApiClientError } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import type { ExplainResult, QueryHistoryEntry, QueryResult } from '../types/pg';
import { formatDuration, formatSql } from '../utils/sqlFormat';
import { ExplainVisualizer } from './ExplainVisualizer';
import { VirtualDataGrid } from './VirtualDataGrid';

interface QueryEditorTabProps {
  connectionId: string;
  database: string;
  initialSql?: string;
}

export const QueryEditorTab: React.FC<QueryEditorTabProps> = ({
  connectionId,
  database,
  initialSql = '',
}) => {
  const { theme, autocomplete, pushToast, saveQuerySnippet } = useAppStore();
  const editorHostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const sqlContentRef = useRef<string>(initialSql);

  const [running, setRunning] = useState(false);
  const [activeQueryId, setActiveQueryId] = useState<string | null>(null);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [explain, setExplain] = useState<ExplainResult | null>(null);
  const [errorObj, setErrorObj] = useState<ApiClientError | null>(null);
  const [bottomTab, setBottomTab] = useState<'data' | 'explain' | 'messages' | 'history'>('data');
  const [historyList, setHistoryList] = useState<QueryHistoryEntry[]>([]);
  const [editorHeightPct, setEditorHeightPct] = useState(44);
  const [showSavePopover, setShowSavePopover] = useState(false);
  const [saveName, setSaveName] = useState('Daily Query');
  const saveInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const getSqlToRun = () => {
    const view = viewRef.current;
    if (!view) return sqlContentRef.current;
    const sel = view.state.selection.main;
    if (!sel.empty) {
      return view.state.sliceDoc(sel.from, sel.to);
    }
    return view.state.doc.toString();
  };

  const handleRun = async () => {
    const stmt = getSqlToRun().trim();
    if (!stmt || running) return;
    const qid = `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setRunning(true);
    setActiveQueryId(qid);
    setErrorObj(null);
    try {
      const res = await api.executeSql(connectionId, database, stmt, qid);
      setResult(res);
      setBottomTab(res.columns.length > 0 ? 'data' : 'messages');
    } catch (e) {
      setErrorObj(e instanceof ApiClientError ? e : new ApiClientError((e as Error).message));
      setBottomTab('messages');
    } finally {
      setRunning(false);
      setActiveQueryId(null);
    }
  };

  const handleRunRef = useRef(handleRun);
  handleRunRef.current = handleRun;

  const handleExplain = async (analyze = true) => {
    const stmt = getSqlToRun().trim();
    if (!stmt || running) return;
    setRunning(true);
    setErrorObj(null);
    try {
      const exp = await api.explainSql(connectionId, database, stmt, analyze);
      setExplain(exp);
      setBottomTab('explain');
    } catch (e) {
      setErrorObj(e instanceof ApiClientError ? e : new ApiClientError((e as Error).message));
      setBottomTab('messages');
    } finally {
      setRunning(false);
    }
  };

  const handleCancel = async () => {
    if (!activeQueryId) return;
    await api.cancelQuery(activeQueryId);
    pushToast('info', 'Cancellation signal sent to PostgreSQL');
  };

  const handleFormat = () => {
    const view = viewRef.current;
    if (!view) return;
    const formatted = formatSql(view.state.doc.toString());
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: formatted },
    });
  };

  const loadHistory = async () => {
    try {
      const list = await api.listHistory();
      setHistoryList(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (bottomTab === 'history') {
      void loadHistory();
    }
  }, [bottomTab]);

  // Mount CodeMirror 6 with live Postgres schema autocomplete
  useEffect(() => {
    if (!editorHostRef.current) return;

    const schemaMap: Record<string, string[]> = autocomplete?.tables ?? {};

    const runShortcut = keymap.of([
      {
        key: 'Mod-Enter',
        run: () => {
          void handleRunRef.current();
          return true;
        },
      },
    ]);

    const activeConn = useAppStore
      .getState()
      .connections.find((c) => c.id === connectionId);
    const engine = activeConn?.engine ?? 'postgres';
    const dialect =
      engine === 'mysql' ? MySQL : engine === 'sqlite' ? SQLite : PostgreSQL;

    const extensions = [
      runShortcut,
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      history(),
      bracketMatching(),
      closeBrackets(),
      autocompletion(),
      sql({
        dialect,
        schema: schemaMap,
        upperCaseKeywords: true,
      }),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          sqlContentRef.current = update.state.doc.toString();
        }
      }),
      theme === 'dark'
        ? oneDark
        : syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      EditorView.theme({
        '&': {
          backgroundColor: theme === 'dark' ? '#0b0e14' : '#ffffff',
          color: theme === 'dark' ? '#e6edf3' : '#1e293b',
        },
        '.cm-gutters': {
          backgroundColor: theme === 'dark' ? '#0d1117' : '#f8fafc',
          borderRight: theme === 'dark' ? '1px solid #1e293b' : '1px solid #e2e8f0',
          color: '#64748b',
        },
      }),
    ];

    const state = EditorState.create({
      doc: sqlContentRef.current,
      extensions,
    });

    const view = new EditorView({
      state,
      parent: editorHostRef.current,
    });
    viewRef.current = view;

    return () => {
      sqlContentRef.current = view.state.doc.toString();
      view.destroy();
      viewRef.current = null;
    };
  }, [theme, autocomplete]);

  const startDragSplit = (e: React.MouseEvent) => {
    e.preventDefault();
    const onMove = (me: MouseEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const pct = ((me.clientY - rect.top) / rect.height) * 100;
      setEditorHeightPct(Math.max(18, Math.min(82, pct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div ref={containerRef} className="h-full flex flex-col min-h-0">
      {/* SQL Toolbar */}
      <div className="h-9 shrink-0 flex items-center justify-between px-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0f131a]">
        <div className="flex items-center gap-1.5">
          {running ? (
            <button
              onClick={() => void handleCancel()}
              className="inline-flex items-center gap-1.5 h-6.5 px-3 rounded text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              Cancel
            </button>
          ) : (
            <button
              onClick={() => void handleRun()}
              className="inline-flex items-center gap-1.5 h-6.5 px-3 rounded text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              Run
              <kbd className="text-[10px] opacity-80 font-mono ml-0.5">Ctrl+↵</kbd>
            </button>
          )}

          <button
            onClick={() => void handleExplain(true)}
            disabled={running}
            className="inline-flex items-center gap-1 h-6.5 px-2.5 rounded text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            Explain Analyze
          </button>

          <button
            onClick={handleFormat}
            className="inline-flex items-center gap-1 h-6.5 px-2.5 rounded text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
            Format
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                const currentSql =
                  viewRef.current?.state.doc.toString().trim() ?? sqlContentRef.current.trim();
                if (!currentSql) {
                  pushToast('info', 'Write a SQL query before saving');
                  return;
                }
                setSaveName('Daily Query');
                setShowSavePopover((v) => !v);
                setTimeout(() => saveInputRef.current?.select(), 20);
              }}
              className="inline-flex items-center gap-1 h-6.5 px-2.5 rounded text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-violet-400" />
              Save
            </button>
            {showSavePopover && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const currentSql =
                    viewRef.current?.state.doc.toString().trim() ?? sqlContentRef.current.trim();
                  const trimmed = saveName.trim();
                  if (!trimmed || !currentSql) return;
                  void saveQuerySnippet(trimmed, currentSql);
                  setShowSavePopover(false);
                }}
                className="absolute left-0 top-full mt-1.5 z-40 w-64 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11161f] shadow-xl flex flex-col gap-2"
              >
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Save query as
                </label>
                <input
                  ref={saveInputRef}
                  autoFocus
                  type="text"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setShowSavePopover(false);
                  }}
                  placeholder="Query name..."
                  className="w-full h-7 px-2 rounded text-xs bg-slate-50 dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-violet-500"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowSavePopover(false)}
                    className="h-6 px-2 rounded text-[11px] text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-6 px-2.5 rounded text-[11px] font-medium bg-violet-600 hover:bg-violet-500 text-white cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 text-[10px]">
            db: {database}
          </span>
          {running && (
            <span className="inline-flex items-center gap-1.5 text-sky-400">
              <Loader2 className="w-3 h-3 animate-spin" />
              Executing...
            </span>
          )}
          {!running && result && !errorObj && (
            <span className="inline-flex items-center gap-1.5 text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {result.rowCount.toLocaleString()} rows · {formatDuration(result.executionTimeMs)}
              {result.truncated && ' (capped)'}
            </span>
          )}
          {!running && errorObj && (
            <span className="inline-flex items-center gap-1 text-rose-400">
              <AlertCircle className="w-3.5 h-3.5" />
              SQL Error {errorObj.code ? `[${errorObj.code}]` : ''}
            </span>
          )}
        </div>
      </div>

      {/* CodeMirror 6 Editor Pane */}
      <div style={{ height: `${editorHeightPct}%` }} className="min-h-0 overflow-hidden">
        <div ref={editorHostRef} className="h-full w-full" />
      </div>

      {/* Drag Split Handle */}
      <div
        onMouseDown={startDragSplit}
        className="h-1.5 shrink-0 cursor-row-resize bg-slate-200 dark:bg-slate-800/90 hover:bg-sky-500/60 transition-colors"
      />

      {/* Bottom Results Pane */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="h-8 shrink-0 flex items-center justify-between px-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0f131a]">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'data', label: `Data Output${result ? ` (${result.rowCount})` : ''}` },
                { id: 'explain', label: 'Explain Plan' },
                { id: 'messages', label: errorObj ? 'Messages (Error)' : 'Messages' },
                { id: 'history', label: 'History' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setBottomTab(t.id)}
                className={`h-6.5 px-2.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  bottomTab === t.id
                    ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-hidden">
          {bottomTab === 'data' && (
            <VirtualDataGrid
              columns={result?.columns ?? []}
              rows={result?.rows ?? []}
              tableName="query_result"
              onCopySuccess={(msg) => pushToast('success', msg)}
            />
          )}

          {bottomTab === 'explain' && <ExplainVisualizer explain={explain} />}

          {bottomTab === 'messages' && (
            <div className="h-full overflow-auto p-4 font-mono text-xs space-y-3 bg-white dark:bg-[#0b0e14]">
              {errorObj ? (
                <div className="p-3.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 space-y-1.5">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    {errorObj.message}
                  </div>
                  {errorObj.code && (
                    <div className="text-[11px] text-rose-400">SQLSTATE: {errorObj.code}</div>
                  )}
                  {errorObj.detail && (
                    <div className="text-[11px] text-slate-300">DETAIL: {errorObj.detail}</div>
                  )}
                  {errorObj.hint && (
                    <div className="text-[11px] text-amber-300">HINT: {errorObj.hint}</div>
                  )}
                  {errorObj.position != null && (
                    <div className="text-[11px] text-slate-400">
                      Character Position: {errorObj.position}
                    </div>
                  )}
                </div>
              ) : result ? (
                <div className="p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    {result.commandTag}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Execution time: {formatDuration(result.executionTimeMs)} · Rows returned:{' '}
                    {result.rowCount}
                    {result.rowsAffected != null && ` · Rows affected: ${result.rowsAffected}`}
                  </div>
                </div>
              ) : (
                <div className="text-slate-500">Run a query to view execution messages.</div>
              )}
            </div>
          )}

          {bottomTab === 'history' && (
            <div className="h-full flex flex-col bg-white dark:bg-[#0b0e14]">
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  Recent Queries ({historyList.length})
                </span>
                <button
                  onClick={async () => {
                    await api.clearHistory();
                    setHistoryList([]);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              </div>
              <div className="flex-1 overflow-auto divide-y divide-slate-200 dark:divide-slate-800/70">
                {historyList.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No query history yet.
                  </div>
                ) : (
                  historyList.map((h) => (
                    <div
                      key={h.id}
                      onClick={() => {
                        const view = viewRef.current;
                        if (view) {
                          view.dispatch({
                            changes: { from: 0, to: view.state.doc.length, insert: h.sql },
                          });
                        }
                      }}
                      className="px-3 py-2 hover:bg-sky-500/10 cursor-pointer flex items-start justify-between gap-3"
                    >
                      <pre className="text-[11px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap line-clamp-2 flex-1">
                        {h.sql}
                      </pre>
                      <div className="shrink-0 text-right text-[10px] font-mono text-slate-500 space-y-0.5">
                        <div className={h.success ? 'text-emerald-400' : 'text-rose-400'}>
                          {h.success ? `${h.rowCount} rows` : 'ERROR'} ·{' '}
                          {formatDuration(h.executionTimeMs)}
                        </div>
                        <div className="flex items-center justify-end gap-1">
                          <Clock className="w-2.5 h-2.5" />
                          {new Date(h.timestamp).toLocaleTimeString()}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
