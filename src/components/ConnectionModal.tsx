import React, { useState } from 'react';
import { CheckCircle2, Link2, Loader2, Shield, X, XCircle, Zap } from 'lucide-react';
import { api } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import type { ConnectionProfile, EnvironmentTag, SslMode, TestConnectionResult } from '../types/pg';

const DEFAULT_PROFILE: ConnectionProfile = {
  id: '',
  name: 'Local PostgreSQL',
  group: 'Default',
  host: '127.0.0.1',
  port: 5432,
  database: 'postgres',
  username: 'postgres',
  password: '',
  sslMode: 'prefer',
  environment: 'local',
  readOnly: false,
  connectTimeoutSecs: 10,
  sshTunnel: null,
  color: null,
};

export const ConnectionModal: React.FC = () => {
  const {
    showConnectionModal,
    editingConnection,
    closeConnectionModal,
    saveConnection,
    connectToServer,
  } = useAppStore();

  const [form, setForm] = useState<ConnectionProfile>(
    editingConnection ? { ...editingConnection } : { ...DEFAULT_PROFILE }
  );
  const [uriInput, setUriInput] = useState('');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  React.useEffect(() => {
    if (showConnectionModal) {
      setForm(editingConnection ? { ...editingConnection } : { ...DEFAULT_PROFILE });
      setUriInput('');
      setTestResult(null);
      setErrorMsg(null);
    }
  }, [showConnectionModal, editingConnection]);

  if (!showConnectionModal) return null;

  const handleParseUri = async () => {
    if (!uriInput.trim()) return;
    setErrorMsg(null);
    try {
      const parsed = await api.parseUri(uriInput.trim());
      setForm((prev) => ({
        ...prev,
        host: parsed.host,
        port: parsed.port,
        database: parsed.database,
        username: parsed.username,
        password: parsed.password,
        sslMode: parsed.sslMode,
        name: prev.name === 'Local PostgreSQL' ? parsed.name : prev.name,
      }));
    } catch (e) {
      setErrorMsg((e as Error).message);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setErrorMsg(null);
    setTestResult(null);
    try {
      const res = await api.testConnection(form);
      setTestResult(res);
    } catch (e) {
      setErrorMsg((e as Error).message);
    } finally {
      setTesting(false);
    }
  };

  const handleSaveAndConnect = async (connectNow: boolean) => {
    if (!form.name.trim() || !form.host.trim()) {
      setErrorMsg('Connection name and host are required.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const saved = await saveConnection(form);
      closeConnectionModal();
      if (connectNow) {
        await connectToServer(saved.id, saved.database);
      }
    } catch (e) {
      setErrorMsg((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const envs: { id: EnvironmentTag; label: string; color: string }[] = [
    { id: 'local', label: 'Local', color: 'bg-sky-500' },
    { id: 'development', label: 'Dev', color: 'bg-emerald-500' },
    { id: 'staging', label: 'Stage', color: 'bg-amber-500' },
    { id: 'production', label: 'Prod', color: 'bg-rose-500' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#11161f] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {editingConnection ? 'Edit PostgreSQL Connection' : 'New PostgreSQL Connection'}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Connect directly via native Rust async TCP / TLS
            </p>
          </div>
          <button
            onClick={closeConnectionModal}
            className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Quick URI Import */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={uriInput}
                onChange={(e) => setUriInput(e.target.value)}
                placeholder="Paste postgres://user:pass@host:5432/dbname?sslmode=require"
                className="w-full h-8 pl-8 pr-3 rounded-md text-xs font-mono bg-slate-100 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
            <button
              type="button"
              onClick={handleParseUri}
              className="h-8 px-3 rounded-md text-xs font-medium bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Parse URI
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Connection Name
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full h-8 px-2.5 rounded-md text-xs bg-slate-50 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Server Group
              </label>
              <input
                type="text"
                value={form.group}
                onChange={(e) => setForm({ ...form, group: e.target.value })}
                className="w-full h-8 px-2.5 rounded-md text-xs bg-slate-50 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Host / Socket
              </label>
              <input
                type="text"
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
                className="w-full h-8 px-2.5 rounded-md text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Port
              </label>
              <input
                type="number"
                value={form.port}
                onChange={(e) => setForm({ ...form, port: Number(e.target.value) || 5432 })}
                className="w-full h-8 px-2.5 rounded-md text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Maintenance DB
              </label>
              <input
                type="text"
                value={form.database}
                onChange={(e) => setForm({ ...form, database: e.target.value })}
                className="w-full h-8 px-2.5 rounded-md text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Username
              </label>
              <input
                type="text"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="w-full h-8 px-2.5 rounded-md text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Password
              </label>
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="(optional for trust)"
                className="w-full h-8 px-2.5 rounded-md text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                SSL Mode
              </label>
              <select
                value={form.sslMode}
                onChange={(e) => setForm({ ...form, sslMode: e.target.value as SslMode })}
                className="w-full h-8 px-2.5 rounded-md text-xs bg-slate-50 dark:bg-[#0b0e14] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
              >
                <option value="prefer">Prefer (TLS with fallback)</option>
                <option value="require">Require TLS</option>
                <option value="disable">Disable SSL</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Environment Tag
              </label>
              <div className="grid grid-cols-4 gap-1">
                {envs.map((env) => (
                  <button
                    key={env.id}
                    type="button"
                    onClick={() => setForm({ ...form, environment: env.id })}
                    className={`h-8 rounded-md text-[11px] font-medium border flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      form.environment === env.id
                        ? 'border-sky-500 bg-sky-500/15 text-sky-400'
                        : 'border-slate-200 dark:border-slate-700/80 text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${env.color}`} />
                    {env.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b0e14] cursor-pointer">
            <input
              type="checkbox"
              checked={form.readOnly}
              onChange={(e) => setForm({ ...form, readOnly: e.target.checked })}
              className="rounded border-slate-600 text-sky-500 focus:ring-sky-500"
            />
            <Shield className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                Enable Read-Only Safety Mode
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Blocks INSERT, UPDATE, DELETE, DROP, TRUNCATE, and inline edits on this server
              </div>
            </div>
          </label>

          {testResult && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-medium">
                  Connected in {testResult.latencyMs} ms ({testResult.currentUser}@
                  {testResult.currentDatabase})
                </div>
                <div className="text-[11px] opacity-80 font-mono truncate max-w-md">
                  {testResult.serverVersion}
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="font-mono break-all">{errorMsg}</div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1117]">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 text-amber-400" />}
            Test Connection
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSaveAndConnect(false)}
              disabled={saving}
              className="h-8 px-3 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              Save Only
            </button>
            <button
              type="button"
              onClick={() => handleSaveAndConnect(true)}
              disabled={saving}
              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-50 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save & Connect
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
