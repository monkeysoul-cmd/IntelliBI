import { config } from '../core/config.ts';
import { getDb } from './pglite.ts';
import type { RealDatasetRecord } from '../agents/realDataAgent.ts';

export type DataMode = 'real' | 'demo';

export interface UserWorkspaceSettings {
  maxRows: number;
  queryTimeoutMs: number;
  dataMode: DataMode;
}

export async function getUserWorkspaceSettings(
  userId: number
): Promise<UserWorkspaceSettings> {
  const pg = await getDb();
  const res = await pg.query<{
    max_rows: number;
    query_timeout_ms: number;
    data_mode: string | null;
  }>(
    'SELECT max_rows, query_timeout_ms, data_mode FROM app_settings WHERE user_id = $1 LIMIT 1',
    [userId]
  );

  const row = res.rows[0];
  const dataMode: DataMode = row?.data_mode === 'demo' ? 'demo' : 'real';
  return {
    maxRows: Math.min(
      Math.max(row?.max_rows ?? config.defaultMaxQueryRows, 10),
      1000
    ),
    queryTimeoutMs: Math.min(
      Math.max(row?.query_timeout_ms ?? config.defaultQueryTimeoutMs, 1000),
      10000
    ),
    dataMode,
  };
}

export async function setUserDataMode(
  userId: number,
  dataMode: DataMode
): Promise<UserWorkspaceSettings> {
  const pg = await getDb();
  const current = await getUserWorkspaceSettings(userId);
  await pg.query(
    `INSERT INTO app_settings (user_id, max_rows, query_timeout_ms, data_mode, updated_at)
     VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
     ON CONFLICT (user_id)
     DO UPDATE SET data_mode = EXCLUDED.data_mode, updated_at = CURRENT_TIMESTAMP`,
    [userId, current.maxRows, current.queryTimeoutMs, dataMode]
  );
  return { ...current, dataMode };
}

function parseJsonStringArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v));
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonRows(val: unknown): Record<string, unknown>[] {
  if (Array.isArray(val)) return val as Record<string, unknown>[];
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function getActiveRealDataset(
  userId: number
): Promise<RealDatasetRecord | null> {
  const pg = await getDb();
  const res = await pg.query<{
    id: number;
    name: string;
    source_type: string;
    source_label: string;
    columns_json: unknown;
    rows_json: unknown;
    row_count: number;
    gemini_brief: string | null;
    gemini_insights: unknown;
    suggested_prompts: unknown;
    is_active: boolean;
    created_at: string;
  }>(
    `SELECT id, name, source_type, source_label, columns_json, rows_json, row_count,
            gemini_brief, gemini_insights, suggested_prompts, is_active, created_at::text
     FROM app_custom_datasets
     WHERE user_id = $1
     ORDER BY is_active DESC, created_at DESC, id DESC
     LIMIT 1`,
    [userId]
  );

  const r = res.rows[0];
  if (!r) return null;

  return {
    id: r.id,
    name: r.name,
    sourceType: r.source_type,
    sourceLabel: r.source_label,
    columns: parseJsonStringArray(r.columns_json),
    rows: parseJsonRows(r.rows_json),
    rowCount: r.row_count,
    geminiBrief: r.gemini_brief,
    geminiInsights: parseJsonStringArray(r.gemini_insights),
    suggestedPrompts: parseJsonStringArray(r.suggested_prompts),
    isActive: r.is_active,
    createdAt: r.created_at,
  };
}

export async function listRealDatasets(userId: number) {
  const pg = await getDb();
  const res = await pg.query<{
    id: number;
    name: string;
    source_type: string;
    source_label: string;
    columns_json: unknown;
    row_count: number;
    gemini_brief: string | null;
    gemini_insights: unknown;
    suggested_prompts: unknown;
    is_active: boolean;
    created_at: string;
  }>(
    `SELECT id, name, source_type, source_label, columns_json, row_count,
            gemini_brief, gemini_insights, suggested_prompts, is_active, created_at::text
     FROM app_custom_datasets
     WHERE user_id = $1
     ORDER BY is_active DESC, created_at DESC, id DESC
     LIMIT 20`,
    [userId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    name: r.name,
    sourceType: r.source_type,
    sourceLabel: r.source_label,
    columns: parseJsonStringArray(r.columns_json),
    rowCount: r.row_count,
    geminiBrief: r.gemini_brief,
    geminiInsights: parseJsonStringArray(r.gemini_insights),
    suggestedPrompts: parseJsonStringArray(r.suggested_prompts),
    isActive: r.is_active,
    createdAt: r.created_at,
  }));
}

