import { Router } from 'express';
import { z } from 'zod';
import { getDb, executeReadOnlyAnalyticsQuery } from '../db/pglite.ts';
import { inspectAnalyticsSchema } from '../db/schemaInfo.ts';
import {
  activateRealDataset,
  deleteRealDataset,
  getActiveRealDataset,
  getUserWorkspaceSettings,
  listRealDatasets,
  saveAndActivateRealDataset,
} from '../db/realDatasets.ts';
import {
  enrichDatasetWithGemini,
  fetchLivePublicDataset,
  LIVE_CONNECTORS,
  parseCsvText,
} from '../agents/realDataAgent.ts';
import { requireAuth, type AuthRequest } from '../core/auth.ts';
import { config } from '../core/config.ts';
import { getActiveModelName, hasGeminiKeyConfigured } from '../core/gemini.ts';

const router = Router();

router.use(requireAuth);

const fetchLiveSchema = z.object({
  connector: z.enum(['live_crypto', 'live_fx', 'live_worldbank']),
});

const uploadCsvSchema = z.object({
  name: z.string().trim().min(2, 'Dataset name is required').max(120),
  csvText: z.string().min(5, 'CSV content is required').max(600_000, 'CSV exceeds 600 KB limit'),
});

router.get('/status', async (req: AuthRequest, res) => {
  try {
    const pg = await getDb();
    const start = Date.now();
    const verRes = await pg.query<{ version: string }>('SELECT version()');
    const latencyMs = Math.max(1, Date.now() - start);
    const settings = await getUserWorkspaceSettings(req.user!.id);

    if (settings.dataMode === 'real') {
      const datasets = await listRealDatasets(req.user!.id);
      const active = datasets.find((d) => d.isActive) ?? datasets[0] ?? null;
      const totalRecords = datasets.reduce((acc, d) => acc + d.rowCount, 0);
      res.json({
        connected: true,
        dialect: 'PostgreSQL',
        engine: pg.engineLabel,
        version: verRes.rows[0]?.version?.split(' ').slice(0, 2).join(' ') || 'PostgreSQL',
        latencyMs,
        readOnlyEnforced: true,
        dataMode: 'real',
        activeDatasetName: active?.name ?? null,
        tableCount: datasets.length,
        totalRecords,
        llmProvider: config.llmProvider,
        llmModel: getActiveModelName(),
        aiConfigured: hasGeminiKeyConfigured(),
      });
      return;
    }

    const schema = await inspectAnalyticsSchema(pg);
    const totalRows = schema.tables.reduce((acc, t) => acc + t.rowCount, 0);

    res.json({
      connected: true,
      dialect: 'PostgreSQL',
      engine: schema.engine,
      version: verRes.rows[0]?.version?.split(' ').slice(0, 2).join(' ') || 'PostgreSQL',
      latencyMs,
      readOnlyEnforced: true,
      dataMode: 'demo',
      activeDatasetName: 'Demo E-Commerce Warehouse',
      tableCount: schema.tables.length,
      totalRecords: totalRows,
      llmProvider: config.llmProvider,
      llmModel: getActiveModelName(),
      aiConfigured: hasGeminiKeyConfigured(),
    });
  } catch (err) {
    console.error('Database status error:', err);
    res.status(500).json({ connected: false, error: 'Database connection check failed.' });
  }
});

router.get('/schema', async (req: AuthRequest, res) => {
  try {
    const pg = await getDb();
    const settings = await getUserWorkspaceSettings(req.user!.id);

    if (settings.dataMode === 'real') {
      const datasets = await listRealDatasets(req.user!.id);
      const active = await getActiveRealDataset(req.user!.id);
      const tables = datasets.map((d) => ({
        name: d.name,
        description: `${d.sourceLabel} (${d.sourceType})`,
        rowCount: d.rowCount,
        columns: d.columns.map((colName) => {
          const sampleVal = active?.id === d.id ? active.rows[0]?.[colName] : undefined;
          return {
            name: colName,
            dataType: typeof sampleVal === 'number' ? 'numeric' : 'text',
            isNullable: true,
            isPrimaryKey: false,
          };
        }),
      }));
      res.json({
        dialect: 'PostgreSQL',
        engine: pg.engineLabel,
        dataMode: 'real',
        tables,
        relationships: [],
      });
      return;
    }

    const schema = await inspectAnalyticsSchema(pg);
    res.json({ ...schema, dataMode: 'demo' });
  } catch (err) {
    console.error('Schema inspect error:', err);
    res.status(500).json({ error: 'Failed to inspect PostgreSQL schema.' });
  }
});

router.get('/tables', async (req: AuthRequest, res) => {
  try {
    const pg = await getDb();
    const settings = await getUserWorkspaceSettings(req.user!.id);
    if (settings.dataMode === 'real') {
      const datasets = await listRealDatasets(req.user!.id);
      res.json({
        dataMode: 'real',
        tables: datasets.map((d) => ({
          name: d.name,
          description: d.sourceLabel,
          rowCount: d.rowCount,
          columns: d.columns.map((c) => ({
            name: c,
            dataType: 'text',
            isNullable: true,
            isPrimaryKey: false,
          })),
        })),
        relationships: [],
      });
      return;
    }
    const schema = await inspectAnalyticsSchema(pg);
    res.json({ dataMode: 'demo', tables: schema.tables, relationships: schema.relationships });
  } catch (err) {
    console.error('Tables list error:', err);
    res.status(500).json({ error: 'Failed to list database tables.' });
  }
});

