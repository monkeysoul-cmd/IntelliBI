import React, { useEffect, useRef, useState } from 'react';
import { Check, LogOut, Moon, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { databaseApi } from '../services/api';
import type { DatabaseStatusInfo } from '../types/api';
import { Button, Surface } from '../components/ui/Primitives';

export function SettingsPage() {
  const { user, settings, updateSettings, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const [maxRows, setMaxRows] = useState(settings.maxRows);
  const [queryTimeoutMs, setQueryTimeoutMs] = useState(settings.queryTimeoutMs);
  const [saving, setSaving] = useState(false);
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
      <div className="pb-4 border-b border-[#111827]/[0.08] dark:border-[#eef0f5]/[0.08]">
        <h1 className="text-2xl sm:text-3xl font-medium text-[#111827] dark:text-[#eef0f5]">
          Settings
        </h1>
        <p className="text-sm text-[#6b7487] dark:text-[#7a8296] mt-1">
          SQL execution guardrails, appearance, and account session
        </p>
      </div>

      {/* Query Execution Guardrails */}
      <Surface className="p-6 space-y-4 stagger-1">
        <div>
          <h2 className="text-base font-medium text-[#111827] dark:text-[#eef0f5]">
            SQL execution guardrails
          </h2>
          <p className="text-xs text-[#6b7487] dark:text-[#7a8296] mt-1">
            Enforced by SQL AST validation and PostgreSQL read-only transactions
          </p>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="setting-max-rows"
                className="block text-xs font-medium text-[#4b5565] dark:text-[#a3a9b8]"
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
                className="w-full h-9 px-3 text-xs font-mono tabular-nums rounded-lg bg-[#f5f7fa] dark:bg-[#0b0d14] border border-[#111827]/[0.1] dark:border-[#eef0f5]/[0.1] text-[#111827] dark:text-[#eef0f5] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 transition-colors duration-150"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="setting-timeout"
                className="block text-xs font-medium text-[#4b5565] dark:text-[#a3a9b8]"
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
                className="w-full h-9 px-3 text-xs font-mono tabular-nums rounded-lg bg-[#f5f7fa] dark:bg-[#0b0d14] border border-[#111827]/[0.1] dark:border-[#eef0f5]/[0.1] text-[#111827] dark:text-[#eef0f5] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 transition-colors duration-150"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-[#dc2626] dark:text-[#e5484d]">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3 pt-1">
            <Button type="submit" variant="primary" size="xs" disabled={saving}>
              {saving ? 'Saving...' : 'Save guardrails'}
            </Button>
            {savedOk && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#16a34a] dark:text-[#4cc38a]">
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
          <h2 className="text-base font-medium text-[#111827] dark:text-[#eef0f5]">
            Appearance
          </h2>
          <p className="text-xs text-[#6b7487] dark:text-[#7a8296] mt-0.5">
            Light and dark workspace themes
          </p>
        </div>

        <div
          className="inline-flex items-center p-1 rounded-lg bg-[#eceff4] dark:bg-[#1a1e28] border border-[#111827]/[0.08] dark:border-[#eef0f5]/[0.08]"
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
                ? 'bg-white text-[#111827] shadow-[0_1px_2px_rgba(0,0,0,0.05)]'
                : 'text-[#6b7487] dark:text-[#7a8296] hover:text-[#111827] dark:hover:text-[#eef0f5]'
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
                ? 'bg-[#11141c] text-[#eef0f5]'
                : 'text-[#6b7487] dark:text-[#7a8296] hover:text-[#111827] dark:hover:text-[#eef0f5]'
            }`}
          >
            <Moon className="w-4 h-4" strokeWidth={1.5} />
            <span>Dark</span>
          </button>
        </div>
      </Surface>

      {/* Engine Configuration */}
      <Surface className="p-6 space-y-3 stagger-3">
        <h2 className="text-base font-medium text-[#111827] dark:text-[#eef0f5]">
          Runtime topology
        </h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-1">
          <div>
            <dt className="text-[#6b7487] dark:text-[#7a8296]">LLM model</dt>
            <dd className="font-mono font-medium text-[#111827] dark:text-[#eef0f5] mt-1">
              {status?.llmProvider || 'Gemini'} ({status?.llmModel || 'gemini-4-hydrogen'})
            </dd>
          </div>
          <div>
            <dt className="text-[#6b7487] dark:text-[#7a8296]">Database engine</dt>
            <dd className="font-mono font-medium text-[#111827] dark:text-[#eef0f5] mt-1">
              {status?.version ? `${status.version} (Embedded)` : 'PostgreSQL (Embedded)'}
            </dd>
          </div>
        </dl>
      </Surface>

      {/* Authenticated Account */}
      <Surface className="p-6 flex flex-wrap items-center justify-between gap-4 stagger-4">
        <div className="space-y-1">
          <h2 className="text-base font-medium text-[#111827] dark:text-[#eef0f5]">
            Account session
          </h2>
          <p className="text-xs text-[#4b5565] dark:text-[#a3a9b8]">
            {user?.name} · <span className="font-mono">{user?.email}</span>
          </p>
          <p className="text-xs text-[#6b7487] dark:text-[#7a8296]">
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
