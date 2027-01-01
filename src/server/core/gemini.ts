import { GoogleGenAI } from '@google/genai';
import { config } from './config.ts';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

export class GeminiConfigError extends Error {
  statusCode = 503;
  constructor(message: string) {
    super(message);
    this.name = 'GeminiConfigError';
  }
}

function resolveGeminiApiKey(): string {
  const raw = (process.env.GEMINI_API_KEY || config.geminiApiKey).trim();
  if (!raw || raw === 'MY_GEMINI_API_KEY' || raw === 'your_gemini_api_key') {
    return '';
  }
  return raw;
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    throw new GeminiConfigError(
      'GEMINI_API_KEY is not configured. Set a valid GEMINI_API_KEY in your .env file to run AI analysis.'
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: 25000,
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export function parseGeminiJson<T>(rawText: string | undefined | null, fallback: T): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return fallback;

  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(unfenced) as T;
  } catch {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(unfenced.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

export function createAbortError(message = 'Operation aborted by client.'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || /aborted/i.test(err.message));
}

export function formatGeminiError(
  err: unknown,
  clientAborted = false
): { statusCode: number; message: string } {
  if (err instanceof GeminiConfigError) {
    return { statusCode: err.statusCode, message: err.message };
  }
  if (clientAborted) {
    return { statusCode: 499, message: 'Analytics request cancelled by client.' };
  }
  if (isAbortError(err)) {
    return {
      statusCode: 504,
      message: 'Gemini AI request timed out. Please retry in a moment.',
    };
  }
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid/i.test(raw)) {
    return {
      statusCode: 503,
      message: 'GEMINI_API_KEY is invalid. Update GEMINI_API_KEY in your .env file.',
    };
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return {
      statusCode: 429,
      message: 'Gemini API rate limit or quota reached. Wait a moment and retry.',
    };
  }
  if (/503|UNAVAILABLE|overloaded|high demand/i.test(raw)) {
    return {
      statusCode: 503,
      message: 'Gemini AI service is temporarily busy. Please retry in a moment.',
    };
  }
  if (/404|NOT_FOUND|not found for API version/i.test(raw)) {
    return {
      statusCode: 503,
      message: `Configured Gemini model "${getActiveModelName()}" was not found. Update GEMINI_MODEL in .env.`,
    };
  }
  return {
    statusCode: 500,
    message:
      config.nodeEnv === 'production'
        ? 'Failed to execute AI analytics workflow.'
        : raw || 'Failed to execute AI analytics workflow.',
  };
}

export function getActiveModelName(): string {
  return process.env.GEMINI_MODEL || config.geminiModel;
}

export function getFallbackModelNames(primary = getActiveModelName()): string[] {
  const candidates = [primary, 'gemini-3.5-flash-lite'];
  return Array.from(new Set(candidates.filter(Boolean)));
}

export function hasGeminiKeyConfigured(): boolean {
  return Boolean(resolveGeminiApiKey());
}

function isRetryableGeminiError(err: unknown, clientSignal?: AbortSignal): boolean {
  if (clientSignal?.aborted) return false;
  if (isAbortError(err)) return true; // Internal SDK timeout abort — safe to retry
  const msg = err instanceof Error ? err.message : String(err);
  return /429|500|502|503|504|UNAVAILABLE|RESOURCE_EXHAUSTED|ECONNRESET|ETIMEDOUT|fetch failed|high demand|rate limit/i.test(
    msg
  );
}

export async function withGeminiRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
  abortSignal?: AbortSignal
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (abortSignal?.aborted) {
      throw createAbortError();
    }
    try {
      return await operation();
    } catch (err: unknown) {
      lastError = err;
      if (abortSignal?.aborted) {
        throw createAbortError();
      }
      if (!isRetryableGeminiError(err, abortSignal) || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 600 * attempt + Math.floor(Math.random() * 250);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          abortSignal?.removeEventListener('abort', onAbort);
          resolve();
        }, delayMs);
        const onAbort = () => {
          clearTimeout(timer);
          reject(createAbortError());
        };
        abortSignal?.addEventListener('abort', onAbort, { once: true });
      });
    }
  }
  throw lastError;
}

export async function callGeminiWithFallback<T>(
  operation: (model: string) => Promise<T>,
  maxAttemptsPerModel = 2,
  abortSignal?: AbortSignal
): Promise<T> {
  const models = getFallbackModelNames();
  let lastError: unknown;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      return await withGeminiRetry(() => operation(model), maxAttemptsPerModel, abortSignal);
    } catch (err: unknown) {
      lastError = err;
      if (abortSignal?.aborted) throw createAbortError();
      const canFallback = i < models.length - 1 && isRetryableGeminiError(err, abortSignal);
      if (!canFallback) {
        throw err;
      }
    }
  }
  throw lastError;
}
