import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { getDb } from '../db/pglite.ts';
import { getUserWorkspaceSettings } from '../db/realDatasets.ts';
import { getActiveModelName, hasGeminiKeyConfigured } from '../core/gemini.ts';
import { LIVE_CONNECTORS } from '../agents/realDataAgent.ts';
import {
  DemoModeDisabledError,
  getDefaultDemoUser,
  hashPassword,
  isSupabaseAuthConfigured,
  requireAuth,
  revokeSupabaseSession,
  revokeUserTokens,
  signAuthToken,
  verifyDummyPassword,
  verifyPassword,
  type AuthRequest,
} from '../core/auth.ts';
import { config } from '../core/config.ts';

const router = Router();

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a few minutes and try again.' },
});

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Please enter a valid email address').max(150),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address').max(150),
  password: z.string().min(1, 'Password is required').max(128),
});

const settingsSchema = z.object({
  maxRows: z.number().int().min(10).max(1000).optional(),
  queryTimeoutMs: z.number().int().min(1000).max(10000).optional(),
  dataMode: z.enum(['real', 'demo']).optional(),
});

async function getUserSettings(userId: number) {
  return getUserWorkspaceSettings(userId);
}

router.post('/register', authRateLimiter, async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }

    const { name, email, password } = parsed.data;
    const normalizedEmail = email.toLowerCase();
    const pg = await getDb();

    const existing = await pg.query<{ id: number }>(
      'SELECT id FROM app_users WHERE email = $1 LIMIT 1',
      [normalizedEmail]
    );
    if (existing.rows.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    const created = await pg.query<{ id: number; name: string; email: string; role: string; token_version: number }>(
      `INSERT INTO app_users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, role, token_version`,
      [name, normalizedEmail, passwordHash, 'Data Analyst']
    );

    const row = created.rows[0];
    const user = { id: row.id, name: row.name, email: row.email, role: row.role };
    await pg.query(
      `INSERT INTO app_settings (user_id, max_rows, query_timeout_ms)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO NOTHING`,
      [user.id, config.defaultMaxQueryRows, config.defaultQueryTimeoutMs]
    );

    const token = signAuthToken(user, row.token_version ?? 0);
    const settings = await getUserSettings(user.id);
    res.status(201).json({ token, user, settings });
  } catch (err: unknown) {
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === '23505') {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    console.error('Register error:', err);
    res.status(500).json({ error: 'Unable to create account right now.' });
  }
});

router.post('/login', authRateLimiter, async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login credentials.' });
      return;
    }

    const { email, password } = parsed.data;
    const pg = await getDb();
    const found = await pg.query<{
      id: number;
      name: string;
      email: string;
      role: string;
      password_hash: string;
      token_version: number;
    }>(
      'SELECT id, name, email, role, password_hash, token_version FROM app_users WHERE email = $1 LIMIT 1',
      [email.toLowerCase()]
    );

    const row = found.rows[0];
    if (!row) {
      await verifyDummyPassword(password);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const matches = await verifyPassword(password, row.password_hash);
    if (!matches) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = { id: row.id, name: row.name, email: row.email, role: row.role };
    const token = signAuthToken(user, row.token_version ?? 0);
    const settings = await getUserSettings(user.id);
    res.json({ token, user, settings });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Unable to sign in right now.' });
  }
});

router.get('/mode', authRateLimiter, (_req, res) => {
  res.json({
    demoEnabled: config.enableDemoMode,
    supabaseEnabled: isSupabaseAuthConfigured(),
  });
});

router.get('/preview', authRateLimiter, async (_req, res) => {
  try {
    const pg = await getDb();
    const start = Date.now();
    const verRes = await pg.query<{ version: string }>('SELECT version()');
    const latencyMs = Math.max(1, Date.now() - start);
    res.json({
      connected: true,
      engine: pg.engineLabel,
      version: verRes.rows[0]?.version?.split(' ').slice(0, 2).join(' ') || 'PostgreSQL',
      latencyMs,
      llmProvider: config.llmProvider,
      llmModel: getActiveModelName(),
      aiConfigured: hasGeminiKeyConfigured(),
      supabaseEnabled: isSupabaseAuthConfigured(),
      demoEnabled: config.enableDemoMode,
      liveConnectors: LIVE_CONNECTORS.map((c) => ({
        id: c.id,
        name: c.name,
        sourceLabel: c.sourceLabel,
      })),
    });
  } catch {
    res.status(503).json({
      connected: false,
      engine: 'PostgreSQL',
      version: 'Unavailable',
      latencyMs: 0,
      llmProvider: config.llmProvider,
      llmModel: getActiveModelName(),
      aiConfigured: hasGeminiKeyConfigured(),
      supabaseEnabled: isSupabaseAuthConfigured(),
      demoEnabled: config.enableDemoMode,
      liveConnectors: [],
    });
  }
});

router.post('/demo', authRateLimiter, async (_req, res) => {
  try {
    if (!config.enableDemoMode) {
      res.status(403).json({
        error: 'Demo workspace access is disabled in this environment. Please sign in or create an account.',
      });
      return;
    }
    const { user, tokenVersion } = await getDefaultDemoUser();
    const token = signAuthToken(user, tokenVersion);
    const settings = await getUserSettings(user.id);
    res.json({ token, user, settings });
  } catch (err) {
    if (err instanceof DemoModeDisabledError) {
      res.status(403).json({
        error: 'Demo workspace access is disabled in this environment. Please sign in or create an account.',
      });
      return;
    }
    console.error('Demo session error:', err);
    res.status(500).json({ error: 'Unable to initialize workspace session.' });
  }
});

router.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.authProvider === 'supabase' && req.supabaseSessionId) {
      await revokeSupabaseSession(req.supabaseSessionId, req.tokenExp);
    } else {
      await revokeUserTokens(req.user!.id);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ error: 'Unable to revoke session right now.' });
  }
});

router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const settings = await getUserSettings(req.user!.id);
    res.json({ user: req.user, settings });
  } catch (err) {
    console.error('Auth me error:', err);
    res.status(500).json({ error: 'Unable to load user profile.' });
  }
});

router.patch('/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings.' });
      return;
    }

    const current = await getUserWorkspaceSettings(req.user!.id);
    const nextMaxRows = parsed.data.maxRows ?? current.maxRows;
    const nextTimeoutMs = parsed.data.queryTimeoutMs ?? current.queryTimeoutMs;
    const nextDataMode = parsed.data.dataMode ?? current.dataMode;

    const pg = await getDb();
    await pg.query(
      `INSERT INTO app_settings (user_id, max_rows, query_timeout_ms, data_mode, updated_at)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id)
       DO UPDATE SET max_rows = EXCLUDED.max_rows, query_timeout_ms = EXCLUDED.query_timeout_ms, data_mode = EXCLUDED.data_mode, updated_at = CURRENT_TIMESTAMP`,
      [req.user!.id, nextMaxRows, nextTimeoutMs, nextDataMode]
    );

    res.json({
      settings: {
        maxRows: nextMaxRows,
        queryTimeoutMs: nextTimeoutMs,
        dataMode: nextDataMode,
      },
    });
  } catch (err) {
    console.error('Settings update error:', err);
    res.status(500).json({ error: 'Unable to save workspace settings.' });
  }
});

export default router;
