import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { getDb } from '../db/pglite.ts';
import {
  getActiveRealDataset,
  getUserWorkspaceSettings,
} from '../db/realDatasets.ts';
import { runRealDatasetQueryWorkflow } from '../agents/realDataAgent.ts';
import { requireAuth, type AuthRequest } from '../core/auth.ts';
import { config } from '../core/config.ts';
import { formatGeminiError } from '../core/gemini.ts';
import { runAnalyticsWorkflow } from '../graph/stateGraph.ts';
import type { AgentWorkflowState, ConversationTurn, GraphStreamEvent } from '../agents/types.ts';

const router = Router();

const aiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded for AI analytics queries. Please wait a moment and try again.' },
});

const queryRequestSchema = z.object({
  question: z.string().trim().min(1, 'Please enter an analytical question.').max(1000),
  conversationId: z.string().trim().min(1).max(80).optional(),
  conversationHistory: z
    .array(
      z.object({
        question: z.string().max(2000),
        generatedSql: z.string().max(8000).nullable().optional(),
        summary: z.string().max(4000).nullable().optional(),
      })
    )
    .max(10)
    .optional(),
});

const feedbackSchema = z.object({
  queryId: z.number().int().positive(),
  feedback: z.enum(['helpful', 'needs_improvement']),
});

const MAX_CONCURRENT_ANALYTICS = 3;
let activeAnalyticsWorkflows = 0;

router.use(requireAuth);

async function getLimitsForUser(userId: number) {
  const settings = await getUserWorkspaceSettings(userId);
  return {
    maxRows: settings.maxRows,
    timeoutMs: settings.queryTimeoutMs,
    dataMode: settings.dataMode,
  };
}

async function executeAnalyticsForUser(params: {
  userId: number;
  question: string;
  conversationId: string;
  conversationHistory: ConversationTurn[];
  abortSignal?: AbortSignal;
  onEvent?: (event: GraphStreamEvent) => void;
}): Promise<AgentWorkflowState> {
  const { maxRows, timeoutMs, dataMode } = await getLimitsForUser(params.userId);
  if (dataMode === 'real') {
    const dataset = await getActiveRealDataset(params.userId);
    if (!dataset) {
      return {
        question: params.question,
        conversationId: params.conversationId,
        conversationHistory: params.conversationHistory,
        maxRows,
        timeoutMs,
        abortSignal: params.abortSignal,
        retryCount: 0,
        maxRetries: 0,
        lastError: null,
        executionStatus: 'clarification',
        finalAnswer:
          'No active real dataset is loaded yet. Fetch live real-world data or upload a CSV on Overview / Data Sources, or toggle Demo Data ON in Settings.',
        trace: [],
      };
    }
    return runRealDatasetQueryWorkflow({
      question: params.question,
      conversationId: params.conversationId,
      conversationHistory: params.conversationHistory,
      dataset,
      maxRows,
      abortSignal: params.abortSignal,
      onEvent: params.onEvent,
    });
  }

  const pg = await getDb();
  return runAnalyticsWorkflow({
    pg,
    question: params.question,
    conversationId: params.conversationId,
    conversationHistory: params.conversationHistory,
    maxRows,
    timeoutMs,
    abortSignal: params.abortSignal,
    onEvent: params.onEvent,
  });
}

