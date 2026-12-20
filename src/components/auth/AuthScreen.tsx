import React, { useState } from 'react';
import { ArrowRight, Lock, Mail, Terminal, User } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button, Surface } from '../ui/Primitives';
import { BrandMark } from '../layout/AppShell';

export function AuthScreen() {
  const { login, register, loginDemo, demoEnabled } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(name, email, password);
      }
    } catch (err: unknown) {
      const axiosMsg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(axiosMsg || 'Authentication failed. Check your credentials and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await loginDemo();
    } catch {
      setError('Unable to start demo analyst session.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f5f7fa] dark:bg-[#0b0d14] p-6">
      <div className="w-full max-w-sm space-y-6 animate-enter">
        <div className="text-center space-y-2">
          <div className="inline-flex justify-center">
            <BrandMark />
          </div>
          <h1 className="text-2xl font-medium text-[#111827] dark:text-[#eef0f5]">IntelliBI</h1>
          <p className="text-sm text-[#4b5565] dark:text-[#a3a9b8]">
            PostgreSQL analytics workstation
          </p>
        </div>

        <Surface className="p-6 space-y-5">
          {/* Segmented Mode Selector */}
          <div
            className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#eceff4] dark:bg-[#1a1e28] border border-[#111827]/[0.08] dark:border-[#eef0f5]/[0.08]"
            role="tablist"
            aria-label="Authentication mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`h-8 text-xs font-medium rounded-md transition-colors duration-150 cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#11141c] text-[#111827] dark:text-[#eef0f5] shadow-[0_1px_2px_rgba(0,0,0,0.05)] dark:shadow-none'
                  : 'text-[#6b7487] dark:text-[#7a8296] hover:text-[#111827] dark:hover:text-[#eef0f5]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`h-8 text-xs font-medium rounded-md transition-colors duration-150 cursor-pointer ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#11141c] text-[#111827] dark:text-[#eef0f5] shadow-[0_1px_2px_rgba(0,0,0,0.05)] dark:shadow-none'
                  : 'text-[#6b7487] dark:text-[#7a8296] hover:text-[#111827] dark:hover:text-[#eef0f5]'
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
                  className="block text-xs font-medium text-[#4b5565] dark:text-[#a3a9b8]"
                >
                  Full name
                </label>
                <div className="relative">
                  <User
                    className="w-4 h-4 text-[#6b7487] dark:text-[#7a8296] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={1.5}
                  />
                  <input
                    id="auth-name"
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Jordan Patel"
                    className="w-full h-9 pl-9 pr-3 text-sm rounded-lg bg-[#f5f7fa] dark:bg-[#0b0d14] border border-[#111827]/[0.08] dark:border-[#eef0f5]/[0.08] text-[#111827] dark:text-[#eef0f5] placeholder:text-[#6b7487] dark:placeholder:text-[#7a8296] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 dark:focus:ring-[#3b82f6]/40 transition-colors duration-150"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[#4b5565] dark:text-[#a3a9b8]"
              >
                Work email
              </label>
              <div className="relative">
                <Mail
                  className="w-4 h-4 text-[#6b7487] dark:text-[#7a8296] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="demo@intellibi.ai"
                  className="w-full h-9 pl-9 pr-3 text-sm rounded-lg bg-[#f5f7fa] dark:bg-[#0b0d14] border border-[#111827]/[0.08] dark:border-[#eef0f5]/[0.08] text-[#111827] dark:text-[#eef0f5] placeholder:text-[#6b7487] dark:placeholder:text-[#7a8296] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 dark:focus:ring-[#3b82f6]/40 transition-colors duration-150 font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[#4b5565] dark:text-[#a3a9b8]"
              >
                Password
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-[#6b7487] dark:text-[#7a8296] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Password'}
                  className="w-full h-9 pl-9 pr-3 text-sm rounded-lg bg-[#f5f7fa] dark:bg-[#0b0d14] border border-[#111827]/[0.08] dark:border-[#eef0f5]/[0.08] text-[#111827] dark:text-[#eef0f5] placeholder:text-[#6b7487] dark:placeholder:text-[#7a8296] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 dark:focus:ring-[#3b82f6]/40 transition-colors duration-150"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-[#fef2f2] dark:bg-[#e5484d]/10 border border-[#dc2626]/20 dark:border-[#e5484d]/25 text-xs text-[#dc2626] dark:text-[#e5484d]"
              >
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" size="md" className="w-full" disabled={submitting}>
              <span>{submitting ? 'Authenticating...' : mode === 'login' ? 'Sign in' : 'Create account'}</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </Button>
          </form>

          {demoEnabled && (
            <div className="pt-4 border-t border-[#111827]/[0.08] dark:border-[#eef0f5]/[0.08] space-y-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={handleDemo}
                disabled={submitting}
              >
                <Terminal className="w-4 h-4 text-[#6b7487] dark:text-[#7a8296]" strokeWidth={1.5} />
                <span>Open demo workspace</span>
              </Button>
              <p className="text-[11px] text-center text-[#6b7487] dark:text-[#7a8296] font-mono">
                demo@intellibi.ai · DemoPass123!
              </p>
            </div>
          )}
        </Surface>
      </div>
    </div>
  );
}
