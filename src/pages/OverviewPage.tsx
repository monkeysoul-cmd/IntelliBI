import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, ArrowUpRight, Bot, TrendingDown, TrendingUp } from 'lucide-react';
import { dashboardApi } from '../services/api';
import type {
  DashboardKpis,
  ProductMetricRow,
  RecentQuerySummary,
  RegionMetricRow,
  RevenueSeriesPoint,
} from '../types/api';
import { Badge, Button, Skeleton, Surface } from '../components/ui/Primitives';
import {
  formatCurrency,
  formatDateTime,
  formatNumber,
  formatPercent,
} from '../utils/formatters';

const QUICK_SUGGESTIONS = [
  'What was our total revenue this month?',
  'Which products generated the highest revenue?',
  'Compare sales between the last two quarters.',
  'Which region has the highest customer acquisition?',
  'Show monthly revenue trends for the previous year.',
  'Identify customers whose purchases have declined.',
];

type OverviewMetric = 'revenue' | 'orders' | 'avg_order_value';

interface OverviewTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: Array<{ payload?: RevenueSeriesPoint }>;
}

function OverviewTooltip({ active, label, payload }: OverviewTooltipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  return (
    <div className="rounded-lg border border-[#0f172a]/[0.1] dark:border-[#eef2f8]/[0.12] bg-white/95 dark:bg-[#121722]/95 backdrop-blur-sm px-3 py-2.5 text-xs text-[#0f172a] dark:text-[#eef2f8] shadow-[0_8px_24px_rgba(17,24,39,0.12)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] min-w-[180px]">
      <div className="font-mono text-[11px] text-[#64748b] dark:text-[#9aa5b8] mb-2 pb-1.5 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
        {String(label ?? row.month)}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#475569] dark:text-[#9aa5b8]">Revenue</span>
          <span className="font-mono tabular-nums font-medium">{formatCurrency(row.revenue)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#475569] dark:text-[#9aa5b8]">Orders</span>
          <span className="font-mono tabular-nums">{formatNumber(row.orders)}</span>
        </div>
        {typeof row.avg_order_value === 'number' && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#475569] dark:text-[#9aa5b8]">Avg order</span>
            <span className="font-mono tabular-nums">{formatCurrency(row.avg_order_value)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function OverviewPage() {
  const navigate = useNavigate();

  const [yearFilter, setYearFilter] = useState<'all' | '2026' | '2025'>('all');
  const [chartMetric, setChartMetric] = useState<OverviewMetric>('revenue');
  const [kpis, setKpis] = useState<DashboardKpis | null>(null);
  const [recentQueries, setRecentQueries] = useState<RecentQuerySummary[]>([]);
  const [revenueSeries, setRevenueSeries] = useState<RevenueSeriesPoint[]>([]);
  const [topProducts, setTopProducts] = useState<ProductMetricRow[]>([]);
  const [regions, setRegions] = useState<RegionMetricRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([
      dashboardApi.getOverview(),
      dashboardApi.getRevenue({ year: yearFilter }),
      dashboardApi.getProducts({ year: yearFilter, limit: 6 }),
      dashboardApi.getRegions({ year: yearFilter }),
    ])
      .then(([overviewRes, revRes, prodRes, regRes]) => {
        if (!active) return;
        setKpis(overviewRes.kpis);
        setRecentQueries(overviewRes.recentQueries ?? []);
        setRevenueSeries(revRes.series ?? []);
        setTopProducts(prodRes.products ?? []);
        setRegions(regRes.regions ?? []);
      })
      .catch(() => {
        if (active) setError('Unable to load PostgreSQL dashboard metrics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [yearFilter]);

  const kpiCards = kpis
    ? [
        {
          label: 'Total revenue',
          value: formatCurrency(kpis.totalRevenue),
          delta: kpis.revenueGrowthPct,
          meta: 'vs prior year',
        },
        {
          label: 'Total orders',
          value: formatNumber(kpis.totalOrders),
          delta: kpis.ordersGrowthPct,
          meta: 'vs prior year',
        },
        {
          label: 'Active customers',
          value: formatNumber(kpis.totalCustomers),
          delta: null,
          meta: `${kpis.activeBuyers} buyers · ${kpis.newCustomers2026} new in 2026`,
        },
        {
          label: 'Average order value',
          value: formatCurrency(kpis.avgOrderValue),
          delta: kpis.aovGrowthPct,
          meta: 'vs prior year',
        },
      ]
    : [];

  const totalRegionalRev =
    regions.reduce((sum, r) => sum + (Number(r.revenue) || 0), 0) || 1;

  const trajectoryStats = useMemo(() => {
    if (revenueSeries.length === 0) {
      return { average: 0, peakLabel: '', peakValue: 0 };
    }
    let sum = 0;
    let peak = revenueSeries[0];
    let peakVal = Number(peak[chartMetric] ?? 0);
    for (const point of revenueSeries) {
      const v = Number(point[chartMetric] ?? 0);
      sum += v;
      if (v > peakVal) {
        peakVal = v;
        peak = point;
      }
    }
    return {
      average: sum / revenueSeries.length,
      peakLabel: peak.month,
      peakValue: peakVal,
    };
  }, [revenueSeries, chartMetric]);

  const formatChartVal = (val: number, compact = false) => {
    if (chartMetric === 'orders') return formatNumber(val, compact);
    return formatCurrency(val, compact);
  };

  const maxProductRev = topProducts[0]?.revenue || 1;

  return (
    <div className="space-y-6 animate-enter">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
        <div>
          <h1 className="text-2xl sm:text-3xl font-medium text-[#0f172a] dark:text-[#eef2f8]">
            Executive overview
          </h1>
          <p className="text-sm text-[#475569] dark:text-[#9aa5b8] mt-1">
            PostgreSQL telemetry ·{' '}
            <span className="font-mono text-xs text-[#64748b] dark:text-[#6e7b91]">
              Dec 2024 – Nov 2026
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            className="inline-flex items-center p-1 rounded-lg bg-[#ebeef4] dark:bg-[#19202e] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]"
            role="tablist"
            aria-label="Overview timeframe filter"
          >
            {(['all', '2026', '2025'] as const).map((yr) => (
              <button
                key={yr}
                type="button"
                role="tab"
                aria-selected={yearFilter === yr}
                onClick={() => setYearFilter(yr)}
                className={`h-7 px-3 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  yearFilter === yr
                    ? 'bg-white dark:bg-[#121722] text-[#0f172a] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(17,24,39,0.05)] dark:shadow-none'
                    : 'text-[#64748b] hover:text-[#0f172a] dark:text-[#6e7b91] dark:hover:text-[#eef2f8]'
                }`}
              >
                {yr === 'all' ? 'All time' : yr}
              </button>
            ))}
          </div>

          <Button variant="primary" size="sm" onClick={() => navigate('/analyst')}>
            <Bot className="w-4 h-4" strokeWidth={1.5} />
            <span>Ask AI Analyst</span>
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-[#fef2f2] dark:bg-[#f87171]/10 border border-[#dc2626]/20 dark:border-[#f87171]/25 text-xs text-[#dc2626] dark:text-[#f87171]"
        >
          {error}
        </div>
      )}

      {/* 4-Column Stat Cards — clean numbers, labels, and explicit comparison context */}
      <section
        aria-label="Key performance indicators"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 stagger-1"
      >
        {loading
          ? Array.from({ length: 4 }).map((_, i) => (
              <Surface key={i} className="p-5 space-y-3">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-7 w-32" />
                <Skeleton className="h-3 w-28" />
              </Surface>
            ))
          : kpiCards.map((card, idx) => (
              <Surface
                key={card.label}
                hover
                className="p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#64748b] dark:text-[#6e7b91]">
                      {card.label}
                    </span>
                    {idx === 0 && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2563eb] dark:bg-[#3b82f6]" />
                    )}
                  </div>
                  <div className="text-2xl sm:text-[28px] leading-none font-medium font-mono tabular-nums text-[#0f172a] dark:text-[#eef2f8]">
                    {card.value}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs pt-2 border-t border-[#0f172a]/[0.06] dark:border-[#eef2f8]/[0.06]">
                  {card.delta !== null ? (
                    <>
                      <span
                        className={`inline-flex items-center gap-1 font-mono tabular-nums font-medium ${
                          card.delta >= 0
                            ? 'text-[#047857] dark:text-[#34d399]'
                            : 'text-[#dc2626] dark:text-[#f87171]'
                        }`}
                      >
                        {card.delta >= 0 ? (
                          <TrendingUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                        ) : (
                          <TrendingDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                        )}
                        {formatPercent(card.delta)}
                      </span>
                      <span className="text-[#64748b] dark:text-[#6e7b91]">{card.meta}</span>
                    </>
                  ) : (
                    <span className="text-[#64748b] dark:text-[#6e7b91] font-mono tabular-nums">
                      {card.meta}
                    </span>
                  )}
                </div>
              </Surface>
            ))}
      </section>

      {/* Primary Visual Band: Dominant Trajectory Chart + Narrower Regional Territory Ledger */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch stagger-2">
        <Surface variant="elevated" className="xl:col-span-8 p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                  {chartMetric === 'revenue'
                    ? 'Revenue trajectory'
                    : chartMetric === 'orders'
                      ? 'Order volume trajectory'
                      : 'Average order value'}
                </h2>
                {revenueSeries.length > 0 && (
                  <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono tabular-nums bg-[#ebeef4] dark:bg-[#19202e] text-[#475569] dark:text-[#9aa5b8]">
                    Peak {trajectoryStats.peakLabel}: {formatChartVal(trajectoryStats.peakValue)}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                Monthly non-cancelled performance · dashed line indicates period mean
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div
                className="inline-flex items-center p-0.5 rounded-lg bg-[#ebeef4] dark:bg-[#19202e] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]"
                role="tablist"
                aria-label="Trajectory metric selector"
              >
                {(
                  [
                    { id: 'revenue', label: 'Revenue' },
                    { id: 'orders', label: 'Orders' },
                    { id: 'avg_order_value', label: 'Avg order' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={chartMetric === m.id}
                    onClick={() => setChartMetric(m.id)}
                    className={`h-6 px-2.5 text-[11px] font-medium rounded-md transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                      chartMetric === m.id
                        ? 'bg-white dark:bg-[#121722] text-[#0f172a] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(17,24,39,0.05)] dark:shadow-none'
                        : 'text-[#64748b] hover:text-[#0f172a] dark:text-[#6e7b91] dark:hover:text-[#eef2f8]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  navigate(
                    `/analyst?q=${encodeURIComponent('Show monthly revenue trends for the previous year.')}`
                  )
                }
                className="hidden md:inline-flex items-center gap-1 text-xs font-medium text-[#2563eb] dark:text-[#3b82f6] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Inspect</span>
                <ArrowUpRight className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {loading ? (
            <Skeleton className="h-80 w-full" />
          ) : revenueSeries.length === 0 ? (
            <div className="h-80 w-full flex items-center justify-center text-xs text-[#64748b] dark:text-[#6e7b91]">
              No revenue records for selected period
            </div>
          ) : (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueSeries} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="overviewRevGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="currentColor"
                    className="text-[#0f172a]/[0.08] dark:text-[#eef2f8]/[0.08]"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: 'currentColor' }}
                    className="text-[#64748b] dark:text-[#6e7b91] font-mono"
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v) => formatChartVal(Number(v), true)}
                    tick={{ fontSize: 11, fill: 'currentColor' }}
                    className="text-[#64748b] dark:text-[#6e7b91] font-mono"
                    axisLine={false}
                    tickLine={false}
                    width={58}
                  />
                  <Tooltip content={<OverviewTooltip />} />
                  {trajectoryStats.average > 0 && (
                    <ReferenceLine
                      y={trajectoryStats.average}
                      stroke="currentColor"
                      strokeDasharray="4 4"
                      className="text-[#64748b]/45 dark:text-[#6e7b91]/45"
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey={chartMetric}
                    stroke="#2563eb"
                    strokeWidth={2}
                    fill="url(#overviewRevGrad)"
                    activeDot={{ r: 4, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 2 }}
                    animationDuration={450}
                    animationEasing="ease-out"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Surface>

        <Surface className="xl:col-span-4 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-2 mb-5">
              <div>
                <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                  Regional revenue
                </h2>
                <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                  Share and average order value by territory
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/dashboards')}
                className="text-xs font-medium text-[#475569] dark:text-[#9aa5b8] hover:text-[#0f172a] dark:hover:text-[#eef2f8] whitespace-nowrap cursor-pointer transition-colors duration-150"
              >
                Explore
              </button>
            </div>

            {loading ? (
              <div className="space-y-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : regions.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#64748b] dark:text-[#6e7b91]">
                No regional records available
              </div>
            ) : (
              <div className="space-y-4">
                {regions.map((r, idx) => {
                  const rev = Number(r.revenue) || 0;
                  const share = totalRegionalRev > 0 ? (rev / totalRegionalRev) * 100 : 0;
                  return (
                    <div key={r.region} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-medium text-[#0f172a] dark:text-[#eef2f8] flex items-center gap-2">
                          <span className="text-[11px] font-mono tabular-nums text-[#64748b] dark:text-[#6e7b91] w-3">
                            {idx + 1}
                          </span>
                          <span>{r.region}</span>
                        </span>
                        <span className="font-mono tabular-nums font-medium text-[#0f172a] dark:text-[#eef2f8]">
                          {formatCurrency(rev)}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#ebeef4] dark:bg-[#19202e] overflow-hidden">
                        <div
                          className={`h-full w-full origin-left rounded-full transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            idx === 0
                              ? 'bg-[#2563eb] dark:bg-[#3b82f6]'
                              : 'bg-[#94a3b8] dark:bg-[#475569]'
                          }`}
                          style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, share / 100))})` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs text-[#64748b] dark:text-[#6e7b91] font-mono tabular-nums">
                        <span>
                          {r.customers} accounts · {r.orders} orders · AOV {formatCurrency(r.avg_order_value)}
                        </span>
                        <span>{share.toFixed(1)}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Surface>
      </section>

      {/* Secondary Strip: Top Products Table + Recent Inquiries */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 stagger-3">
        <Surface className="xl:col-span-7 p-6">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                Top products by revenue
              </h2>
              <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                Line-item realized sales and gross margin
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/dashboards')}
              className="text-xs font-medium text-[#475569] dark:text-[#9aa5b8] hover:text-[#0f172a] dark:hover:text-[#eef2f8] whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150"
            >
              View catalog
            </button>
          </div>

          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] text-xs font-mono text-[#64748b] dark:text-[#6e7b91]">
                    <th className="pb-2 font-normal">Product</th>
                    <th className="pb-2 px-3 text-right font-normal">Units</th>
                    <th className="pb-2 px-3 text-right font-normal">Margin</th>
                    <th className="pb-2 pl-3 text-right font-normal">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0f172a]/[0.06] dark:divide-[#eef2f8]/[0.06] text-xs">
                  {topProducts.map((p, idx) => {
                    const widthPct = Math.max(8, Math.min(100, (p.revenue / maxProductRev) * 100));
                    return (
                      <tr
                        key={p.product_id}
                        className="hover:bg-[#ebeef4]/60 dark:hover:bg-[#19202e]/60 transition-colors duration-150"
                      >
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-3">
                            <span className="w-5 text-xs font-mono tabular-nums text-[#64748b] dark:text-[#6e7b91] shrink-0">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-medium text-[#0f172a] dark:text-[#eef2f8] truncate">
                                {p.product_name}
                              </p>
                              <div className="flex items-center gap-2 mt-1">
                                <span className="text-[11px] text-[#64748b] dark:text-[#6e7b91]">
                                  {p.category}
                                </span>
                                <span className="hidden sm:inline-block w-16 h-1 rounded-full bg-[#ebeef4] dark:bg-[#19202e] overflow-hidden">
                                  <span
                                    className="block h-full rounded-full bg-[#2563eb]/70 dark:bg-[#3b82f6]/70"
                                    style={{ width: `${widthPct}%` }}
                                  />
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#475569] dark:text-[#9aa5b8]">
                          {formatNumber(p.units_sold)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#047857] dark:text-[#34d399]">
                          {Number.isFinite(p.margin_pct) ? p.margin_pct.toFixed(1) : '0.0'}%
                        </td>
                        <td className="py-3 pl-3 text-right font-mono tabular-nums font-medium text-[#0f172a] dark:text-[#eef2f8]">
                          {formatCurrency(p.revenue)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Surface>

        <Surface className="xl:col-span-5 p-6">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                Recent queries
              </h2>
              <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                Audit trail and latency
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/history')}
              className="text-xs font-medium text-[#475569] dark:text-[#9aa5b8] hover:text-[#0f172a] dark:hover:text-[#eef2f8] whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150"
            >
              View all
            </button>
          </div>

          {recentQueries.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#64748b] dark:text-[#6e7b91]">
              No queries logged yet
            </div>
          ) : (
            <div className="divide-y divide-[#0f172a]/[0.06] dark:divide-[#eef2f8]/[0.06]">
              {recentQueries.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(`/analyst?historyId=${item.id}`)}
                  className="w-full py-3 text-left flex items-start justify-between gap-3 hover:bg-[#ebeef4]/60 dark:hover:bg-[#19202e]/60 -mx-2 px-2 rounded-lg transition-colors duration-150 cursor-pointer group"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-medium text-[#0f172a] dark:text-[#eef2f8] group-hover:text-[#2563eb] dark:group-hover:text-[#3b82f6] transition-colors duration-150 truncate">
                      {item.question}
                    </p>
                    <div className="text-xs text-[#64748b] dark:text-[#6e7b91] flex flex-wrap items-center gap-2 font-mono">
                      <Badge
                        variant={
                          item.executionStatus === 'succeeded'
                            ? 'emerald'
                            : item.executionStatus === 'blocked'
                              ? 'amber'
                              : 'rose'
                        }
                        dot
                      >
                        {item.executionStatus}
                      </Badge>
                      <span className="tabular-nums">{item.rowCount} rows</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{item.executionTimeMs}ms</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">{formatDateTime(item.createdAt)}</span>
                    </div>
                  </div>
                  <ArrowRight
                    className="w-4 h-4 text-[#64748b] dark:text-[#6e7b91] group-hover:text-[#0f172a] dark:group-hover:text-[#eef2f8] shrink-0 mt-0.5 transition-colors duration-150"
                    strokeWidth={1.5}
                  />
                </button>
              ))}
            </div>
          )}
        </Surface>
      </section>

      {/* Quick Prompts */}
      <Surface className="p-6 stagger-4">
        <div className="mb-4">
          <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
            Suggested queries
          </h2>
          <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
            Run a preset inquiry directly in the AI Analyst
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {QUICK_SUGGESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => navigate(`/analyst?q=${encodeURIComponent(q)}`)}
              className="p-3 text-left flex items-center justify-between gap-2 text-xs rounded-lg border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] bg-[#f4f6f9] dark:bg-[#0b0e16] hover:border-[#0f172a]/[0.18] dark:hover:border-[#eef2f8]/[0.18] text-[#0f172a] dark:text-[#eef2f8] transition-colors duration-150 cursor-pointer group"
            >
              <span className="truncate">{q}</span>
              <ArrowUpRight
                className="w-4 h-4 text-[#64748b] dark:text-[#6e7b91] group-hover:text-[#2563eb] dark:group-hover:text-[#3b82f6] shrink-0 transition-colors duration-150"
                strokeWidth={1.5}
              />
            </button>
          ))}
        </div>
      </Surface>
    </div>
  );
}