async function persistQueryHistory(
  userId: number,
  conversationId: string,
  state: Awaited<ReturnType<typeof runAnalyticsWorkflow>>
): Promise<number> {
  const pg = await getDb();
  const validationStatus = state.validation
    ? state.validation.isValid
      ? 'passed'
      : state.validation.securityBlocked
        ? 'blocked'
        : 'failed'
    : state.executionStatus === 'clarification'
      ? 'skipped'
      : state.executionStatus === 'succeeded'
        ? 'passed'
        : state.executionStatus === 'blocked'
          ? 'blocked'
          : 'failed';

  const inserted = await pg.query<{ id: number }>(
    `INSERT INTO app_query_history (
       user_id, conversation_id, question, generated_sql, sql_explanation,
       validation_status, execution_status, execution_time_ms, row_count, retry_count,
       result_summary, result_payload, visualization_config, insights_payload, pipeline_trace
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     RETURNING id`,
    [
      userId,
      conversationId,
      state.question,
      state.generatedSql ?? null,
      state.sqlExplanation ?? null,
      validationStatus,
      state.executionStatus,
      state.executionResult?.executionTimeMs ?? 0,
      state.executionResult?.rows.length ?? 0,
      state.retryCount,
      state.finalAnswer ?? null,
      state.executionResult
        ? JSON.stringify({
          columns: state.executionResult.columns,
          rows: state.executionResult.rows,
          truncated: state.executionResult.truncated,
        })
        : null,
      state.visualization ? JSON.stringify(state.visualization) : null,
      JSON.stringify({
        insights: state.dataAnalysis?.insights ?? [],
        recommendations: state.recommendations ?? [],
        anomalies: state.dataAnalysis?.anomalies ?? [],
      }),
      JSON.stringify(state.trace),
    ]
  );

  return inserted.rows[0].id;
}

function formatWorkflowResponse(
  queryId: number,
  conversationId: string,
  state: Awaited<ReturnType<typeof runAnalyticsWorkflow>>
) {
  return {
    queryId,
    conversationId,
    question: state.question,
    executionStatus: state.executionStatus,
    answer: state.finalAnswer ?? '',
    generatedSql: state.generatedSql ?? null,
    sqlExplanation: state.sqlExplanation ?? null,
    validation: state.validation ?? null,
    executionTimeMs: state.executionResult?.executionTimeMs ?? 0,
    rowCount: state.executionResult?.rows.length ?? 0,
    truncated: state.executionResult?.truncated ?? false,
    retryCount: state.retryCount,
    columns: state.executionResult?.columns ?? [],
    rows: state.executionResult?.rows ?? [],
    visualization: state.visualization ?? null,
    insights: state.dataAnalysis?.insights ?? [],
    anomalies: state.dataAnalysis?.anomalies ?? [],
    recommendations: state.recommendations ?? [],
    pipelineTrace: state.trace,
    createdAt: new Date().toISOString(),
  };
}

function logAnalyticsFailure(
  context: string,
  formatted: { statusCode: number; message: string },
  err: unknown
): void {
  if (formatted.statusCode >= 500 && formatted.statusCode !== 503) {
    console.error(`${context}:`, err);
  } else {
    console.warn(`${context} (${formatted.statusCode}): ${formatted.message}`);
  }
}

router.post('/query', aiRateLimiter, async (req: AuthRequest, res) => {
  const parsed = queryRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid query payload.' });
    return;
  }

  if (activeAnalyticsWorkflows >= MAX_CONCURRENT_ANALYTICS) {
    res.status(503).json({
      error: 'Analytics engine is busy processing other queries. Please retry in a moment.',
    });
    return;
  }

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) {
      abortController.abort();
    }
  });

  activeAnalyticsWorkflows++;
  try {
    const conversationId = parsed.data.conversationId || `conv-${Date.now()}`;
    const history: ConversationTurn[] = parsed.data.conversationHistory ?? [];

    const state = await executeAnalyticsForUser({
      userId: req.user!.id,
      question: parsed.data.question,
      conversationId,
      conversationHistory: history,
      abortSignal: abortController.signal,
    });

    if (abortController.signal.aborted || res.writableEnded || res.destroyed) {
      return;
    }

    const queryId = await persistQueryHistory(req.user!.id, conversationId, state);
    res.json(formatWorkflowResponse(queryId, conversationId, state));
  } catch (err: unknown) {
    if (abortController.signal.aborted) {
      if (!res.writableEnded) res.end();
      return;
    }
    const formatted = formatGeminiError(err, false);
    logAnalyticsFailure('Analytics query error', formatted, err);
    res.status(formatted.statusCode).json({ error: formatted.message });
  } finally {
    activeAnalyticsWorkflows = Math.max(0, activeAnalyticsWorkflows - 1);
  }
});

