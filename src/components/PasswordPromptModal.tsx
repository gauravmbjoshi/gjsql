import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, Loader2, X, XCircle } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const PasswordPromptModal: React.FC = () => {
  const { passwordPrompt, closePasswordPrompt, submitPasswordPrompt } = useAppStore();
  const [password, setPassword] = useState('');
  const [savePassword, setSavePassword] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (passwordPrompt) {
      setPassword('');
      setSavePassword(true);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [passwordPrompt]);

  if (!passwordPrompt) return null;

  const { connection, error } = passwordPrompt;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await submitPasswordPrompt(password, savePassword);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#11161f] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Connect to Server
            </h2>
          </div>
          <button
            type="button"
            onClick={closePasswordPrompt}
            className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            Please enter the password for user{' '}
            <span className="font-mono font-semibold text-sky-400">
              '{connection.username}'
            </span>{' '}
            to connect to{' '}
            <span className="font-semibold text-slate-900 dark:text-white">
              "{connection.name}"
            </span>{' '}
            <span className="font-mono text-slate-500">
              ({connection.host}:{connection.port})
            </span>
          </p>

          <input
            ref={inputRef}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter database password..."
            className="w-full h-9 px-3 rounded-md text-xs font-mono bg-slate-50 dark:bg-[#0b0e14] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={savePassword}
              onChange={(e) => setSavePassword(e.target.checked)}
              className="rounded border-slate-600 text-sky-500 focus:ring-sky-500"
            />
            Save Password (remember for future sessions)
          </label>

          {error && (
            <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="font-mono break-all">{error}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d1117]">
          <button
            type="button"
            onClick={closePasswordPrompt}
            className="h-8 px-3 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-50 cursor-pointer"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Connect
          </button>
        </div>
      </form>
    </div>
  );
};
