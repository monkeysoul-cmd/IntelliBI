import React, { useEffect, useRef, useState } from 'react';
import { Check, LogOut, Moon, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { databaseApi } from '../services/api';
import type { DatabaseStatusInfo } from '../types/api';
import { Button, Surface } from '../components/ui/Primitives';

export function SettingsPage() {
  const { user, settings, updateSettings, switchDataMode, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const [maxRows, setMaxRows] = useState(settings.maxRows);
  const [queryTimeoutMs, setQueryTimeoutMs] = useState(settings.queryTimeoutMs);
  const [saving, setSaving] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<DatabaseStatusInfo | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setMaxRows(settings.maxRows);
    setQueryTimeoutMs(settings.queryTimeoutMs);
  }, [settings]);

  useEffect(() => {
    let active = true;
    databaseApi
      .getStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => {
        if (active) setStatus(null);
      });
    return () => {
      active = false;
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedOk(false);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    setSaving(true);
    try {
      const sanitizedRows = Math.min(Math.max(Number(maxRows) || 250, 10), 1000);
      const sanitizedTimeout = Math.min(Math.max(Number(queryTimeoutMs) || 5000, 1000), 10000);
      setMaxRows(sanitizedRows);
      setQueryTimeoutMs(sanitizedTimeout);
      await updateSettings({ maxRows: sanitizedRows, queryTimeoutMs: sanitizedTimeout });
      setSavedOk(true);
      savedTimerRef.current = window.setTimeout(() => setSavedOk(false), 2500);
    } catch (err: unknown) {
      const serverMsg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(serverMsg || 'Failed to save query execution guardrails.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6 animate-enter">
      {/* Page Header */}
      <div className="pb-4 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
        <h1 className="text-2xl sm:text-3xl font-medium text-[#0f172a] dark:text-[#eef2f8]">
          Settings
        </h1>
        <p className="text-sm text-[#64748b] dark:text-[#6e7b91] mt-1">
          SQL execution guardrails, appearance, and account session
        </p>
      </div>

      {/* Data Source Mode */}
      <Surface className="p-6 flex flex-wrap items-center justify-between gap-4 stagger-1">
        <div>
          <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
            Workspace data source
          </h2>
          <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
            Use live fetched/uploaded real datasets or switch on the optional sample e-commerce warehouse
          </p>
        </div>

        <div
          className="inline-flex items-center p-1 rounded-lg bg-[#ebeef4] dark:bg-[#19202e] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]"
          role="tablist"
          aria-label="Workspace data mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={settings.dataMode === 'real'}
            disabled={switchingMode}
            onClick={async () => {
              setSwitchingMode(true);
              try {
                await switchDataMode('real');
              } finally {
                setSwitchingMode(false);
              }
            }}
            className={`inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium rounded-md transition-colors duration-150 cursor-pointer ${
              settings.dataMode === 'real'
                ? 'bg-white text-[#0f172a] dark:bg-[#121722] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(0,0,0,0.05)] dark:shadow-none'
                : 'text-[#64748b] dark:text-[#6e7b91] hover:text-[#0f172a] dark:hover:text-[#eef2f8]'
            }`}
          >
            <span>Real Data</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={settings.dataMode === 'demo'}
            disabled={switchingMode}
            onClick={async () => {
              setSwitchingMode(true);
              try {
                await switchDataMode('demo');
              } finally {
                setSwitchingMode(false);
              }
            }}
            className={`inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium rounded-md transition-colors duration-150 cursor-pointer ${
              settings.dataMode === 'demo'
                ? 'bg-white text-[#0f172a] dark:bg-[#121722] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(0,0,0,0.05)] dark:shadow-none'
                : 'text-[#64748b] dark:text-[#6e7b91] hover:text-[#0f172a] dark:hover:text-[#eef2f8]'
            }`}
          >
            <span>Demo Data (Optional)</span>
          </button>
        </div>
      </Surface>

      {/* Query Execution Guardrails */}
      <Surface className="p-6 space-y-4 stagger-1">
        <div>
          <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
            SQL execution guardrails
          </h2>
          <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-1">
            Enforced by SQL AST validation and PostgreSQL read-only transactions
          </p>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="setting-max-rows"
                className="block text-xs font-medium text-[#475569] dark:text-[#9aa5b8]"
              >
                Max result rows (10–1,000)
              </label>
              <input
                id="setting-max-rows"
                type="number"
                min={10}
                max={1000}
                value={maxRows}
                onChange={(e) => setMaxRows(Number(e.target.value))}
                className="w-full h-9 px-3 text-xs font-mono tabular-nums rounded-lg bg-[#f4f6f9] dark:bg-[#0b0e16] border border-[#0f172a]/[0.1] dark:border-[#eef2f8]/[0.1] text-[#0f172a] dark:text-[#eef2f8] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 transition-colors duration-150"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="setting-timeout"
                className="block text-xs font-medium text-[#475569] dark:text-[#9aa5b8]"
              >
                Statement timeout ms (1,000–10,000)
              </label>
              <input
                id="setting-timeout"
                type="number"
                min={1000}
                max={10000}
                step={500}
                value={queryTimeoutMs}
                onChange={(e) => setQueryTimeoutMs(Number(e.target.value))}
                className="w-full h-9 px-3 text-xs font-mono tabular-nums rounded-lg bg-[#f4f6f9] dark:bg-[#0b0e16] border border-[#0f172a]/[0.1] dark:border-[#eef2f8]/[0.1] text-[#0f172a] dark:text-[#eef2f8] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 transition-colors duration-150"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-[#dc2626] dark:text-[#f87171]">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3 pt-1">
            <Button type="submit" variant="primary" size="xs" disabled={saving}>
              {saving ? 'Saving...' : 'Save guardrails'}
            </Button>
            {savedOk && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#047857] dark:text-[#34d399]">
                <Check className="w-4 h-4" strokeWidth={1.5} />
                <span>Saved</span>
              </span>
            )}
          </div>
        </form>
      </Surface>

      {/* Interface Theme Appearance */}
      <Surface className="p-6 flex flex-wrap items-center justify-between gap-4 stagger-2">
        <div>
          <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
            Appearance
          </h2>
          <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
            Light and dark workspace themes
          </p>
        </div>

        <div
          className="inline-flex items-center p-1 rounded-lg bg-[#ebeef4] dark:bg-[#19202e] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]"
          role="tablist"
          aria-label="Color theme preference"
        >
          <button
            type="button"
            role="tab"
            aria-selected={theme === 'light'}
            onClick={() => setTheme('light')}
            className={`inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium rounded-md transition-colors duration-150 cursor-pointer ${
              theme === 'light'
                ? 'bg-white text-[#0f172a] shadow-[0_1px_2px_rgba(0,0,0,0.05)]'
                : 'text-[#64748b] dark:text-[#6e7b91] hover:text-[#0f172a] dark:hover:text-[#eef2f8]'
            }`}
          >
            <Sun className="w-4 h-4" strokeWidth={1.5} />
            <span>Light</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={theme === 'dark'}
            onClick={() => setTheme('dark')}
            className={`inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium rounded-md transition-colors duration-150 cursor-pointer ${
              theme === 'dark'
                ? 'bg-[#121722] text-[#eef2f8]'
                : 'text-[#64748b] dark:text-[#6e7b91] hover:text-[#0f172a] dark:hover:text-[#eef2f8]'
            }`}
          >
            <Moon className="w-4 h-4" strokeWidth={1.5} />
            <span>Dark</span>
          </button>
        </div>
      </Surface>

      {/* Engine Configuration */}
      <Surface className="p-6 space-y-3 stagger-3">
        <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
          Runtime topology
        </h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-1">
          <div>
            <dt className="text-[#64748b] dark:text-[#6e7b91]">LLM model</dt>
            <dd className="font-mono font-medium text-[#0f172a] dark:text-[#eef2f8] mt-1">
              {status?.llmProvider || 'Gemini'} ({status?.llmModel || 'gemini-2.5-flash'})
            </dd>
          </div>
          <div>
            <dt className="text-[#64748b] dark:text-[#6e7b91]">Database engine</dt>
            <dd className="font-mono font-medium text-[#0f172a] dark:text-[#eef2f8] mt-1">
              {status?.version ? `${status.version} (Embedded)` : 'PostgreSQL (Embedded)'}
            </dd>
          </div>
        </dl>
      </Surface>

      {/* Authenticated Account */}
      <Surface className="p-6 flex flex-wrap items-center justify-between gap-4 stagger-4">
        <div className="space-y-1">
          <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
            Account session
          </h2>
          <p className="text-xs text-[#475569] dark:text-[#9aa5b8]">
            {user?.name} · <span className="font-mono">{user?.email}</span>
          </p>
          <p className="text-xs text-[#64748b] dark:text-[#6e7b91]">
            {user?.role} · Signed JWT session
          </p>
        </div>

        <Button variant="secondary" size="xs" onClick={logout}>
          <LogOut className="w-4 h-4" strokeWidth={1.5} />
          <span>Sign out</span>
        </Button>
      </Surface>
    </div>
  );
}
