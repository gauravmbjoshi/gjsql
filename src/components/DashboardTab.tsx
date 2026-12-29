import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  Database,
  Gauge,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  Skull,
  Users,
  Wrench,
} from 'lucide-react';
import { api } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import type { DashboardSnapshot } from '../types/pg';
import { formatDuration, formatUptime } from '../utils/sqlFormat';

interface DashboardTabProps {
  connectionId: string;
  database: string;
}

export const DashboardTab: React.FC<DashboardTabProps> = ({ connectionId, database }) => {
  const { pushToast } = useAppStore();
  const [snap, setSnap] = useState<DashboardSnapshot | null>(null);
  const [history, setHistory] = useState<DashboardSnapshot[]>([]);
  const [pollMs, setPollMs] = useState<number>(3000);
  const [subTab, setSubTab] = useState<'sessions' | 'locks' | 'storage'>('sessions');
  const [loading, setLoading] = useState(true);

  const fetchSnapshot = useCallback(async () => {
    try {
      const next = await api.getDashboard(connectionId, database);
      setSnap(next);
      setHistory((prev) => [...prev.slice(-29), next]);
    } catch (e) {
      pushToast('error', `Monitor error: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, [connectionId, database, pushToast]);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  useEffect(() => {
    if (pollMs <= 0) return;
    const id = setInterval(() => void fetchSnapshot(), pollMs);
    return () => clearInterval(id);
  }, [pollMs, fetchSnapshot]);

  const handleCancelPid = async (pid: number) => {
    try {
      await api.cancelBackend(connectionId, database, pid);
      pushToast('info', `Sent cancel signal to PID ${pid}`);
      await fetchSnapshot();
    } catch (e) {
      pushToast('error', (e as Error).message);
    }
  };

  const handleTerminatePid = async (pid: number) => {
    if (!window.confirm(`Terminate PostgreSQL backend PID ${pid}?`)) return;
    try {
      await api.terminateBackend(connectionId, database, pid);
      pushToast('success', `Terminated session PID ${pid}`);
      await fetchSnapshot();
    } catch (e) {
      pushToast('error', (e as Error).message);
    }
  };

  const handleQuickVacuum = async (schema: string, table: string) => {
    try {
      const msg = await api.runMaintenance({
        connectionId,
        database,
        schema,
        table,
        action: 'VACUUM ANALYZE',
      });
      pushToast('success', msg);
      await fetchSnapshot();
    } catch (e) {
      pushToast('error', (e as Error).message);
    }
  };

  const connSeries = history.map((h) => h.activeConnections + h.idleConnections);
  const txDeltaSeries = history.map((h, i) =>
    i === 0 ? 0 : Math.max(0, h.xactCommit - history[i - 1].xactCommit)
  );
  const cacheSeries = history.map((h) => h.cacheHitRatio);

  return (
    <div className="h-full flex flex-col min-h-0 bg-white dark:bg-[#0b0e14] overflow-hidden">
      {/* Toolbar */}
      <div className="h-10 shrink-0 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0f131a]">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Live Server Monitor · {database}
          </span>
          {snap && (
            <span className="text-[11px] font-mono text-slate-500">
              PG {snap.serverVersion} · Uptime {formatUptime(snap.uptimeSeconds)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <select
            value={pollMs}
            onChange={(e) => setPollMs(Number(e.target.value))}
            className="h-7 px-2 rounded bg-white dark:bg-[#161b22] border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200"
          >
            <option value={2000}>Refresh: 2s</option>
            <option value={3000}>Refresh: 3s</option>
            <option value={5000}>Refresh: 5s</option>
            <option value={0}>Paused</option>
          </select>
          <button
            onClick={() => setPollMs((p) => (p > 0 ? 0 : 3000))}
            className="h-7 w-7 flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-sky-400 cursor-pointer"
          >
            {pollMs > 0 ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={() => void fetchSnapshot()}
            className="h-7 w-7 flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-sky-400 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-auto p-4 space-y-4">
        {snap && (
          <>
            {/* KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiCard
                icon={<Users className="w-4 h-4 text-sky-400" />}
                label="Connections"
                value={`${snap.activeConnections} active / ${snap.activeConnections + snap.idleConnections} total`}
                sub={`Max limit: ${snap.maxConnections}`}
                spark={connSeries}
                color="#38bdf8"
              />
              <KpiCard
                icon={<Gauge className="w-4 h-4 text-emerald-400" />}
                label="Buffer Cache Hit Ratio"
                value={`${snap.cacheHitRatio.toFixed(2)}%`}
                sub={`Hits: ${snap.blksHit.toLocaleString()} · Reads: ${snap.blksRead.toLocaleString()}`}
                spark={cacheSeries}
                color="#34d399"
              />
              <KpiCard
                icon={<Database className="w-4 h-4 text-violet-400" />}
                label="Transactions"
                value={snap.xactCommit.toLocaleString()}
                sub={`Rollbacks: ${snap.xactRollback.toLocaleString()}`}
                spark={txDeltaSeries}
                color="#a78bfa"
              />
              <KpiCard
                icon={<HardDrive className="w-4 h-4 text-amber-400" />}
                label="Database Size"
                value={snap.dbSizePretty}
                sub={`Tuples fetched: ${snap.tupFetched.toLocaleString()}`}
                spark={[snap.tupInserted, snap.tupUpdated, snap.tupDeleted, snap.tupFetched % 1000]}
                color="#fbbf24"
              />
            </div>

            {/* Sub-tabs */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0f131a] overflow-hidden">
              <div className="flex items-center gap-1 px-3 py-2 border-b border-slate-200 dark:border-slate-800">
                {(
                  [
                    { id: 'sessions', label: `Active Sessions (${snap.sessions.length})` },
                    { id: 'locks', label: `Locks (${snap.locks.length})` },
                    { id: 'storage', label: `Table Storage & Bloat (${snap.tableStorage.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSubTab(t.id)}
                    className={`h-7 px-3 rounded-md text-xs font-medium cursor-pointer ${
                      subTab === t.id
                        ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                        : 'text-slate-500 hover:text-slate-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto">
                {subTab === 'sessions' && (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                        <th className="py-2 px-3">PID</th>
                        <th className="py-2 px-3">User / App</th>
                        <th className="py-2 px-3">State</th>
                        <th className="py-2 px-3">Duration</th>
                        <th className="py-2 px-3">Query</th>
                        <th className="py-2 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 font-mono">
                      {snap.sessions.map((s) => (
                        <tr key={s.pid} className="hover:bg-sky-500/5">
                          <td className="py-2 px-3 text-sky-400">{s.pid}</td>
                          <td className="py-2 px-3">
                            <div>{s.username || s.backendType}</div>
                            <div className="text-[10px] text-slate-500">
                              {s.applicationName || s.clientAddr}
                            </div>
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] ${
                                s.state === 'active'
                                  ? 'bg-emerald-500/20 text-emerald-400'
                                  : 'bg-slate-700/60 text-slate-400'
                              }`}
                            >
                              {s.state}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-slate-400">
                            {s.durationMs > 0 ? formatDuration(s.durationMs) : '—'}
                          </td>
                          <td className="py-2 px-3 max-w-md truncate text-slate-700 dark:text-slate-300">
                            {s.query || '—'}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap space-x-1">
                            <button
                              onClick={() => void handleCancelPid(s.pid)}
                              title="Cancel Query (pg_cancel_backend)"
                              className="p-1 rounded hover:bg-amber-500/20 text-slate-400 hover:text-amber-400 cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => void handleTerminatePid(s.pid)}
                              title="Terminate Session (pg_terminate_backend)"
                              className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 cursor-pointer"
                            >
                              <Skull className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {subTab === 'locks' && (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                        <th className="py-2 px-3">PID</th>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3">Relation</th>
                        <th className="py-2 px-3">Mode</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3">Query</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 font-mono">
                      {snap.locks.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500 font-sans">
                            No active external locks.
                          </td>
                        </tr>
                      ) : (
                        snap.locks.map((l, idx) => (
                          <tr key={`${l.pid}-${idx}`} className="hover:bg-sky-500/5">
                            <td className="py-2 px-3 text-sky-400">{l.pid}</td>
                            <td className="py-2 px-3">{l.locktype}</td>
                            <td className="py-2 px-3">{l.relation}</td>
                            <td className="py-2 px-3 text-amber-400">{l.mode}</td>
                            <td className="py-2 px-3">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] ${
                                  l.granted
                                    ? 'bg-emerald-500/20 text-emerald-400'
                                    : 'bg-rose-500/20 text-rose-400'
                                }`}
                              >
                                {l.granted ? 'GRANTED' : 'WAITING'}
                              </span>
                            </td>
                            <td className="py-2 px-3 max-w-md truncate text-slate-400">
                              {l.query || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                )}

                {subTab === 'storage' && (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                        <th className="py-2 px-3">Table</th>
                        <th className="py-2 px-3">Total Size</th>
                        <th className="py-2 px-3">Data / Indexes</th>
                        <th className="py-2 px-3">Live / Dead Tuples</th>
                        <th className="py-2 px-3">Index Usage</th>
                        <th className="py-2 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 font-mono">
                      {snap.tableStorage.map((t) => (
                        <tr key={`${t.schema}.${t.table}`} className="hover:bg-sky-500/5">
                          <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">
                            {t.schema}.{t.table}
                          </td>
                          <td className="py-2 px-3 text-sky-400">{t.totalSize}</td>
                          <td className="py-2 px-3 text-slate-400">
                            {t.tableSize} / {t.indexSize}
                          </td>
                          <td className="py-2 px-3">
                            <span>{t.liveTuples.toLocaleString()}</span>
                            <span className="text-slate-500"> / </span>
                            <span className={t.deadRatioPct > 15 ? 'text-amber-400' : 'text-slate-400'}>
                              {t.deadTuples.toLocaleString()} ({t.deadRatioPct.toFixed(1)}%)
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={
                                t.indexUsagePct < 50 ? 'text-amber-400' : 'text-emerald-400'
                              }
                            >
                              {t.indexUsagePct.toFixed(0)}%
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              onClick={() => void handleQuickVacuum(t.schema, t.table)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-sans border border-slate-300 dark:border-slate-700 hover:border-sky-500 text-slate-300 cursor-pointer"
                            >
                              <Wrench className="w-3 h-3 text-amber-400" />
                              Vacuum
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const KpiCard: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  spark: number[];
  color: string;
}> = ({ icon, label, value, sub, spark, color }) => {
  const max = Math.max(...spark, 1);
  const min = Math.min(...spark, 0);
  const range = Math.max(max - min, 1);
  const pts =
    spark.length > 1
      ? spark
          .map((v, i) => {
            const x = (i / (spark.length - 1)) * 100;
            const y = 26 - ((v - min) / range) * 22;
            return `${x},${y}`;
          })
          .join(' ')
      : '0,14 100,14';

  return (
    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11161f] flex flex-col justify-between gap-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</span>
        {icon}
      </div>
      <div className="text-base font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
        {value}
      </div>
      <div className="flex items-end justify-between gap-2">
        <span className="text-[10px] font-mono text-slate-500 truncate">{sub}</span>
        <svg viewBox="0 0 100 28" className="w-20 h-6 shrink-0">
          <polyline
            fill="none"
            stroke={color}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={pts}
          />
        </svg>
      </div>
    </div>
  );
};
