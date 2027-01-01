import { Router } from 'express';
import { getDb } from '../db/pglite.ts';
import {
  buildRealDatasetDashboardSummary,
  getCachedDashboardInsights,
} from '../agents/realDataAgent.ts';
import {
  getActiveRealDataset,
  getUserWorkspaceSettings,
} from '../db/realDatasets.ts';
import { requireAuth, type AuthRequest } from '../core/auth.ts';

const router = Router();

router.use(requireAuth);

router.get('/overview', async (req: AuthRequest, res) => {
  try {
    const pg = await getDb();
    const settings = await getUserWorkspaceSettings(req.user!.id);

    const recentQueriesRes = await pg.query<{
      id: number;
      question: string;
      execution_status: string;
      execution_time_ms: number;
      row_count: number;
      result_summary: string | null;
      created_at: string;
    }>(
      `SELECT id, question, execution_status, execution_time_ms, row_count, result_summary, created_at::text
       FROM app_query_history
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 6`,
      [req.user!.id]
    );

    const recentQueries = recentQueriesRes.rows.map((r) => ({
      id: r.id,
      question: r.question,
      executionStatus: r.execution_status,
      executionTimeMs: r.execution_time_ms,
      rowCount: r.row_count,
      resultSummary: r.result_summary,
      createdAt: r.created_at,
    }));

    if (settings.dataMode === 'real') {
      const dataset = await getActiveRealDataset(req.user!.id);
      if (!dataset) {
        res.json({
          dataMode: 'real',
          hasData: false,
          kpis: null,
          realSummary: null,
          availableYears: [],
          dateRangeLabel: null,
          recentQueries,
        });
        return;
      }

      const realSummary = buildRealDatasetDashboardSummary(dataset);
      res.json({
        dataMode: 'real',
        hasData: true,
        kpis: null,
        realSummary,
        availableYears: [],
        dateRangeLabel: dataset.sourceLabel,
        recentQueries,
      });
      return;
    }

    // Demo Data Mode: compute KPIs and dynamic timeframe metadata directly from PostgreSQL
    const kpiRes = await pg.query<{
      total_revenue: string;
      total_orders: string;
      avg_order_value: string;
      completed_orders: string;
      min_order_date: string | null;
      max_order_date: string | null;
    }>(`
      SELECT
        COALESCE(ROUND(SUM(total_amount) FILTER (WHERE order_status <> 'Cancelled'), 2), 0)::text AS total_revenue,
        COUNT(*) FILTER (WHERE order_status <> 'Cancelled')::text AS total_orders,
        COALESCE(ROUND(AVG(total_amount) FILTER (WHERE order_status <> 'Cancelled'), 2), 0)::text AS avg_order_value,
        COUNT(*) FILTER (WHERE order_status = 'Completed')::text AS completed_orders,
        MIN(order_date)::text AS min_order_date,
        MAX(order_date)::text AS max_order_date
      FROM orders
    `);

    const yearsRes = await pg.query<{ yr: string }>(`
      SELECT DISTINCT EXTRACT(YEAR FROM order_date)::int::text AS yr
      FROM orders
      WHERE order_status <> 'Cancelled'
      ORDER BY yr DESC
    `);

    const custRes = await pg.query<{
      total_customers: string;
      new_customers_latest_year: string;
      active_buyers: string;
      latest_year: string;
    }>(`
      WITH latest AS (
        SELECT COALESCE(MAX(EXTRACT(YEAR FROM order_date))::int, 2026) AS yr FROM orders
      )
      SELECT
        COUNT(*)::text AS total_customers,
        COUNT(*) FILTER (WHERE EXTRACT(YEAR FROM created_at)::int = (SELECT yr FROM latest))::text AS new_customers_latest_year,
        (SELECT COUNT(DISTINCT customer_id) FROM orders WHERE order_status <> 'Cancelled')::text AS active_buyers,
        (SELECT yr::text FROM latest) AS latest_year
      FROM customers
    `);

    const yoyRes = await pg.query<{
      rev_cur: string;
      rev_prev: string;
      ord_cur: string;
      ord_prev: string;
      aov_cur: string;
      aov_prev: string;
    }>(`
      WITH bounds AS (
        SELECT
          COALESCE(MAX(order_date), DATE '2026-11-20') AS max_dt
        FROM orders
        WHERE order_status <> 'Cancelled'
      )
      SELECT
        COALESCE(ROUND(SUM(total_amount) FILTER (
          WHERE order_status <> 'Cancelled'
            AND order_date >= DATE_TRUNC('year', (SELECT max_dt FROM bounds))
            AND order_date <= (SELECT max_dt FROM bounds)
        ), 2), 0)::text AS rev_cur,
        COALESCE(ROUND(SUM(total_amount) FILTER (
          WHERE order_status <> 'Cancelled'
            AND order_date >= DATE_TRUNC('year', (SELECT max_dt FROM bounds)) - INTERVAL '1 year'
            AND order_date <= (SELECT max_dt FROM bounds) - INTERVAL '1 year'
        ), 2), 0)::text AS rev_prev,
        COUNT(*) FILTER (
          WHERE order_status <> 'Cancelled'
            AND order_date >= DATE_TRUNC('year', (SELECT max_dt FROM bounds))
            AND order_date <= (SELECT max_dt FROM bounds)
        )::text AS ord_cur,
        COUNT(*) FILTER (
          WHERE order_status <> 'Cancelled'
            AND order_date >= DATE_TRUNC('year', (SELECT max_dt FROM bounds)) - INTERVAL '1 year'
            AND order_date <= (SELECT max_dt FROM bounds) - INTERVAL '1 year'
        )::text AS ord_prev,
        COALESCE(ROUND(AVG(total_amount) FILTER (
          WHERE order_status <> 'Cancelled'
            AND order_date >= DATE_TRUNC('year', (SELECT max_dt FROM bounds))
            AND order_date <= (SELECT max_dt FROM bounds)
        ), 2), 0)::text AS aov_cur,
        COALESCE(ROUND(AVG(total_amount) FILTER (
          WHERE order_status <> 'Cancelled'
            AND order_date >= DATE_TRUNC('year', (SELECT max_dt FROM bounds)) - INTERVAL '1 year'
            AND order_date <= (SELECT max_dt FROM bounds) - INTERVAL '1 year'
        ), 2), 0)::text AS aov_prev
      FROM orders
    `);

    const k = kpiRes.rows[0];
    const c = custRes.rows[0];
    const y = yoyRes.rows[0];

    const revCur = Number(y.rev_cur);
    const revPrev = Number(y.rev_prev);
    const ordCur = Number(y.ord_cur);
    const ordPrev = Number(y.ord_prev);
    const aovCur = Number(y.aov_cur);
    const aovPrev = Number(y.aov_prev);

    const pctDelta = (cur: number, prev: number) =>
      prev > 0 ? Number((((cur - prev) / prev) * 100).toFixed(1)) : 0;

    const dateRangeLabel =
      k.min_order_date && k.max_order_date
        ? `${k.min_order_date.slice(0, 7)} – ${k.max_order_date.slice(0, 7)}`
        : null;

    res.json({
      dataMode: 'demo',
      hasData: true,
      availableYears: yearsRes.rows.map((r) => r.yr),
      dateRangeLabel,
      latestYear: c.latest_year,
      realSummary: null,
      kpis: {
        totalRevenue: Number(k.total_revenue),
        revenueGrowthPct: pctDelta(revCur, revPrev),
        totalOrders: Number(k.total_orders),
        ordersGrowthPct: pctDelta(ordCur, ordPrev),
        totalCustomers: Number(c.total_customers),
        newCustomers2026: Number(c.new_customers_latest_year),
        activeBuyers: Number(c.active_buyers),
        avgOrderValue: Number(k.avg_order_value),
        aovGrowthPct: pctDelta(aovCur, aovPrev),
      },
      recentQueries,
    });
  } catch (err) {
    console.error('Dashboard overview error:', err);
    res.status(500).json({ error: 'Failed to load executive KPIs from PostgreSQL.' });
  }
});

