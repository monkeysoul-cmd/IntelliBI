import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  Terminal,
  User,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { authApi } from '../../services/api';
import type { AuthPreviewInfo } from '../../types/api';
import { Badge, Button, Surface } from '../ui/Primitives';
import { BrandMark } from '../layout/AppShell';

function extractAuthError(err: unknown, fallback: string): string {
  const axiosMsg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
  if (axiosMsg) return axiosMsg;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function AuthScreen({ initialMode = 'login' }: { initialMode?: 'login' | 'register' }) {
  const navigate = useNavigate();
  const {
    login,
    register,
    resendConfirmation,
    loginDemo,
    demoEnabled,
    supabaseEnabled,
    authNotice,
    clearAuthNotice,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState<AuthPreviewInfo | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    let active = true;
    authApi
      .preview()
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch(() => {
        if (active) setPreview(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const passwordStrength = useMemo(() => {
    if (!password) return { score: 0, label: 'Minimum 8 characters' };
    let score = 0;
    if (password.length >= 8) score++;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
    if (/\d/.test(password) || /[^a-zA-Z0-9]/.test(password)) score++;
    const label =
      password.length < 8
        ? `${8 - password.length} more characters required`
        : score >= 3
          ? 'Strong password'
          : score === 2
            ? 'Good password'
            : 'Meets minimum length';
    return { score, label };
  }, [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        const res = await register(name, email, password);
        if (res.needsEmailConfirmation) {
          setPendingConfirmEmail(res.email ?? email.trim());
          setPassword('');
          setMode('login');
          navigate('/login', { replace: true });
        }
      }
    } catch (err: unknown) {
      setError(extractAuthError(err, 'Authentication failed. Check your credentials and try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!pendingConfirmEmail) return;
    setError(null);
    setSubmitting(true);
    try {
      await resendConfirmation(pendingConfirmEmail);
    } catch (err: unknown) {
      setError(extractAuthError(err, 'Unable to resend confirmation email.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await loginDemo();
    } catch (err: unknown) {
      setError(extractAuthError(err, 'Unable to start demo analyst session.'));
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError(null);
    clearAuthNotice();
    navigate(nextMode === 'login' ? '/login' : '/signup', { replace: true });
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#f4f6f9] dark:bg-[#0b0e16] text-[#0f172a] dark:text-[#eef2f8]">
      {/* Left Architectural Showcase Column */}
      <aside className="hidden lg:flex lg:col-span-6 flex-col justify-between bg-[#07090e] text-[#eef2f8] p-10 xl:p-14 border-r border-[#eef2f8]/[0.08] bg-architectural-grid">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#eef2f8] text-[#07090e] flex items-center justify-center shrink-0">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <rect x="1.75" y="7.5" width="2.5" height="4.5" rx="0.75" fill="currentColor" opacity="0.55" />
                <rect x="5.75" y="4.5" width="2.5" height="7.5" rx="0.75" fill="currentColor" opacity="0.8" />
                <rect x="9.75" y="2" width="2.5" height="10" rx="0.75" fill="#3b82f6" />
              </svg>
            </div>
            <span className="text-base font-medium tracking-tight">IntelliBI</span>
          </div>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono bg-[#121722] border border-[#eef2f8]/[0.08] text-[#9aa5b8]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#34d399]" />
            <span>Read-only SQL AST</span>
          </span>
        </div>

        <div className="space-y-8 max-w-lg my-auto py-8">
          <div className="space-y-3">
            <h2 className="text-3xl xl:text-4xl font-medium tracking-[-0.025em] leading-[1.15] text-[#eef2f8]">
              Ask your PostgreSQL database anything in plain English
            </h2>
            <p className="text-sm text-[#9aa5b8] leading-relaxed">
              Questions compile through a 9-node verification graph with schema inspection, AST validation, isolated read-only execution, and deterministic chart selection.
            </p>
          </div>

          {/* Live Runtime Telemetry Card */}
          <div className="rounded-xl bg-[#121722] border border-[#eef2f8]/[0.1] shadow-[0_16px_40px_-16px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.06)] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-[#0b0e16] border-b border-[#eef2f8]/[0.08] text-xs font-mono">
              <div className="flex items-center gap-2 text-[#9aa5b8]">
                <Terminal className="w-3.5 h-3.5 text-[#3b82f6]" strokeWidth={1.5} />
                <span className="text-[#eef2f8]">Live runtime telemetry</span>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[#34d399]">
                <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{preview?.connected ? 'Connected' : 'Checking'}</span>
              </span>
            </div>

            <div className="p-4 space-y-4">
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="text-[11px] font-mono text-[#6e7b91] block">
                    Database engine
                  </span>
                  <span className="text-sm font-medium font-mono text-[#eef2f8] mt-0.5 block">
                    {preview ? preview.version : 'Connecting...'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] font-mono text-[#6e7b91] block">
                    Gemini AI model
                  </span>
                  <span className="text-sm font-medium font-mono text-[#34d399] mt-0.5 block">
                    {preview ? preview.llmModel : 'Checking...'}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-[#eef2f8]/[0.08] space-y-2">
                <span className="text-[11px] font-mono text-[#6e7b91] block">
                  Live data connectors & CSV analytics
                </span>
                {(preview?.liveConnectors ?? []).length > 0 ? (
                  (preview?.liveConnectors ?? []).map((conn) => (
                    <div key={conn.id} className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-[#eef2f8] truncate">{conn.name}</span>
                      <span className="font-mono text-[11px] text-[#9aa5b8] shrink-0">
                        {conn.sourceLabel}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-[#9aa5b8]">
                    Upload your own CSV, fetch live public market feeds, or enable optional demo data after signing in.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs font-mono text-[#6e7b91]">
          <span>9-Node StateGraph</span>
          <span>Embedded PostgreSQL · Rollback Guard</span>
        </div>
      </aside>

      {/* Right Authentication Form Column */}
      <main className="lg:col-span-6 flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <div className="flex lg:hidden items-center gap-2.5">
            <BrandMark />
            <span className="text-base font-medium tracking-tight">IntelliBI</span>
          </div>
          <div className="hidden lg:block" />

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            className="h-8 px-3 inline-flex items-center gap-2 rounded-lg border border-[#0f172a]/[0.09] dark:border-[#eef2f8]/[0.09] bg-white dark:bg-[#121722] text-xs font-medium text-[#475569] dark:text-[#9aa5b8] hover:text-[#0f172a] dark:hover:text-[#eef2f8] hover:bg-[#ebeef4] dark:hover:bg-[#19202e] transition-colors duration-150 cursor-pointer"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Dark</span>
              </>
            )}
          </button>
        </div>

        <div className="w-full max-w-md mx-auto my-auto py-8 space-y-6 animate-enter">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Badge variant="blue" dot>
                PostgreSQL Workstation
              </Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-medium text-[#0f172a] dark:text-[#eef2f8] pt-1">
              {mode === 'login' ? 'Sign in to IntelliBI' : 'Create analyst account'}
            </h1>
            <p className="text-sm text-[#475569] dark:text-[#9aa5b8]">
              {mode === 'login'
                ? 'Enter your workspace credentials to access live analytics'
                : 'Provision a dedicated account with isolated query history and reports'}
            </p>
          </div>

          <Surface variant="elevated" className="p-6 sm:p-7 space-y-5">
            {/* Segmented Mode Selector */}
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#ebeef4] dark:bg-[#19202e] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]"
              role="tablist"
              aria-label="Authentication mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`h-8 text-xs font-medium rounded-md transition-colors duration-150 cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#121722] text-[#0f172a] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:shadow-none'
                    : 'text-[#64748b] dark:text-[#6e7b91] hover:text-[#0f172a] dark:hover:text-[#eef2f8]'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => switchMode('register')}
                className={`h-8 text-xs font-medium rounded-md transition-colors duration-150 cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white dark:bg-[#121722] text-[#0f172a] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(15,23,42,0.06)] dark:shadow-none'
                    : 'text-[#64748b] dark:text-[#6e7b91] hover:text-[#0f172a] dark:hover:text-[#eef2f8]'
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-medium text-[#475569] dark:text-[#9aa5b8]"
                  >
                    Full name
                  </label>
                  <div className="relative">
                    <User
                      className="w-4 h-4 text-[#64748b] dark:text-[#6e7b91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      strokeWidth={1.5}
                    />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={100}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Jordan Patel"
                      className="w-full h-10 pl-9 pr-3 text-sm rounded-lg bg-[#f4f6f9] dark:bg-[#0b0e16] border border-[#0f172a]/[0.1] dark:border-[#eef2f8]/[0.1] text-[#0f172a] dark:text-[#eef2f8] placeholder:text-[#64748b] dark:placeholder:text-[#6e7b91] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 dark:focus:ring-[#3b82f6]/40 transition-colors duration-150"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-[#475569] dark:text-[#9aa5b8]"
                >
                  Work email
                </label>
                <div className="relative">
                  <Mail
                    className="w-4 h-4 text-[#64748b] dark:text-[#6e7b91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={1.5}
                  />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    maxLength={150}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="analyst@company.com"
                    className="w-full h-10 pl-9 pr-3 text-sm rounded-lg bg-[#f4f6f9] dark:bg-[#0b0e16] border border-[#0f172a]/[0.1] dark:border-[#eef2f8]/[0.1] text-[#0f172a] dark:text-[#eef2f8] placeholder:text-[#64748b] dark:placeholder:text-[#6e7b91] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 dark:focus:ring-[#3b82f6]/40 transition-colors duration-150 font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-[#475569] dark:text-[#9aa5b8]"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="w-4 h-4 text-[#64748b] dark:text-[#6e7b91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={1.5}
                  />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Password'}
                    className="w-full h-10 pl-9 pr-10 text-sm rounded-lg bg-[#f4f6f9] dark:bg-[#0b0e16] border border-[#0f172a]/[0.1] dark:border-[#eef2f8]/[0.1] text-[#0f172a] dark:text-[#eef2f8] placeholder:text-[#64748b] dark:placeholder:text-[#6e7b91] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 dark:focus:ring-[#3b82f6]/40 transition-colors duration-150"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#64748b] hover:text-[#0f172a] dark:text-[#6e7b91] dark:hover:text-[#eef2f8] transition-colors duration-150 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                    ) : (
                      <Eye className="w-4 h-4" strokeWidth={1.5} />
                    )}
                  </button>
                </div>

                {mode === 'register' && (
                  <div className="pt-1 space-y-1.5">
                    <div className="grid grid-cols-3 gap-1.5">
                      {[1, 2, 3].map((step) => (
                        <div
                          key={step}
                          className={`h-1 rounded-full transition-colors duration-200 ${
                            passwordStrength.score >= step
                              ? passwordStrength.score === 3
                                ? 'bg-[#047857] dark:bg-[#34d399]'
                                : 'bg-[#2563eb] dark:bg-[#3b82f6]'
                              : 'bg-[#ebeef4] dark:bg-[#19202e]'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#64748b] dark:text-[#6e7b91]">
                      <span>{passwordStrength.label}</span>
                      {password.length >= 8 && (
                        <span className="inline-flex items-center gap-1 text-[#047857] dark:text-[#34d399]">
                          <Check className="w-3 h-3" strokeWidth={2} />
                          <span>8+ chars</span>
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {authNotice && (
                <div
                  role="status"
                  className="p-3 rounded-lg bg-[#ecfdf5] dark:bg-[#34d399]/10 border border-[#047857]/20 dark:border-[#34d399]/25 text-xs text-[#047857] dark:text-[#34d399] space-y-2"
                >
                  <p>{authNotice}</p>
                  {pendingConfirmEmail && (
                    <button
                      type="button"
                      onClick={handleResend}
                      disabled={submitting}
                      className="underline underline-offset-2 font-medium cursor-pointer hover:opacity-80 disabled:opacity-50"
                    >
                      Resend confirmation email
                    </button>
                  )}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-[#fef2f2] dark:bg-[#e5484d]/10 border border-[#dc2626]/20 dark:border-[#e5484d]/25 text-xs text-[#dc2626] dark:text-[#f87171]"
                >
                  {error}
                </div>
              )}

              <Button type="submit" variant="accent" size="lg" className="w-full" disabled={submitting}>
                <span>
                  {submitting
                    ? 'Authenticating...'
                    : mode === 'login'
                      ? 'Sign in'
                      : 'Create account'}
                </span>
                <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
              </Button>
            </form>

            {demoEnabled && (
              <div className="pt-4 border-t border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] space-y-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={handleDemo}
                  disabled={submitting}
                >
                  <Terminal className="w-4 h-4 text-[#64748b] dark:text-[#6e7b91]" strokeWidth={1.5} />
                  <span>Open demo workspace</span>
                </Button>
                <p className="text-[11px] text-center text-[#64748b] dark:text-[#6e7b91] font-mono">
                  demo@intellibi.ai · DemoPass123!
                </p>
              </div>
            )}
          </Surface>
        </div>

        <div className="text-center lg:text-right text-[11px] font-mono text-[#64748b] dark:text-[#6e7b91]">
          {supabaseEnabled
            ? 'Supabase Auth · Protected routes · Per-user SQL limits'
            : 'Signed HS256 sessions · Per-user SQL limits'}
        </div>
      </main>
    </div>
  );
}