router.get('/tables/:tableName/preview', async (req: AuthRequest, res) => {
  try {
    const settings = await getUserWorkspaceSettings(req.user!.id);
    if (settings.dataMode === 'real') {
      const datasets = await listRealDatasets(req.user!.id);
      const targetName = req.params.tableName;
      const active = await getActiveRealDataset(req.user!.id);
      if (!active && datasets.length === 0) {
        res.json({ table: targetName, columns: [], rows: [], executionTimeMs: 1 });
        return;
      }
      const chosen = active && active.name === targetName ? active : active;
      res.json({
        table: chosen?.name ?? targetName,
        columns: chosen?.columns ?? [],
        rows: (chosen?.rows ?? []).slice(0, 12),
        executionTimeMs: 1,
      });
      return;
    }

    const tableName = req.params.tableName.toLowerCase();
    if (!(config.allowedAnalyticsTables as readonly string[]).includes(tableName)) {
      res.status(403).json({ error: `Table "${tableName}" is not exposed for analytics preview.` });
      return;
    }

    const pg = await getDb();
    const preview = await executeReadOnlyAnalyticsQuery(
      pg,
      `SELECT * FROM ${tableName} ORDER BY 1 ASC LIMIT 12`,
      3000,
      12
    );
    res.json({
      table: tableName,
      columns: preview.columns,
      rows: preview.rows,
      executionTimeMs: preview.executionTimeMs,
    });
  } catch (err) {
    console.error('Table preview error:', err);
    res.status(500).json({ error: 'Failed to load table sample preview.' });
  }
});

router.get('/real/datasets', async (req: AuthRequest, res) => {
  try {
    const settings = await getUserWorkspaceSettings(req.user!.id);
    const datasets = await listRealDatasets(req.user!.id);
    res.json({
      dataMode: settings.dataMode,
      connectors: LIVE_CONNECTORS,
      datasets,
    });
  } catch (err) {
    console.error('Real datasets list error:', err);
    res.status(500).json({ error: 'Failed to load real datasets.' });
  }
});

router.post('/real/fetch-live', async (req: AuthRequest, res) => {
  try {
    const parsed = fetchLiveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid live data connector.' });
      return;
    }

    const fetched = await fetchLivePublicDataset(parsed.data.connector);
    const enriched = await enrichDatasetWithGemini({
      name: fetched.name,
      sourceLabel: fetched.sourceLabel,
      columns: fetched.columns,
      rows: fetched.rows,
    });

    const saved = await saveAndActivateRealDataset(req.user!.id, {
      name: fetched.name,
      sourceType: parsed.data.connector,
      sourceLabel: fetched.sourceLabel,
      columns: fetched.columns,
      rows: fetched.rows,
      geminiBrief: enriched.source === 'gemini' ? enriched.brief : '',
      geminiInsights: enriched.insights,
      suggestedPrompts: enriched.suggestedPrompts,
    });

    res.status(201).json({
      dataset: {
        id: saved.id,
        name: saved.name,
        sourceType: saved.sourceType,
        sourceLabel: saved.sourceLabel,
        columns: saved.columns,
        rowCount: saved.rowCount,
        geminiBrief: saved.geminiBrief,
        geminiInsights: saved.geminiInsights,
        suggestedPrompts: saved.suggestedPrompts,
        isActive: saved.isActive,
        createdAt: saved.createdAt,
      },
      aiSource: enriched.source,
    });
  } catch (err) {
    console.error('Fetch live real data error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to fetch live dataset right now.',
    });
  }
});

router.post('/real/upload-csv', async (req: AuthRequest, res) => {
  try {
    const parsed = uploadCsvSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid CSV upload.' });
      return;
    }

    const { columns, rows } = parseCsvText(parsed.data.csvText);
    const enriched = await enrichDatasetWithGemini({
      name: parsed.data.name,
      sourceLabel: 'User CSV Upload',
      columns,
      rows,
    });

    const saved = await saveAndActivateRealDataset(req.user!.id, {
      name: parsed.data.name,
      sourceType: 'csv_upload',
      sourceLabel: 'User CSV Upload',
      columns,
      rows,
      geminiBrief: enriched.source === 'gemini' ? enriched.brief : '',
      geminiInsights: enriched.insights,
      suggestedPrompts: enriched.suggestedPrompts,
    });

    res.status(201).json({
      dataset: {
        id: saved.id,
        name: saved.name,
        sourceType: saved.sourceType,
        sourceLabel: saved.sourceLabel,
        columns: saved.columns,
        rowCount: saved.rowCount,
        geminiBrief: saved.geminiBrief,
        geminiInsights: saved.geminiInsights,
        suggestedPrompts: saved.suggestedPrompts,
        isActive: saved.isActive,
        createdAt: saved.createdAt,
      },
      aiSource: enriched.source,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to import CSV dataset.';
    const status = /empty|header|limit/i.test(msg) ? 400 : 500;
    res.status(status).json({ error: msg });
  }
});

router.post('/real/:datasetId/activate', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.datasetId);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid dataset ID.' });
      return;
    }
    const ok = await activateRealDataset(req.user!.id, id);
    if (!ok) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    res.json({ ok: true, datasetId: id, dataMode: 'real' });
  } catch (err) {
    console.error('Activate dataset error:', err);
    res.status(500).json({ error: 'Unable to activate dataset.' });
  }
});

router.delete('/real/:datasetId', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.datasetId);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid dataset ID.' });
      return;
    }
    const deleted = await deleteRealDataset(req.user!.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }
    res.json({ ok: true, deletedId: id });
  } catch (err) {
    console.error('Delete dataset error:', err);
    res.status(500).json({ error: 'Unable to delete dataset.' });
  }
});

export default router;