router.post('/query/stream', aiRateLimiter, async (req: AuthRequest, res) => {
  const parsed = queryRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid query payload.' });
    return;
  }

  if (activeAnalyticsWorkflows >= MAX_CONCURRENT_ANALYTICS) {
    res.status(503).json({
      error: 'Analytics engine is busy processing other queries. Please retry in a moment.',
    });
    return;
  }

  const abortController = new AbortController();
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableFinished) {
      clientClosed = true;
      abortController.abort();
    }
  });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (event: GraphStreamEvent) => {
    if (clientClosed || abortController.signal.aborted || res.writableEnded || res.destroyed) return;
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  // Emit standard SSE comment keepalives during long LLM/DB steps so proxies do not close idle streams
  const heartbeat = setInterval(() => {
    if (!clientClosed && !abortController.signal.aborted && !res.writableEnded && !res.destroyed) {
      res.write(': ping\n\n');
    }
  }, 10000);
  heartbeat.unref();

  activeAnalyticsWorkflows++;
  try {
    const conversationId = parsed.data.conversationId || `conv-${Date.now()}`;
    const history: ConversationTurn[] = parsed.data.conversationHistory ?? [];

    const state = await executeAnalyticsForUser({
      userId: req.user!.id,
      question: parsed.data.question,
      conversationId,
      conversationHistory: history,
      abortSignal: abortController.signal,
      onEvent: sendEvent,
    });

    if (clientClosed || abortController.signal.aborted || res.writableEnded || res.destroyed) {
      return;
    }

    const queryId = await persistQueryHistory(req.user!.id, conversationId, state);
    const payload = formatWorkflowResponse(queryId, conversationId, state);
    sendEvent({ type: 'result', payload });
    if (!res.writableEnded) res.end();
  } catch (err: unknown) {
    if (clientClosed || abortController.signal.aborted) {
      if (!res.writableEnded) res.end();
      return;
    }
    const formatted = formatGeminiError(err, false);
    logAnalyticsFailure('Streaming analytics error', formatted, err);
    sendEvent({ type: 'error', error: formatted.message });
    if (!res.writableEnded) res.end();
  } finally {
    clearInterval(heartbeat);
    activeAnalyticsWorkflows = Math.max(0, activeAnalyticsWorkflows - 1);
  }
});

router.get('/history', async (req: AuthRequest, res) => {
  try {
    const pg = await getDb();
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';

    const params: unknown[] = [req.user!.id];
    const conditions: string[] = ['user_id = $1'];

    if (search) {
      const escapedSearch = search.replace(/[\\%_]/g, '\\$&');
      params.push(`%${escapedSearch}%`);
      conditions.push(
        `(question ILIKE $${params.length} ESCAPE '\\' OR COALESCE(generated_sql, '') ILIKE $${params.length} ESCAPE '\\')`
      );
    }
    if (status && status !== 'all') {
      params.push(status);
      conditions.push(`execution_status = $${params.length}`);
    }

    const result = await pg.query<{
      id: number;
      conversation_id: string;
      question: string;
      generated_sql: string | null;
      sql_explanation: string | null;
      validation_status: string;
      execution_status: string;
      execution_time_ms: number;
      row_count: number;
      retry_count: number;
      result_summary: string | null;
      feedback: string | null;
      created_at: string;
    }>(
      `SELECT id, conversation_id, question, generated_sql, sql_explanation,
              validation_status, execution_status, execution_time_ms, row_count,
              retry_count, result_summary, feedback, created_at::text
       FROM app_query_history
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC, id DESC
       LIMIT 100`,
      params
    );

    res.json({
      items: result.rows.map((r) => ({
        id: r.id,
        conversationId: r.conversation_id,
        question: r.question,
        generatedSql: r.generated_sql,
        sqlExplanation: r.sql_explanation,
        validationStatus: r.validation_status,
        executionStatus: r.execution_status,
        executionTimeMs: r.execution_time_ms,
        rowCount: r.row_count,
        retryCount: r.retry_count,
        resultSummary: r.result_summary,
        feedback: r.feedback,
        createdAt: r.created_at,
      })),
    });
  } catch (err) {
    console.error('History list error:', err);
    res.status(500).json({ error: 'Failed to load query history.' });
  }
});