router.get('/insights', async (req: AuthRequest, res) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const settings = await getUserWorkspaceSettings(req.user!.id);

    if (settings.dataMode === 'real') {
      const dataset = await getActiveRealDataset(req.user!.id);
      if (!dataset) {
        res.json({
          dataMode: 'real',
          hasData: false,
          datasetName: null,
          summary: null,
          insights: [],
          suggestedPrompts: [],
          source: 'statistical',
        });
        return;
      }

      if (!forceRefresh && dataset.geminiBrief && dataset.suggestedPrompts.length > 0) {
        res.json({
          dataMode: 'real',
          hasData: true,
          datasetName: dataset.name,
          summary: dataset.geminiBrief,
          insights: dataset.geminiInsights,
          suggestedPrompts: dataset.suggestedPrompts,
          source: 'gemini',
        });
        return;
      }

      const fresh = await getCachedDashboardInsights({
        cacheKey: `real:${req.user!.id}:${dataset.id}`,
        forceRefresh,
        name: dataset.name,
        sourceLabel: dataset.sourceLabel,
        columns: dataset.columns,
        rows: dataset.rows,
      });

      if (fresh.source === 'gemini') {
        const pg = await getDb();
        await pg.query(
          `UPDATE app_custom_datasets
           SET gemini_brief = $1, gemini_insights = $2, suggested_prompts = $3
           WHERE id = $4 AND user_id = $5`,
          [
            fresh.summary,
            JSON.stringify(fresh.insights),
            JSON.stringify(fresh.suggestedPrompts),
            dataset.id,
            req.user!.id,
          ]
        );
      }

      res.json({
        dataMode: 'real',
        hasData: true,
        datasetName: dataset.name,
        ...fresh,
      });
      return;
    }

    // Demo mode live Gemini insights over current regional + monthly PostgreSQL data
    const pg = await getDb();
    const regRes = await pg.query<Record<string, unknown>>(`
      SELECT
        c.region,
        COUNT(DISTINCT c.customer_id)::int AS customers,
        COUNT(o.order_id)::int AS orders,
        COALESCE(ROUND(SUM(o.total_amount), 2), 0)::float AS revenue
      FROM customers c
      LEFT JOIN orders o ON c.customer_id = o.customer_id AND o.order_status <> 'Cancelled'
      GROUP BY c.region
      ORDER BY revenue DESC
    `);

    const fresh = await getCachedDashboardInsights({
      cacheKey: `demo:${req.user!.id}`,
      forceRefresh,
      name: 'Demo E-Commerce Warehouse (PostgreSQL)',
      sourceLabel: 'PostgreSQL Regional & Order Warehouse',
      columns: ['region', 'customers', 'orders', 'revenue'],
      rows: regRes.rows,
    });

    res.json({
      dataMode: 'demo',
      hasData: true,
      datasetName: 'Demo E-Commerce Warehouse',
      ...fresh,
    });
  } catch (err) {
    console.error('Dashboard insights error:', err);
    res.status(500).json({ error: 'Unable to generate live Gemini insights.' });
  }
});

