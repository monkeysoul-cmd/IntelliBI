import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.floor(parsed), min), max);
}

function resolveJwtSecret(nodeEnv: string): string {
  const raw = (process.env.JWT_SECRET ?? '').trim();
  const isWeak =
    !raw ||
    raw === 'change-this-in-production' ||
    raw === 'intellibi-local-dev-jwt-secret-key-2026-change-in-prod' ||
    raw.length < 32;

  if (nodeEnv === 'production' && isWeak) {
    throw new Error(
      'JWT_SECRET must be set to a cryptographically strong secret (at least 32 characters) in production.'
    );
  }

  return isWeak ? crypto.randomBytes(32).toString('hex') : raw;
}

function resolveTrustProxy(raw: string | undefined): boolean | number | string {
  const val = (raw ?? '').trim();
  if (!val || val.toLowerCase() === 'false' || val === '0') return false;
  if (val.toLowerCase() === 'true') return 1;
  if (/^\d+$/.test(val)) {
    const hops = Number(val);
    return hops > 0 ? Math.min(hops, 5) : false;
  }
  return val;
}

const hasProdFlag = process.argv.includes('--production');
const nodeEnv = process.env.NODE_ENV || (hasProdFlag ? 'production' : 'development');
const enableDemoMode = process.env.ENABLE_DEMO_MODE
  ? process.env.ENABLE_DEMO_MODE.toLowerCase() === 'true'
  : nodeEnv !== 'production';

export const config = {
  port: parseBoundedInt(process.env.PORT, 3000, 1, 65535),
  nodeEnv,
  enableDemoMode,
  trustProxy: resolveTrustProxy(process.env.TRUST_PROXY),
  llmProvider: process.env.LLM_PROVIDER || 'gemini',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  jwtSecret: resolveJwtSecret(nodeEnv),
  jwtExpiresIn: '7d',
  defaultMaxQueryRows: parseBoundedInt(process.env.MAX_QUERY_ROWS, 250, 10, 1000),
  defaultQueryTimeoutMs: parseBoundedInt(process.env.QUERY_TIMEOUT_MS, 5000, 1000, 10000),
  pgliteDataDir: process.env.PGLITE_DATA_DIR || './.intellibi-pgdata',
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  supabaseUrl: (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
  supabasePublishableKey: (
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim(),
  allowedAnalyticsTables: [
    'customers',
    'products',
    'orders',
    'order_items',
    'payments',
  ] as const,
} as const;

export type AllowedAnalyticsTable = (typeof config.allowedAnalyticsTables)[number];