export async function saveAndActivateRealDataset(
  userId: number,
  payload: {
    name: string;
    sourceType: string;
    sourceLabel: string;
    columns: string[];
    rows: Record<string, unknown>[];
    geminiBrief: string;
    geminiInsights: string[];
    suggestedPrompts: string[];
  }
): Promise<RealDatasetRecord> {
  const pg = await getDb();

  return pg.transaction(async (tx) => {
    const countRes = await tx.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM app_custom_datasets WHERE user_id = $1',
      [userId]
    );
    if (Number(countRes.rows[0]?.count ?? 0) >= 20) {
      throw new Error('Maximum limit of 20 saved datasets reached. Delete an older dataset first.');
    }

    await tx.query(
      'UPDATE app_custom_datasets SET is_active = FALSE WHERE user_id = $1',
      [userId]
    );

    const inserted = await tx.query<{ id: number; created_at: string }>(
      `INSERT INTO app_custom_datasets (
         user_id, name, source_type, source_label, columns_json, rows_json,
         row_count, gemini_brief, gemini_insights, suggested_prompts, is_active
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE)
       RETURNING id, created_at::text`,
      [
        userId,
        payload.name.slice(0, 140),
        payload.sourceType,
        payload.sourceLabel.slice(0, 200),
        JSON.stringify(payload.columns),
        JSON.stringify(payload.rows),
        payload.rows.length,
        payload.geminiBrief,
        JSON.stringify(payload.geminiInsights),
        JSON.stringify(payload.suggestedPrompts),
      ]
    );

    await tx.query(
      `INSERT INTO app_settings (user_id, max_rows, query_timeout_ms, data_mode, updated_at)
       VALUES ($1, $2, $3, 'real', CURRENT_TIMESTAMP)
       ON CONFLICT (user_id)
       DO UPDATE SET data_mode = 'real', updated_at = CURRENT_TIMESTAMP`,
      [userId, config.defaultMaxQueryRows, config.defaultQueryTimeoutMs]
    );

    return {
      id: inserted.rows[0].id,
      name: payload.name,
      sourceType: payload.sourceType,
      sourceLabel: payload.sourceLabel,
      columns: payload.columns,
      rows: payload.rows,
      rowCount: payload.rows.length,
      geminiBrief: payload.geminiBrief,
      geminiInsights: payload.geminiInsights,
      suggestedPrompts: payload.suggestedPrompts,
      isActive: true,
      createdAt: inserted.rows[0].created_at,
    };
  });
}

export async function activateRealDataset(userId: number, datasetId: number): Promise<boolean> {
  const pg = await getDb();
  return pg.transaction(async (tx) => {
    const check = await tx.query<{ id: number }>(
      'SELECT id FROM app_custom_datasets WHERE id = $1 AND user_id = $2 LIMIT 1',
      [datasetId, userId]
    );
    if (check.rows.length === 0) return false;
    await tx.query('UPDATE app_custom_datasets SET is_active = FALSE WHERE user_id = $1', [userId]);
    await tx.query('UPDATE app_custom_datasets SET is_active = TRUE WHERE id = $1 AND user_id = $2', [
      datasetId,
      userId,
    ]);
    await tx.query(
      `UPDATE app_settings SET data_mode = 'real', updated_at = CURRENT_TIMESTAMP WHERE user_id = $1`,
      [userId]
    );
    return true;
  });
}

export async function deleteRealDataset(userId: number, datasetId: number): Promise<boolean> {
  const pg = await getDb();
  const del = await pg.query<{ id: number }>(
    'DELETE FROM app_custom_datasets WHERE id = $1 AND user_id = $2 RETURNING id',
    [datasetId, userId]
  );
  return del.rows.length > 0;
}
