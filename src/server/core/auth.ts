import type { Request, Response, NextFunction } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from './config.ts';
import { getDb } from '../db/pglite.ts';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
  authProvider?: 'supabase' | 'local';
  supabaseSessionId?: string;
  tokenExp?: number;
}

let cachedSupabaseClient: SupabaseClient | null = null;

export function isSupabaseAuthConfigured(): boolean {
  return Boolean(config.supabaseUrl && config.supabasePublishableKey);
}

function getSupabaseAuthClient(): SupabaseClient {
  if (!cachedSupabaseClient) {
    cachedSupabaseClient = createClient(config.supabaseUrl, config.supabasePublishableKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });
  }
  return cachedSupabaseClient;
}

function decodeJwtIssuerHint(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      iss?: unknown;
    };
    return typeof payload.iss === 'string' ? payload.iss.replace(/\/+$/, '') : null;
  } catch {
    return null;
  }
}

export interface VerifiedSupabaseClaims {
  sub: string;
  email: string;
  displayName: string;
  sessionId: string | null;
  exp: number | null;
}

export async function verifySupabaseAccessToken(
  token: string
): Promise<VerifiedSupabaseClaims | null> {
  if (!isSupabaseAuthConfigured()) return null;
  const expectedIssuer = `${config.supabaseUrl}/auth/v1`;
  try {
    const client = getSupabaseAuthClient();
    const { data, error } = await client.auth.getClaims(token);
    if (error || !data?.claims) return null;

    const claims = data.claims as Record<string, unknown>;
    const iss = typeof claims.iss === 'string' ? claims.iss.replace(/\/+$/, '') : '';
    if (iss !== expectedIssuer) return null;

    const aud = claims.aud;
    const validAud =
      aud === 'authenticated' || (Array.isArray(aud) && aud.includes('authenticated'));
    if (!validAud) return null;
    if (claims.is_anonymous === true) return null;

    const sub = typeof claims.sub === 'string' ? claims.sub.trim() : '';
    if (!sub) return null;

    const rawEmail = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
    const email = rawEmail || `${sub}@supabase.local`;

    // Display name ONLY (never used for authorization or role checks)
    const userMeta =
      claims.user_metadata && typeof claims.user_metadata === 'object'
        ? (claims.user_metadata as Record<string, unknown>)
        : null;
    const metaName =
      typeof userMeta?.full_name === 'string'
        ? userMeta.full_name.trim()
        : typeof userMeta?.name === 'string'
          ? userMeta.name.trim()
          : '';
    const fallbackName = email.includes('@') ? email.split('@')[0] : 'Analyst';
    const displayName = (metaName || fallbackName).slice(0, 120);

    const sessionId =
      typeof claims.session_id === 'string' && claims.session_id.trim()
        ? claims.session_id.trim()
        : null;
    const exp = typeof claims.exp === 'number' && Number.isFinite(claims.exp) ? claims.exp : null;

    return { sub, email, displayName, sessionId, exp };
  } catch {
    return null;
  }
}

