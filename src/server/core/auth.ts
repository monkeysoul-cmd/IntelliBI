import type { Request, Response, NextFunction } from 'express';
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
    next();
  } catch (err) {
    next(err);
  }
}