router.get('/revenue', async (req: AuthRequest, res) => {
  try {
    const settings = await getUserWorkspaceSettings(req.user!.id);
    if (settings.dataMode === 'real') {
      const dataset = await getActiveRealDataset(req.user!.id);
      if (!dataset) {
        res.json({ dataMode: 'real', hasData: false, series: [] });
        return;
      }
      const summary = buildRealDatasetDashboardSummary(dataset);
      res.json({
        dataMode: 'real',
        hasData: true,
        series: summary.series.map((s) => ({
          month: s.label,
          revenue: s.value,
          orders: s.secondary ?? 0,
        })),
      });
      return;
    }

    const pg = await getDb();
    const year = typeof req.query.year === 'string' ? req.query.year : 'all';
    const region = typeof req.query.region === 'string' ? req.query.region : 'all';
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';

    const params: unknown[] = [];
    const conditions: string[] = ["o.order_status <> 'Cancelled'"];

    if (/^\d{4}$/.test(year)) {
      params.push(Number(year));
      conditions.push(`EXTRACT(YEAR FROM o.order_date) = $${params.length}`);
    }
    if (region && region !== 'all') {
      params.push(region);
      conditions.push(`c.region = $${params.length}`);
    }
    if (category && category !== 'all') {
      params.push(category);
      conditions.push(`p.category = $${params.length}`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const sql =
      category && category !== 'all'
        ? `
          SELECT
            TO_CHAR(DATE_TRUNC('month', o.order_date), 'YYYY-MM') AS month,
            ROUND(SUM(oi.quantity * oi.unit_price), 2)::float AS revenue,
            COUNT(DISTINCT o.order_id)::int AS orders,
            ROUND(SUM(oi.quantity * oi.unit_price) / NULLIF(COUNT(DISTINCT o.order_id), 0), 2)::float AS avg_order_value,
            ROUND(SUM(oi.quantity * (oi.unit_price - p.cost)), 2)::float AS gross_profit
          FROM orders o
          JOIN customers c ON o.customer_id = c.customer_id
          JOIN order_items oi ON o.order_id = oi.order_id
          JOIN products p ON oi.product_id = p.product_id
          ${whereClause}
          GROUP BY 1
          ORDER BY 1 ASC
        `
        : `
          SELECT
            TO_CHAR(DATE_TRUNC('month', o.order_date), 'YYYY-MM') AS month,
            ROUND(SUM(o.total_amount), 2)::float AS revenue,
            COUNT(o.order_id)::int AS orders,
            ROUND(AVG(o.total_amount), 2)::float AS avg_order_value
          FROM orders o
          JOIN customers c ON o.customer_id = c.customer_id
          ${whereClause}
          GROUP BY 1
          ORDER BY 1 ASC
        `;

    const result = await pg.query(sql, params);
    res.json({ dataMode: 'demo', hasData: true, series: result.rows });
  } catch (err) {
    console.error('Dashboard revenue error:', err);
    res.status(500).json({ error: 'Failed to load revenue analytics.' });
  }
});

router.get('/products', async (req: AuthRequest, res) => {
  try {
    const settings = await getUserWorkspaceSettings(req.user!.id);
    if (settings.dataMode === 'real') {
      const dataset = await getActiveRealDataset(req.user!.id);
      res.json({
        dataMode: 'real',
        hasData: Boolean(dataset),
        products: [],
        categories: [],
        realSummary: dataset ? buildRealDatasetDashboardSummary(dataset) : null,
      });
      return;
    }

    const pg = await getDb();
    const year = typeof req.query.year === 'string' ? req.query.year : 'all';
    const region = typeof req.query.region === 'string' ? req.query.region : 'all';
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.floor(rawLimit), 3), 24)
      : 8;

    const params: unknown[] = [];
    const conditions: string[] = ["o.order_status <> 'Cancelled'"];

    if (/^\d{4}$/.test(year)) {
      params.push(Number(year));
      conditions.push(`EXTRACT(YEAR FROM o.order_date) = $${params.length}`);
    }
    if (region && region !== 'all') {
      params.push(region);
      conditions.push(`c.region = $${params.length}`);
    }
    if (category && category !== 'all') {
      params.push(category);
      conditions.push(`p.category = $${params.length}`);
    }

    params.push(limit);

    const result = await pg.query(
      `SELECT
         p.product_id,
         p.product_name,
         p.category,
         p.price::float AS unit_price,
         p.stock_quantity::int AS stock_quantity,
         SUM(oi.quantity)::int AS units_sold,
         ROUND(SUM(oi.quantity * oi.unit_price), 2)::float AS revenue,
         ROUND(SUM(oi.quantity * (oi.unit_price - p.cost)), 2)::float AS gross_profit,
         ROUND(
           CASE WHEN SUM(oi.quantity * oi.unit_price) > 0
             THEN (SUM(oi.quantity * (oi.unit_price - p.cost)) / SUM(oi.quantity * oi.unit_price)) * 100
             ELSE 0
           END, 1
         )::float AS margin_pct
       FROM order_items oi
       JOIN products p ON oi.product_id = p.product_id
       JOIN orders o ON oi.order_id = o.order_id
       JOIN customers c ON o.customer_id = c.customer_id
       WHERE ${conditions.join(' AND ')}
       GROUP BY p.product_id, p.product_name, p.category, p.price, p.stock_quantity
       ORDER BY revenue DESC
       LIMIT $${params.length}`,
      params
    );

    const categoriesRes = await pg.query<{ category: string }>(
      'SELECT DISTINCT category FROM products ORDER BY category ASC'
    );

    res.json({
      dataMode: 'demo',
      hasData: true,
      products: result.rows,
      categories: categoriesRes.rows.map((r) => r.category),
    });
  } catch (err) {
    console.error('Dashboard products error:', err);
    res.status(500).json({ error: 'Failed to load product analytics.' });
  }
});

