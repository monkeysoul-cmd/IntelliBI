import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bot,
  Database,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { databaseApi } from '../../services/api';
import type { DatabaseStatusInfo } from '../../types/api';
import { Keycap } from '../ui/Primitives';
import { cn } from '../../utils/cn';

const PRIMARY_NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/analyst', label: 'AI Analyst', icon: Bot },
  { to: '/dashboards', label: 'Dashboards', icon: BarChart3 },
];

const SYSTEM_NAV_ITEMS = [
  { to: '/data-sources', label: 'Data sources', icon: Database },
  { to: '/history', label: 'Query history', icon: History },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function BrandMark() {
  return (
    <div className="w-7 h-7 rounded-lg bg-[#0f172a] dark:bg-[#eef2f8] text-white dark:text-[#07090e] flex items-center justify-center shrink-0 shadow-[0_1px_2px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.12)] dark:shadow-none">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <rect x="1.75" y="7.5" width="2.5" height="4.5" rx="0.75" fill="currentColor" opacity="0.55" />
        <rect x="5.75" y="4.5" width="2.5" height="7.5" rx="0.75" fill="currentColor" opacity="0.8" />
        <rect
          x="9.75"
          y="2"
          width="2.5"
          height="10"
          rx="0.75"
          className="fill-[#2563eb] dark:fill-[#3b82f6]"
        />
      </svg>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, settings, switchDataMode, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickAsk, setQuickAsk] = useState('');
  const [dbStatus, setDbStatus] = useState<DatabaseStatusInfo | null>(null);
  const [switchingMode, setSwitchingMode] = useState(false);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
      if (e.key === 'Escape' && mobileOpen) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen]);

  useEffect(() => {
    let active = true;
    databaseApi
      .getStatus()
      .then((res) => {
        if (active) setDbStatus(res);
      })
      .catch(() => {
        if (active) setDbStatus(null);
      });
    return () => {
      active = false;
    };
  }, [settings.dataMode]);

  const handleToggleDataMode = async () => {
    if (switchingMode) return;
    setSwitchingMode(true);
    try {
      await switchDataMode(settings.dataMode === 'real' ? 'demo' : 'real');
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleQuickSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickAsk.trim();
    if (!q) return;
    setQuickAsk('');
    navigate(`/analyst?q=${encodeURIComponent(q)}`);
  };

  const initials = (user?.name || 'IB')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderNavLink = (item: (typeof PRIMARY_NAV_ITEMS)[number]) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.to === '/'}
        className={({ isActive }) =>
          cn(
            'relative flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-sm transition-[background-color,color,border-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer border',
            isActive
              ? 'bg-[#ebeef4] border-[#0f172a]/[0.06] text-[#0f172a] font-medium dark:bg-[#19202e] dark:border-[#eef2f8]/[0.08] dark:text-[#eef2f8] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-0.5 before:rounded-full before:bg-[#2563eb] dark:before:bg-[#3b82f6]'
              : 'border-transparent text-[#475569] hover:text-[#0f172a] hover:bg-[#ebeef4]/70 dark:text-[#9aa5b8] dark:hover:text-[#eef2f8] dark:hover:bg-[#19202e]/60 font-normal'
          )
        }
      >
        {({ isActive }) => (
          <>
            <span className="w-4 h-4 flex items-center justify-center shrink-0">
              <Icon
                className={cn(
                  'w-4 h-4 transition-colors duration-150',
                  isActive
                    ? 'text-[#0f172a] dark:text-[#eef2f8]'
                    : 'text-[#64748b] dark:text-[#6e7b91]'
                )}
                strokeWidth={1.5}
              />
            </span>
            <span className="truncate">{item.label}</span>
          </>
        )}
      </NavLink>
    );
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white dark:bg-[#07090e] select-none">
      {/* Brand header */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] shrink-0">
        <NavLink to="/" className="flex items-center gap-2.5 text-[#0f172a] dark:text-[#eef2f8]">
          <BrandMark />
          <span className="text-base font-medium tracking-tight text-[#0f172a] dark:text-[#eef2f8]">
            IntelliBI
          </span>
        </NavLink>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-[#64748b] hover:text-[#0f172a] hover:bg-[#ebeef4] dark:text-[#6e7b91] dark:hover:text-[#eef2f8] dark:hover:bg-[#19202e] transition-colors duration-150 cursor-pointer"
        >
          <X className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      {/* Navigation links */}
      <nav className="flex-1 px-3 py-4 overflow-y-auto" aria-label="Main navigation">
        <div className="px-2.5 mb-2 text-xs font-normal text-[#64748b] dark:text-[#6e7b91]">
          Workspace
        </div>
        <div className="space-y-1">{PRIMARY_NAV_ITEMS.map(renderNavLink)}</div>

        <div className="px-2.5 mt-6 mb-2 text-xs font-normal text-[#64748b] dark:text-[#6e7b91]">
          Governance
        </div>
        <div className="space-y-1">{SYSTEM_NAV_ITEMS.map(renderNavLink)}</div>
      </nav>

      {/* User Profile Footer */}
      <div className="p-3 border-t border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] shrink-0">
        <div className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-[#f4f6f9] dark:bg-[#121722] border border-[#0f172a]/[0.06] dark:border-[#eef2f8]/[0.06]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#19202e] text-[#0f172a] dark:text-[#eef2f8] text-xs font-medium flex items-center justify-center shrink-0 border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#0f172a] dark:text-[#eef2f8] truncate">
                {user?.name || 'Analyst'}
              </p>
              <p className="text-[11px] text-[#64748b] dark:text-[#6e7b91] truncate font-mono">
                {user?.role || 'Analyst'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out of IntelliBI"
            className="p-2 rounded-md text-[#64748b] hover:text-[#0f172a] hover:bg-white dark:text-[#6e7b91] dark:hover:text-[#eef2f8] dark:hover:bg-[#19202e] transition-colors duration-150 cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#f4f6f9] dark:bg-[#0b0e16] text-[#0f172a] dark:text-[#eef2f8]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] sticky top-0 h-screen z-20">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px] animate-backdrop"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] border-r border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] h-full z-10 shadow-xl animate-drawer-in">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header className="h-14 sticky top-0 z-30 bg-[#f4f6f9]/95 dark:bg-[#0b0e16]/95 backdrop-blur-sm border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 min-w-0 max-w-md">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded-lg text-[#475569] dark:text-[#9aa5b8] hover:bg-[#ebeef4] dark:hover:bg-[#19202e] transition-colors duration-150 cursor-pointer"
            >
              <Menu className="w-4 h-4" strokeWidth={1.5} />
            </button>

            <form onSubmit={handleQuickSearchSubmit} className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-[#64748b] dark:text-[#6e7b91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={quickAsk}
                onChange={(e) => setQuickAsk(e.target.value)}
                placeholder="Ask a question"
                aria-label="Quick natural language analytics query"
                className="w-full h-9 pl-9 pr-12 text-xs rounded-lg bg-white dark:bg-[#121722] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] text-[#0f172a] dark:text-[#eef2f8] placeholder:text-[#64748b] dark:placeholder:text-[#6e7b91] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 dark:focus:ring-[#3b82f6]/40 transition-colors duration-150"
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none hidden sm:flex items-center">
                <Keycap>⌘K</Keycap>
              </div>
            </form>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleDataMode}
              disabled={switchingMode}
              title="Toggle between Real Data and optional Demo Data"
              className={cn(
                'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-mono border transition-colors duration-150 cursor-pointer disabled:opacity-60',
                settings.dataMode === 'real'
                  ? 'border-[#2563eb]/30 bg-[#2563eb]/10 text-[#2563eb] dark:border-[#3b82f6]/35 dark:bg-[#3b82f6]/15 dark:text-[#60a5fa]'
                  : 'border-[#d97706]/30 bg-[#d97706]/10 text-[#b45309] dark:border-[#fbbf24]/30 dark:bg-[#fbbf24]/10 dark:text-[#fbbf24]'
              )}
            >
              <span
                className={cn(
                  'w-1.5 h-1.5 rounded-full shrink-0',
                  settings.dataMode === 'real'
                    ? 'bg-[#2563eb] dark:bg-[#3b82f6]'
                    : 'bg-[#d97706] dark:bg-[#fbbf24]'
                )}
              />
              <span>{settings.dataMode === 'real' ? 'Real Data' : 'Demo Data'}</span>
            </button>

            <NavLink
              to="/data-sources"
              className="hidden sm:inline-flex items-center gap-2 h-8 px-3 rounded-lg text-xs font-mono border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] bg-white dark:bg-[#121722] text-[#475569] dark:text-[#9aa5b8] hover:text-[#0f172a] dark:hover:text-[#eef2f8] hover:border-[#0f172a]/[0.16] dark:hover:border-[#eef2f8]/[0.16] transition-colors duration-150"
            >
              <span
                className={cn(
                  'inline-flex w-1.5 h-1.5 rounded-full shrink-0',
                  dbStatus?.connected ? 'bg-[#047857] dark:bg-[#34d399]' : 'bg-[#d97706]'
                )}
              />
              <span>{dbStatus?.version || 'PostgreSQL'}</span>
              <span className="text-[#64748b] dark:text-[#6e7b91]" aria-hidden="true">
                ·
              </span>
              <span
                className={
                  dbStatus?.connected
                    ? 'text-[#047857] dark:text-[#34d399]'
                    : 'text-[#64748b] dark:text-[#6e7b91]'
                }
              >
                {dbStatus?.connected ? `${dbStatus.latencyMs}ms` : 'Connecting'}
              </span>
            </NavLink>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] bg-white dark:bg-[#121722] text-[#475569] dark:text-[#9aa5b8] hover:text-[#0f172a] dark:hover:text-[#eef2f8] hover:bg-[#ebeef4] dark:hover:bg-[#19202e] transition-colors duration-150 cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" strokeWidth={1.5} />
              ) : (
                <Moon className="w-4 h-4" strokeWidth={1.5} />
              )}
            </button>
          </div>
        </header>

        {/* Page Content Viewport */}
        <main className="flex-1 p-6 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