export async function revokeSupabaseSession(
  sessionId: string,
  expSeconds?: number
): Promise<void> {
  const pg = await getDb();
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt = expSeconds && expSeconds > nowSec ? Math.floor(expSeconds) : nowSec + 3600 * 24;
  await pg.query('DELETE FROM app_revoked_sessions WHERE expires_at < $1', [nowSec]);
  await pg.query(
    `INSERT INTO app_revoked_sessions (session_id, expires_at)
     VALUES ($1, $2)
     ON CONFLICT (session_id) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
    [sessionId, expiresAt]
  );
}

async function resolveOrProvisionSupabaseUser(claims: VerifiedSupabaseClaims): Promise<AuthUser> {
  const pg = await getDb();
  const existing = await pg.query<AuthUser>(
    'SELECT id, name, email, role FROM app_users WHERE supabase_uid = $1 LIMIT 1',
    [claims.sub]
  );
  if (existing.rows[0]) {
    return existing.rows[0];
  }

  // Provision an isolated local IntelliBI profile tied strictly to supabase_uid.
  // Role is always server-assigned ('Data Analyst'), never taken from user_metadata.
  let inserted: AuthUser | undefined;
  try {
    const res = await pg.query<AuthUser>(
      `INSERT INTO app_users (supabase_uid, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (supabase_uid) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name, email, role`,
      [claims.sub, claims.displayName, claims.email, '!supabase-auth!', 'Data Analyst']
    );
    inserted = res.rows[0];
  } catch (err: unknown) {
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === '23505') {
      // Avoid silent takeover of an existing password account with same email; scope email to uid if needed
      const scopedEmail = `${claims.sub}+${claims.email}`.slice(0, 160);
      const retry = await pg.query<AuthUser>(
        `INSERT INTO app_users (supabase_uid, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (supabase_uid) DO UPDATE SET name = EXCLUDED.name
         RETURNING id, name, email, role`,
        [claims.sub, claims.displayName, scopedEmail, '!supabase-auth!', 'Data Analyst']
      );
      inserted = retry.rows[0];
    } else {
      throw err;
    }
  }

  if (!inserted) {
    throw new Error('Failed to provision user workspace profile.');
  }

  await pg.query(
    `INSERT INTO app_settings (user_id, max_rows, query_timeout_ms)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO NOTHING`,
    [inserted.id, config.defaultMaxQueryRows, config.defaultQueryTimeoutMs]
  );

  return inserted;
}

// Precomputed dummy bcrypt hash used to equalize login latency when email does not exist
const DUMMY_PASSWORD_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8uW0Q1mP4zJ5B8Q7W2p3o9Q0e6W9uG';

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function verifyDummyPassword(password: string): Promise<boolean> {
  return bcrypt.compare(password, DUMMY_PASSWORD_HASH);
}

export interface VerifiedAuthToken extends AuthUser {
  tokenVersion: number;
}

export class DemoModeDisabledError extends Error {
  constructor(message = 'Demo mode is disabled in this environment.') {
    super(message);
    this.name = 'DemoModeDisabledError';
  }
}

export function signAuthToken(user: AuthUser, tokenVersion = 0): string {
  return jwt.sign(
    { sub: user.id, email: user.email, name: user.name, role: user.role, ver: tokenVersion },
    config.jwtSecret,
    { algorithm: 'HS256', expiresIn: config.jwtExpiresIn }
  );
}

export function verifyAuthToken(token: string): VerifiedAuthToken | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret, {
      algorithms: ['HS256'],
    }) as {
      sub: number | string;
      email: string;
      name: string;
      role: string;
      ver?: number;
    };
    const id = Number(decoded.sub);
    const tokenVersion = typeof decoded.ver === 'number' && Number.isInteger(decoded.ver) ? decoded.ver : -1;
    if (!Number.isInteger(id) || id <= 0 || tokenVersion < 0) {
      return null;
    }
    return {
      id,
      email: decoded.email,
      name: decoded.name,
      role: decoded.role,
      tokenVersion,
    };
  } catch {
    return null;
  }
}

export async function revokeUserTokens(userId: number): Promise<void> {
  const pg = await getDb();
  await pg.query(
    'UPDATE app_users SET token_version = token_version + 1 WHERE id = $1',
    [userId]
  );
}

export async function getDefaultDemoUser(): Promise<{ user: AuthUser; tokenVersion: number }> {
  if (!config.enableDemoMode) {
    throw new DemoModeDisabledError();
  }
  const pg = await getDb();
  const res = await pg.query<AuthUser & { token_version: number }>(
    'SELECT id, name, email, role, token_version FROM app_users WHERE email = $1 LIMIT 1',
    ['demo@intellibi.ai']
  );
  const row = res.rows[0];
  if (!row) {
    throw new Error('Default demo workspace user is not initialized.');
  }
  return {
    user: { id: row.id, name: row.name, email: row.email, role: row.role },
    tokenVersion: row.token_version ?? 0,
  };
}

/**
 * Extracts authenticated user from Bearer JWT header.
 * Strict middleware for explicitly protected endpoints.
 */
export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const expectedSupabaseIssuer = isSupabaseAuthConfigured()
      ? `${config.supabaseUrl}/auth/v1`
      : null;
    const issuerHint = decodeJwtIssuerHint(token);

    if (expectedSupabaseIssuer && issuerHint === expectedSupabaseIssuer) {
      const claims = await verifySupabaseAccessToken(token);
      if (!claims) {
        res.status(401).json({ error: 'Invalid or expired Supabase session token.' });
        return;
      }

      const pg = await getDb();
      if (claims.sessionId) {
        const revoked = await pg.query<{ session_id: string }>(
          'SELECT session_id FROM app_revoked_sessions WHERE session_id = $1 LIMIT 1',
          [claims.sessionId]
        );
        if (revoked.rows.length > 0) {
          res.status(401).json({ error: 'Session has been signed out or revoked. Please sign in again.' });
          return;
        }
      }

      const user = await resolveOrProvisionSupabaseUser(claims);
      req.user = user;
      req.authProvider = 'supabase';
      req.supabaseSessionId = claims.sessionId ?? undefined;
      req.tokenExp = claims.exp ?? undefined;
      next();
      return;
    }

    const decoded = verifyAuthToken(token);
    if (!decoded) {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
      return;
    }

    const pg = await getDb();
    const userRes = await pg.query<AuthUser & { token_version: number }>(
      'SELECT id, name, email, role, token_version FROM app_users WHERE id = $1 LIMIT 1',
      [decoded.id]
    );
    const row = userRes.rows[0];
    if (!row) {
      res.status(401).json({ error: 'User account not found.' });
      return;
    }
    if ((row.token_version ?? 0) !== decoded.tokenVersion) {
      res.status(401).json({ error: 'Session has been signed out or revoked. Please sign in again.' });
      return;
    }

    req.user = { id: row.id, name: row.name, email: row.email, role: row.role };
    req.authProvider = 'local';
    next();
  } catch (err) {
    next(err);
  }
}
