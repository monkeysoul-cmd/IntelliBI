import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi, getAuthToken, setAuthToken } from '../services/api';
import { isSupabaseConfigured, supabase } from '../utils/supabase';
import type { DataMode, UserProfile, WorkspaceSettings } from '../types/api';

export interface RegisterResult {
  needsEmailConfirmation: boolean;
  email?: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  settings: WorkspaceSettings;
  loading: boolean;
  isSignedOut: boolean;
  demoEnabled: boolean;
  supabaseEnabled: boolean;
  authNotice: string | null;
  clearAuthNotice: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<RegisterResult>;
  resendConfirmation: (email: string) => Promise<void>;
  loginDemo: () => Promise<void>;
  logout: () => void;
  updateSettings: (settings: Partial<WorkspaceSettings>) => Promise<void>;
  switchDataMode: (dataMode: DataMode) => Promise<void>;
}

const DEFAULT_SETTINGS: WorkspaceSettings = {
  maxRows: 250,
  queryTimeoutMs: 5000,
  dataMode: 'real',
};

function formatSupabaseAuthError(error: { code?: string; message?: string }): string {
  const code = error.code ?? '';
  const msg = error.message ?? '';
  if (code === 'over_email_send_rate_limit' || /email rate limit exceeded/i.test(msg)) {
    return 'Supabase built-in email limit (2 emails/hour) reached. Disable "Confirm email" in Supabase Dashboard → Authentication → Providers → Email (or configure Custom SMTP), or use "Open demo workspace" below.';
  }
  return msg || 'Authentication failed. Please try again.';
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<WorkspaceSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [isSignedOut, setIsSignedOut] = useState(false);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [supabaseEnabled, setSupabaseEnabled] = useState(isSupabaseConfigured);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const hydrateFromBackend = useCallback(async (accessToken: string) => {
    setAuthToken(accessToken);
    const res = await authApi.me();
    setUser(res.user);
    setSettings(res.settings);
    setIsSignedOut(false);
  }, []);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const modeRes = await authApi
        .mode()
        .catch(() => ({ demoEnabled: false, supabaseEnabled: isSupabaseConfigured }));
      setDemoEnabled(modeRes.demoEnabled);
      const useSupabase = Boolean(modeRes.supabaseEnabled && isSupabaseConfigured && supabase);
      setSupabaseEnabled(useSupabase);

      if (useSupabase && supabase) {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token) {
          await hydrateFromBackend(data.session.access_token);
          return;
        }
      }

      const existingToken = getAuthToken();
      if (existingToken) {
        await hydrateFromBackend(existingToken);
        return;
      }

      setUser(null);
      setIsSignedOut(true);
    } catch {
      setAuthToken(null);
      if (supabase) {
        void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      }
      setUser(null);
      setIsSignedOut(true);
    } finally {
      setLoading(false);
    }
  }, [hydrateFromBackend]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setAuthToken(null);
        setUser(null);
        setIsSignedOut(true);
        return;
      }
      if ((event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') && session?.access_token) {
        setAuthToken(session.access_token);
        if (event === 'SIGNED_IN') {
          window.setTimeout(() => {
            void hydrateFromBackend(session.access_token).catch(() => {});
          }, 0);
        }
      }
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [hydrateFromBackend]);

  useEffect(() => {
    const handleUnauthorized = () => {
      if (supabase) {
        void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      }
      setAuthToken(null);
      setUser(null);
      setIsSignedOut(true);
    };
    window.addEventListener('intellibi:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('intellibi:unauthorized', handleUnauthorized);
  }, []);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const login = async (email: string, password: string) => {
    setAuthNotice(null);
    if (supabaseEnabled && supabase) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        throw new Error(formatSupabaseAuthError(error));
      }
      if (!data.session?.access_token) {
        throw new Error('Confirm your email address before signing in.');
      }
      window.sessionStorage.removeItem('intellibi_signed_out');
      await hydrateFromBackend(data.session.access_token);
      return;
    }

    const res = await authApi.login(email, password);
    window.sessionStorage.removeItem('intellibi_signed_out');
    setAuthToken(res.token);
    setUser(res.user);
    setSettings(res.settings);
    setIsSignedOut(false);
  };

  const register = async (name: string, email: string, password: string): Promise<RegisterResult> => {
    setAuthNotice(null);
    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (supabaseEnabled && supabase) {
      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: { full_name: trimmedName },
          emailRedirectTo: `${window.location.origin}/login`,
        },
      });
      if (error) {
        throw new Error(formatSupabaseAuthError(error));
      }
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        throw new Error('An account with this email already exists. Try signing in instead.');
      }
      if (!data.session?.access_token) {
        setAuthNotice(
          `Confirmation link sent to ${trimmedEmail}. Verify your email address, then sign in.`
        );
        return { needsEmailConfirmation: true, email: trimmedEmail };
      }
      window.sessionStorage.removeItem('intellibi_signed_out');
      await hydrateFromBackend(data.session.access_token);
      return { needsEmailConfirmation: false };
    }

    const res = await authApi.register(trimmedName, trimmedEmail, password);
    window.sessionStorage.removeItem('intellibi_signed_out');
    setAuthToken(res.token);
    setUser(res.user);
    setSettings(res.settings);
    setIsSignedOut(false);
    return { needsEmailConfirmation: false };
  };

  const resendConfirmation = async (email: string) => {
    if (!supabase) return;
    const trimmedEmail = email.trim();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: trimmedEmail,
      options: {
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });
    if (error) {
      throw new Error(error.message);
    }
    setAuthNotice(`A new confirmation email was sent to ${trimmedEmail}.`);
  };

  const loginDemo = async () => {
    setAuthNotice(null);
    if (supabase) {
      void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    }
    const res = await authApi.demoSession();
    window.sessionStorage.removeItem('intellibi_signed_out');
    setAuthToken(res.token);
    setUser(res.user);
    setSettings(res.settings);
    setIsSignedOut(false);
  };

  const logout = () => {
    const token = getAuthToken();
    if (token) {
      void authApi.logout(token).catch(() => {});
    }
    if (supabase) {
      void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    }
    window.sessionStorage.setItem('intellibi_signed_out', '1');
    setAuthToken(null);
    setUser(null);
    setIsSignedOut(true);
  };

  const updateSettings = async (next: Partial<WorkspaceSettings>) => {
    const res = await authApi.updateSettings(next);
    setSettings(res.settings);
  };

  const switchDataMode = async (dataMode: DataMode) => {
    const res = await authApi.updateSettings({ dataMode });
    setSettings(res.settings);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        loading,
        isSignedOut,
        demoEnabled,
        supabaseEnabled,
        authNotice,
        clearAuthNotice,
        login,
        register,
        resendConfirmation,
        loginDemo,
        logout,
        updateSettings,
        switchDataMode,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