router.get('/regions', async (req: AuthRequest, res) => {
  try {
    const settings = await getUserWorkspaceSettings(req.user!.id);
    if (settings.dataMode === 'real') {
      const dataset = await getActiveRealDataset(req.user!.id);
      if (!dataset) {
        res.json({ dataMode: 'real', hasData: false, regions: [], categories: [] });
        return;
      }
      const summary = buildRealDatasetDashboardSummary(dataset);
      res.json({
        dataMode: 'real',
        hasData: true,
        regions: summary.segments.map((s) => ({
          region: s.label,
          customers: 1,
          orders: 1,
          revenue: s.value,
          avg_order_value: s.value,
        })),
        categories: [],
      });
      return;
    }

    const pg = await getDb();
    const year = typeof req.query.year === 'string' ? req.query.year : 'all';
    const region = typeof req.query.region === 'string' ? req.query.region : 'all';
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';

    const params: unknown[] = [];
    const conditions: string[] = ["o.order_status <> 'Cancelled'"];

    if (/^\d{4}$/.test(year)) {
      params.push(Number(year));
      conditions.push(`EXTRACT(YEAR FROM o.order_date) = $${params.length}`);
    }
    if (category && category !== 'all') {
      params.push(category);
      conditions.push(`p.category = $${params.length}`);
    }

    const sql =
      category && category !== 'all'
        ? `
          SELECT
            c.region,
            COUNT(DISTINCT c.customer_id)::int AS customers,
            COUNT(DISTINCT o.order_id)::int AS orders,
            COALESCE(ROUND(SUM(oi.quantity * oi.unit_price), 2), 0)::float AS revenue,
            COALESCE(ROUND(SUM(oi.quantity * oi.unit_price) / NULLIF(COUNT(DISTINCT o.order_id), 0), 2), 0)::float AS avg_order_value
          FROM customers c
          JOIN orders o ON c.customer_id = o.customer_id
          JOIN order_items oi ON o.order_id = oi.order_id
          JOIN products p ON oi.product_id = p.product_id
          WHERE ${conditions.join(' AND ')}
          GROUP BY c.region
          ORDER BY revenue DESC
        `
        : `
          SELECT
            c.region,
            COUNT(DISTINCT c.customer_id)::int AS customers,
            COUNT(o.order_id)::int AS orders,
            COALESCE(ROUND(SUM(o.total_amount), 2), 0)::float AS revenue,
            COALESCE(ROUND(AVG(o.total_amount), 2), 0)::float AS avg_order_value
          FROM customers c
          LEFT JOIN orders o ON c.customer_id = o.customer_id AND ${conditions.join(' AND ')}
          GROUP BY c.region
          ORDER BY revenue DESC
        `;

    const result = await pg.query(sql, params);

    const catParams: unknown[] = [];
    const catConditions: string[] = ["o.order_status <> 'Cancelled'"];
    if (/^\d{4}$/.test(year)) {
      catParams.push(Number(year));
      catConditions.push(`EXTRACT(YEAR FROM o.order_date) = $${catParams.length}`);
    }
    if (region && region !== 'all') {
      catParams.push(region);
      catConditions.push(`c.region = $${catParams.length}`);
    }

    const catBreakdown = await pg.query(
      `SELECT
         p.category,
         COALESCE(ROUND(SUM(oi.quantity * oi.unit_price), 2), 0)::float AS revenue,
         SUM(oi.quantity)::int AS units_sold
       FROM order_items oi
       JOIN products p ON oi.product_id = p.product_id
       JOIN orders o ON oi.order_id = o.order_id
       JOIN customers c ON o.customer_id = c.customer_id
       WHERE ${catConditions.join(' AND ')}
       GROUP BY p.category
       ORDER BY revenue DESC`,
      catParams
    );

    res.json({
      dataMode: 'demo',
      hasData: true,
      regions: result.rows,
      categories: catBreakdown.rows,
    });
  } catch (err) {
    console.error('Dashboard regions error:', err);
    res.status(500).json({ error: 'Failed to load regional sales analytics.' });
  }
});

export default router;
