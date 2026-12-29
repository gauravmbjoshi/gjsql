import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  Loader2,
  Play,
  Plus,
  Puzzle,
  Shield,
  Wrench,
} from 'lucide-react';
import { api } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import type { ExtensionInfo, PgBinariesStatus, RoleInfo, ToolExecutionResult } from '../types/pg';

interface AdminToolsTabProps {
  connectionId: string;
  database: string;
}

export const AdminToolsTab: React.FC<AdminToolsTabProps> = ({ connectionId, database }) => {
  const { databases, refreshSchemas, pushToast } = useAppStore();
  const [section, setSection] = useState<
    'roles' | 'extensions' | 'maintenance' | 'backup' | 'databases'
  >('roles');

  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [extensions, setExtensions] = useState<ExtensionInfo[]>([]);
  const [extSearch, setExtSearch] = useState('');
  const [bins, setBins] = useState<PgBinariesStatus | null>(null);
  const [busy, setBusy] = useState(false);

  // Create Role form
  const [roleName, setRoleName] = useState('');
  const [rolePassword, setRolePassword] = useState('');
  const [roleLogin, setRoleLogin] = useState(true);
  const [roleSuper, setRoleSuper] = useState(false);
  const [roleCreateDb, setRoleCreateDb] = useState(false);

  // Create DB form
  const [newDbName, setNewDbName] = useState('');

  // Backup form
  const [backupPath, setBackupPath] = useState(`/tmp/${database}_backup.sql`);
  const [backupFormat, setBackupFormat] = useState('plain');
  const [schemaOnly, setSchemaOnly] = useState(false);
  const [dataOnly, setDataOnly] = useState(false);
  const [backupResult, setBackupResult] = useState<ToolExecutionResult | null>(null);

  // Maintenance logs
  const [maintLog, setMaintLog] = useState<string[]>([]);

  const loadRoles = useCallback(async () => {
    try {
      setRoles(await api.listRoles(connectionId, database));
    } catch (e) {
      pushToast('error', (e as Error).message);
    }
  }, [connectionId, database, pushToast]);

  const loadExtensions = useCallback(async () => {
    try {
      setExtensions(await api.listExtensions(connectionId, database));
    } catch (e) {
      pushToast('error', (e as Error).message);
    }
  }, [connectionId, database, pushToast]);

  useEffect(() => {
    if (section === 'roles') void loadRoles();
    if (section === 'extensions') void loadExtensions();
    if (section === 'backup') {
      void api.checkPgBinaries().then(setBins);
    }
  }, [section, loadRoles, loadExtensions]);

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleName.trim()) return;
    setBusy(true);
    try {
      await api.createRole({
        connectionId,
        database,
        name: roleName.trim(),
        password: rolePassword || undefined,
        canLogin: roleLogin,
        isSuperuser: roleSuper,
        canCreateDb: roleCreateDb,
      });
      pushToast('success', `Created role "${roleName}"`);
      setRoleName('');
      setRolePassword('');
      await loadRoles();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleExt = async (name: string, install: boolean) => {
    setBusy(true);
    try {
      await api.toggleExtension(connectionId, database, name, install);
      pushToast('success', `${install ? 'Installed' : 'Removed'} extension "${name}"`);
      await loadExtensions();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleMaint = async (action: string) => {
    setBusy(true);
    try {
      const msg = await api.runMaintenance({ connectionId, database, action });
      setMaintLog((prev) => [`[${new Date().toLocaleTimeString()}] ${msg}`, ...prev]);
      pushToast('success', msg);
    } catch (err) {
      setMaintLog((prev) => [
        `[${new Date().toLocaleTimeString()}] ERROR: ${(err as Error).message}`,
        ...prev,
      ]);
      pushToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleBackup = async () => {
    setBusy(true);
    setBackupResult(null);
    try {
      const res = await api.runPgDump({
        connectionId,
        database,
        outputPath: backupPath,
        format: backupFormat,
        schemaOnly,
        dataOnly,
      });
      setBackupResult(res);
      pushToast(res.success ? 'success' : 'error', res.success ? 'Backup completed!' : 'pg_dump failed');
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDbName.trim()) return;
    setBusy(true);
    try {
      await api.createDatabase(connectionId, database, newDbName.trim());
      pushToast('success', `Created database "${newDbName}"`);
      setNewDbName('');
      await refreshSchemas();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const filteredExtensions = extensions.filter(
    (e) =>
      e.name.toLowerCase().includes(extSearch.toLowerCase()) ||
      (e.comment?.toLowerCase().includes(extSearch.toLowerCase()) ?? false)
  );

  return (
    <div className="h-full flex min-h-0 bg-white dark:bg-[#0b0e14]">
      {/* Left Admin Nav */}
      <div className="w-48 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1117] p-2 space-y-1">
        {(
          [
            { id: 'roles', label: 'Roles & Users', icon: Shield },
            { id: 'extensions', label: 'Extensions', icon: Puzzle },
            { id: 'maintenance', label: 'Maintenance', icon: Wrench },
            { id: 'backup', label: 'Backup (pg_dump)', icon: Download },
            { id: 'databases', label: 'Databases', icon: Database },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setSection(item.id)}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                section === item.id
                  ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-auto p-5">
        {section === 'roles' && (
          <div className="space-y-5 max-w-5xl">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Roles & Login Users
              </h2>
              <p className="text-xs text-slate-500">
                Inspect PostgreSQL roles, privileges, and memberships
              </p>
            </div>

            <form
              onSubmit={handleCreateRole}
              className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11161f] flex flex-wrap items-end gap-3"
            >
              <div>
                <label className="block text-[10px] text-slate-500 mb-1">Role Name</label>
                <input
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                  placeholder="app_readonly"
                  className="h-8 px-2.5 rounded text-xs font-mono bg-white dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-1">Password</label>
                <input
                  type="password"
                  value={rolePassword}
                  onChange={(e) => setRolePassword(e.target.value)}
                  placeholder="optional"
                  className="h-8 px-2.5 rounded text-xs font-mono bg-white dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
              <label className="flex items-center gap-1.5 text-xs text-slate-400 h-8">
                <input type="checkbox" checked={roleLogin} onChange={(e) => setRoleLogin(e.target.checked)} />
                Login
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-400 h-8">
                <input type="checkbox" checked={roleCreateDb} onChange={(e) => setRoleCreateDb(e.target.checked)} />
                CreateDB
              </label>
              <label className="flex items-center gap-1.5 text-xs text-slate-400 h-8">
                <input type="checkbox" checked={roleSuper} onChange={(e) => setRoleSuper(e.target.checked)} />
                Superuser
              </label>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Create Role
              </button>
            </form>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 dark:bg-[#11161f]">
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 px-3">Role</th>
                    <th className="py-2 px-3">Privileges</th>
                    <th className="py-2 px-3">Conn Limit</th>
                    <th className="py-2 px-3">Member Of</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 font-mono">
                  {roles.map((r) => (
                    <tr key={r.name} className="hover:bg-sky-500/5">
                      <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">
                        {r.name}
                      </td>
                      <td className="py-2 px-3 space-x-1">
                        {r.isSuperuser && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-rose-500/20 text-rose-400">
                            SUPERUSER
                          </span>
                        )}
                        {r.canLogin && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-400">
                            LOGIN
                          </span>
                        )}
                        {r.canCreateDb && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-sky-500/20 text-sky-400">
                            CREATEDB
                          </span>
                        )}
                        {r.canCreateRole && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-violet-500/20 text-violet-300">
                            CREATEROLE
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-slate-400">
                        {r.connLimit < 0 ? 'Unlimited' : r.connLimit}
                      </td>
                      <td className="py-2 px-3 text-slate-400">
                        {r.memberOf.length > 0 ? r.memberOf.join(', ') : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'extensions' && (
          <div className="space-y-4 max-w-5xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  PostgreSQL Extensions
                </h2>
                <p className="text-xs text-slate-500">
                  Install or remove extensions on database "{database}"
                </p>
              </div>
              <input
                value={extSearch}
                onChange={(e) => setExtSearch(e.target.value)}
                placeholder="Search extensions (e.g. pg_trgm, uuid)..."
                className="h-8 w-64 px-3 rounded-md text-xs bg-slate-50 dark:bg-[#11161f] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredExtensions.map((ext) => {
                const installed = Boolean(ext.installedVersion);
                return (
                  <div
                    key={ext.name}
                    className={`p-3.5 rounded-xl border flex items-start justify-between gap-3 ${
                      installed
                        ? 'border-emerald-500/40 bg-emerald-500/5'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11161f]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-xs text-slate-900 dark:text-slate-100">
                          {ext.name}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          v{ext.installedVersion ?? ext.defaultVersion}
                        </span>
                        {installed && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                        {ext.comment || 'PostgreSQL extension'}
                      </p>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() => void handleToggleExt(ext.name, !installed)}
                      className={`shrink-0 h-7 px-2.5 rounded text-xs font-medium cursor-pointer ${
                        installed
                          ? 'border border-rose-500/40 text-rose-400 hover:bg-rose-500/15'
                          : 'bg-sky-600 hover:bg-sky-500 text-white'
                      }`}
                    >
                      {installed ? 'Drop' : 'Install'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {section === 'maintenance' && (
          <div className="space-y-4 max-w-3xl">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Database Maintenance ({database})
              </h2>
              <p className="text-xs text-slate-500">
                Reclaim dead tuples, update query planner statistics, or rebuild indexes
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {['VACUUM', 'VACUUM ANALYZE', 'ANALYZE', 'REINDEX', 'VACUUM FULL'].map((act) => (
                <button
                  key={act}
                  disabled={busy}
                  onClick={() => void handleMaint(act)}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#11161f] hover:border-sky-500 text-slate-800 dark:text-slate-100 cursor-pointer disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
                  {act}
                </button>
              ))}
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1117] p-3 font-mono text-xs min-h-36 space-y-1">
              {maintLog.length === 0 ? (
                <span className="text-slate-500">Maintenance output will appear here...</span>
              ) : (
                maintLog.map((line, i) => (
                  <div key={i} className="text-slate-700 dark:text-slate-300">
                    {line}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {section === 'backup' && (
          <div className="space-y-4 max-w-2xl">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Database Backup (pg_dump)
              </h2>
              <p className="text-xs text-slate-500">
                {bins?.pgDump ? `Detected: ${bins.pgDump}` : 'Checking local pg_dump binary...'}
              </p>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#11161f] space-y-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Output File Path</label>
                <input
                  value={backupPath}
                  onChange={(e) => setBackupPath(e.target.value)}
                  className="w-full h-8 px-2.5 rounded text-xs font-mono bg-white dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Format</label>
                  <select
                    value={backupFormat}
                    onChange={(e) => setBackupFormat(e.target.value)}
                    className="w-full h-8 px-2.5 rounded text-xs bg-white dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    <option value="plain">Plain SQL (.sql)</option>
                    <option value="custom">Custom Archive (.dump)</option>
                    <option value="tar">Tar Archive (.tar)</option>
                    <option value="directory">Directory</option>
                  </select>
                </div>
                <div className="flex items-end gap-4 pb-1.5 text-xs text-slate-400">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={schemaOnly}
                      onChange={(e) => {
                        setSchemaOnly(e.target.checked);
                        if (e.target.checked) setDataOnly(false);
                      }}
                    />
                    Schema only
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={dataOnly}
                      onChange={(e) => {
                        setDataOnly(e.target.checked);
                        if (e.target.checked) setSchemaOnly(false);
                      }}
                    />
                    Data only
                  </label>
                </div>
              </div>

              <button
                onClick={() => void handleBackup()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Run pg_dump Backup
              </button>
            </div>

            {backupResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs font-mono space-y-1.5 ${
                  backupResult.success
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                }`}
              >
                <div className="font-semibold">
                  {backupResult.success ? 'Backup Succeeded' : 'Backup Failed'} ({backupResult.durationMs} ms)
                </div>
                <div className="text-[11px] opacity-80">$ {backupResult.command}</div>
                {backupResult.stderr && <pre className="whitespace-pre-wrap">{backupResult.stderr}</pre>}
              </div>
            )}
          </div>
        )}

        {section === 'databases' && (
          <div className="space-y-4 max-w-4xl">
            <form onSubmit={handleCreateDb} className="flex items-center gap-2">
              <input
                value={newDbName}
                onChange={(e) => setNewDbName(e.target.value)}
                placeholder="New database name..."
                className="h-8 w-64 px-2.5 rounded text-xs font-mono bg-slate-50 dark:bg-[#11161f] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1 h-8 px-3 rounded text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Create Database
              </button>
            </form>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 dark:bg-[#11161f]">
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 px-3">Database</th>
                    <th className="py-2 px-3">Owner</th>
                    <th className="py-2 px-3">Encoding</th>
                    <th className="py-2 px-3">Size</th>
                    <th className="py-2 px-3">Active Conns</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 font-mono">
                  {databases.map((db) => (
                    <tr key={db.name} className="hover:bg-sky-500/5">
                      <td className="py-2 px-3 font-semibold text-sky-400">{db.name}</td>
                      <td className="py-2 px-3">{db.owner}</td>
                      <td className="py-2 px-3">{db.encoding}</td>
                      <td className="py-2 px-3">{db.sizePretty}</td>
                      <td className="py-2 px-3">{db.activeConnections}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