router.get('/history/:queryId', async (req: AuthRequest, res) => {
  try {
    const queryId = Number(req.params.queryId);
    if (!Number.isInteger(queryId) || queryId <= 0) {
      res.status(400).json({ error: 'Invalid query ID.' });
      return;
    }

    const pg = await getDb();
    const result = await pg.query<{
      id: number;
      conversation_id: string;
      question: string;
      generated_sql: string | null;
      sql_explanation: string | null;
      validation_status: string;
      execution_status: string;
      execution_time_ms: number;
      row_count: number;
      retry_count: number;
      result_summary: string | null;
      result_payload: { columns?: string[]; rows?: Record<string, unknown>[]; truncated?: boolean } | null;
      visualization_config: unknown;
      insights_payload: { insights?: string[]; recommendations?: string[]; anomalies?: string[] } | string[] | null;
      pipeline_trace: unknown;
      feedback: string | null;
      created_at: string;
    }>(
      `SELECT * FROM app_query_history WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [queryId, req.user!.id]
    );

    const r = result.rows[0];
    if (!r) {
      res.status(404).json({ error: 'Query record not found.' });
      return;
    }

    const insightsObj = Array.isArray(r.insights_payload)
      ? { insights: r.insights_payload, recommendations: [], anomalies: [] }
      : {
        insights: r.insights_payload?.insights ?? [],
        recommendations: r.insights_payload?.recommendations ?? [],
        anomalies: r.insights_payload?.anomalies ?? [],
      };

    res.json({
      queryId: r.id,
      conversationId: r.conversation_id,
      question: r.question,
      executionStatus: r.execution_status,
      answer: r.result_summary ?? '',
      generatedSql: r.generated_sql,
      sqlExplanation: r.sql_explanation,
      validation: {
        isValid: r.validation_status === 'passed',
        sanitizedSql: r.generated_sql ?? '',
        errors:
          r.validation_status === 'passed' || r.validation_status === 'skipped'
            ? []
            : ['Validation did not pass.'],
        warnings: [],
        referencedTables: [],
        appliedRowLimit: config.defaultMaxQueryRows,
        securityBlocked: r.validation_status === 'blocked',
      },
      executionTimeMs: r.execution_time_ms,
      rowCount: r.row_count,
      truncated: Boolean(r.result_payload?.truncated),
      retryCount: r.retry_count,
      columns: r.result_payload?.columns ?? [],
      rows: r.result_payload?.rows ?? [],
      visualization: r.visualization_config,
      insights: insightsObj.insights,
      anomalies: insightsObj.anomalies,
      recommendations: insightsObj.recommendations,
      pipelineTrace: Array.isArray(r.pipeline_trace) ? r.pipeline_trace : [],
      feedback: r.feedback,
      createdAt: r.created_at,
    });
  } catch (err) {
    console.error('History detail error:', err);
    res.status(500).json({ error: 'Failed to load query record.' });
  }
});

router.post('/feedback', async (req: AuthRequest, res) => {
  try {
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid feedback payload.' });
      return;
    }

    const pg = await getDb();
    const updated = await pg.query<{ id: number }>(
      `UPDATE app_query_history
       SET feedback = $1
       WHERE id = $2 AND user_id = $3
       RETURNING id`,
      [parsed.data.feedback, parsed.data.queryId, req.user!.id]
    );

    if (updated.rows.length === 0) {
      res.status(404).json({ error: 'Query record not found.' });
      return;
    }

    res.json({ ok: true, queryId: parsed.data.queryId, feedback: parsed.data.feedback });
  } catch (err) {
    console.error('Feedback error:', err);
    res.status(500).json({ error: 'Failed to save feedback.' });
  }
});

export default router;
