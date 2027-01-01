import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Database, Download, Filter, RotateCcw, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { dashboardApi } from '../services/api';
import type {
  CategoryMetricRow,
  ProductMetricRow,
  RealDatasetSummary,
  RegionMetricRow,
  RevenueSeriesPoint,
} from '../types/api';
import { Badge, Button, Skeleton, Surface } from '../components/ui/Primitives';
import {
  downloadCsvFile,
  formatCellValue,
  formatColumnHeader,
  formatCurrency,
  formatNumber,
  formatPercent,
} from '../utils/formatters';

const CATEGORY_PALETTE = ['#2563eb', '#0284c7', '#475569', '#64748b', '#94a3b8', '#334155'];

type RevenueMetricKey = 'revenue' | 'orders' | 'avg_order_value' | 'gross_profit';
type RegionMetricKey = 'revenue' | 'avg_order_value' | 'orders';

function RevenueChartTooltip({
  active,
  label,
  payload,
}: {
  active?: boolean;
  label?: string | number;
  payload?: Array<{ payload?: RevenueSeriesPoint }>;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  return (
    <div className="rounded-lg border border-[#0f172a]/[0.1] dark:border-[#eef2f8]/[0.12] bg-white/95 dark:bg-[#121722]/95 backdrop-blur-sm px-3 py-2.5 text-xs text-[#0f172a] dark:text-[#eef2f8] shadow-[0_8px_24px_rgba(17,24,39,0.12)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] min-w-[185px]">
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
        {typeof row.gross_profit === 'number' && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#475569] dark:text-[#9aa5b8]">Gross profit</span>
            <span className="font-mono tabular-nums text-[#047857] dark:text-[#34d399]">
              {formatCurrency(row.gross_profit)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function RegionChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: RegionMetricRow }>;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  return (
    <div className="rounded-lg border border-[#0f172a]/[0.1] dark:border-[#eef2f8]/[0.12] bg-white/95 dark:bg-[#121722]/95 backdrop-blur-sm px-3 py-2.5 text-xs text-[#0f172a] dark:text-[#eef2f8] shadow-[0_8px_24px_rgba(17,24,39,0.12)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] min-w-[190px]">
      <div className="font-medium text-xs mb-2 pb-1.5 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
        {row.region}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#475569] dark:text-[#9aa5b8]">Revenue</span>
          <span className="font-mono tabular-nums font-medium">{formatCurrency(row.revenue)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#475569] dark:text-[#9aa5b8]">Avg order</span>
          <span className="font-mono tabular-nums">{formatCurrency(row.avg_order_value)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#475569] dark:text-[#9aa5b8]">Orders</span>
          <span className="font-mono tabular-nums">{formatNumber(row.orders)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#475569] dark:text-[#9aa5b8]">Customers</span>
          <span className="font-mono tabular-nums">{formatNumber(row.customers)}</span>
        </div>
      </div>
    </div>
  );
}

function CategoryChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: CategoryMetricRow }>;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  return (
    <div className="rounded-lg border border-[#0f172a]/[0.1] dark:border-[#eef2f8]/[0.12] bg-white/95 dark:bg-[#121722]/95 backdrop-blur-sm px-3 py-2 text-xs text-[#0f172a] dark:text-[#eef2f8] shadow-[0_8px_24px_rgba(17,24,39,0.12)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
      <div className="font-medium mb-1">{row.category}</div>
      <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
        <span className="text-[#475569] dark:text-[#9aa5b8]">{formatNumber(row.units_sold)} units</span>
        <span className="font-medium">{formatCurrency(row.revenue)}</span>
      </div>
    </div>
  );
}

export function DashboardsPage() {
  const navigate = useNavigate();
  const { settings, switchDataMode } = useAuth();
  const [year, setYear] = useState<string>('all');
  const [region, setRegion] = useState<string>('all');
  const [category, setCategory] = useState<string>('all');

  const [availableYears, setAvailableYears] = useState<string[]>([]);
  const [regionsList, setRegionsList] = useState<string[]>([]);
  const [hasData, setHasData] = useState<boolean>(true);
  const [realSummary, setRealSummary] = useState<RealDatasetSummary | null>(null);

  const [revenueMetric, setRevenueMetric] = useState<RevenueMetricKey>('revenue');
  const [regionMetric, setRegionMetric] = useState<RegionMetricKey>('revenue');

  const [revenueSeries, setRevenueSeries] = useState<RevenueSeriesPoint[]>([]);
  const [products, setProducts] = useState<ProductMetricRow[]>([]);
  const [categoriesList, setCategoriesList] = useState<string[]>([]);
  const [regionsData, setRegionsData] = useState<RegionMetricRow[]>([]);
  const [categoryBreakdown, setCategoryBreakdown] = useState<CategoryMetricRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setYear('all');
    setRegion('all');
    setCategory('all');
  }, [settings.dataMode]);

  useEffect(() => {
    if (category === 'all' && revenueMetric === 'gross_profit') {
      setRevenueMetric('revenue');
    }
  }, [category, revenueMetric]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      dashboardApi.getOverview(),
      dashboardApi.getRevenue({ year, region, category }),
      dashboardApi.getProducts({ year, region, category, limit: 24 }),
      dashboardApi.getRegions({ year, region, category }),
    ])
      .then(([overviewRes, revRes, prodRes, regRes]) => {
        if (!active) return;
        setHasData(overviewRes.hasData);
        setAvailableYears(overviewRes.availableYears ?? []);
        setRealSummary(overviewRes.realSummary ?? prodRes.realSummary ?? null);

        if (overviewRes.dataMode === 'real') {
          setRevenueSeries([]);
          setProducts([]);
          setCategoriesList([]);
          setRegionsData([]);
          setRegionsList([]);
          setCategoryBreakdown([]);
          return;
        }

        setRevenueSeries(revRes.series ?? []);
        setProducts(prodRes.products ?? []);
        setCategoriesList(prodRes.categories ?? []);
        const nextRegions = regRes.regions ?? [];
        setRegionsData(nextRegions);
        if (region === 'all' && category === 'all') {
          setRegionsList(nextRegions.map((r) => r.region));
        }
        setCategoryBreakdown(regRes.categories ?? []);
      })
      .catch((err) => {
        console.error('Failed to load dashboard metrics', err);
        if (active) setError('Unable to load dashboard analytics from PostgreSQL.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [year, region, category, settings.dataMode]);

  const hasActiveFilters = year !== 'all' || region !== 'all' || category !== 'all';

  const handleResetFilters = () => {
    setYear('all');
    setRegion('all');
    setCategory('all');
  };

  const handleExportProducts = () => {
    if (!products || products.length === 0) return;
    const cols = [
      'product_name',
      'category',
      'unit_price',
      'units_sold',
      'revenue',
      'gross_profit',
      'margin_pct',
      'stock_quantity',
    ];
    downloadCsvFile(
      `intellibi-products-${year}-${region}.csv`,
      cols,
      products as unknown as Record<string, unknown>[]
    );
  };

  const filteredSummary = useMemo(() => {
    const totalRevenue = revenueSeries.reduce((sum, p) => sum + (Number(p.revenue) || 0), 0);
    const totalOrders = revenueSeries.reduce((sum, p) => sum + (Number(p.orders) || 0), 0);
    const avgOrder = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    const catalogRevenue = products.reduce((sum, p) => sum + (Number(p.revenue) || 0), 0);
    const totalProfit = products.reduce((sum, p) => sum + (Number(p.gross_profit) || 0), 0);
    const totalUnits = products.reduce((sum, p) => sum + (Number(p.units_sold) || 0), 0);
    const blendedMarginPct = catalogRevenue > 0 ? (totalProfit / catalogRevenue) * 100 : 0;

    return {
      totalRevenue,
      totalOrders,
      avgOrder,
      totalProfit,
      totalUnits,
      blendedMarginPct,
    };
  }, [revenueSeries, products]);

  const revenueStats = useMemo(() => {
    if (revenueSeries.length === 0) return { avg: 0, peakLabel: '', peakVal: 0 };
    let sum = 0;
    let peak = revenueSeries[0];
    let peakVal = Number(peak[revenueMetric] ?? 0);
    for (const pt of revenueSeries) {
      const val = Number(pt[revenueMetric] ?? 0);
      sum += val;
      if (val > peakVal) {
        peakVal = val;
        peak = pt;
      }
    }
    return {
      avg: sum / revenueSeries.length,
      peakLabel: peak.month,
      peakVal,
    };
  }, [revenueSeries, revenueMetric]);

  const categoryTotalRevenue = useMemo(
    () => categoryBreakdown.reduce((sum, c) => sum + (Number(c.revenue) || 0), 0) || 1,
    [categoryBreakdown]
  );

  const regionAverage = useMemo(() => {
    if (regionsData.length === 0) return 0;
    const sum = regionsData.reduce((acc, r) => acc + (Number(r[regionMetric]) || 0), 0);
    return sum / regionsData.length;
  }, [regionsData, regionMetric]);

  const formatRevenueAxis = (v: number, compact = false) =>
    revenueMetric === 'orders' ? formatNumber(v, compact) : formatCurrency(v, compact);

  const formatRegionAxis = (v: number, compact = false) =>
    regionMetric === 'orders' ? formatNumber(v, compact) : formatCurrency(v, compact);

  const revenueMetricOptions: Array<{ id: RevenueMetricKey; label: string }> = [
    { id: 'revenue', label: 'Revenue' },
    { id: 'orders', label: 'Orders' },
    { id: 'avg_order_value', label: 'Avg order' },
    ...(category !== 'all' ? [{ id: 'gross_profit' as const, label: 'Gross profit' }] : []),
  ];

  const isRealMode = settings.dataMode === 'real';

  if (isRealMode) {
    const metricCol = realSummary?.metricColumn ?? '';
    const formatRealVal = (v: number, compact = false) =>
      /(usd|price|revenue|amount|cap|volume|gdp|cost|sales)/i.test(metricCol)
        ? formatCurrency(v, compact)
        : formatNumber(v, compact);

    return (
      <div className="space-y-6 animate-enter">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-medium text-[#0f172a] dark:text-[#eef2f8]">
                Interactive dashboards
              </h1>
              <Badge variant="blue" dot>
                Real Data
              </Badge>
            </div>
            <p className="text-sm text-[#475569] dark:text-[#9aa5b8] mt-1">
              {realSummary
                ? `${realSummary.name} · ${realSummary.sourceLabel}`
                : 'Real dataset visualization and dynamic metrics'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {realSummary && realSummary.topRows.length > 0 && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  downloadCsvFile(
                    `${realSummary.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`,
                    realSummary.columns,
                    realSummary.topRows
                  )
                }
              >
                <Download className="w-4 h-4" strokeWidth={1.5} />
                <span>Export CSV</span>
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => navigate('/data-sources')}>
              <Sparkles className="w-4 h-4" strokeWidth={1.5} />
              <span>Manage real data</span>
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

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28 w-full" />
            ))}
          </div>
        ) : !hasData || !realSummary ? (
          <Surface className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-[#0f172a] dark:text-[#eef2f8]">
              No active real dataset loaded
            </p>
            <p className="text-xs text-[#64748b] dark:text-[#6e7b91] max-w-md mx-auto">
              Import a real CSV file or fetch live market data with Gemini on Data Sources, or enable optional Demo Data to explore sample dashboards.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Button size="xs" variant="primary" onClick={() => navigate('/data-sources')}>
                Load real data
              </Button>
              <Button size="xs" variant="secondary" onClick={() => switchDataMode('demo')}>
                <Database className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Use Demo Data</span>
              </Button>
            </div>
          </Surface>
        ) : (
          <>
            <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 stagger-1">
              {realSummary.kpis.map((k) => {
                const compactDisplay =
                  k.format === 'currency'
                    ? formatCurrency(k.value, Math.abs(k.value) >= 1_000_000)
                    : k.format === 'percent'
                      ? formatPercent(k.value)
                      : formatNumber(k.value, Math.abs(k.value) >= 1_000_000);
                const fullDisplay =
                  k.format === 'currency'
                    ? formatCurrency(k.value)
                    : k.format === 'percent'
                      ? formatPercent(k.value)
                      : formatNumber(k.value);
                return (
                  <Surface key={k.label} hover className="p-5 space-y-2 min-w-0 overflow-hidden">
                    <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block truncate">
                      {k.label}
                    </span>
                    <div
                      title={fullDisplay}
                      className="text-xl sm:text-2xl font-medium font-mono tabular-nums text-[#0f172a] dark:text-[#eef2f8] truncate"
                    >
                      {compactDisplay}
                    </div>
                    <p
                      title={k.meta}
                      className="text-xs text-[#64748b] dark:text-[#6e7b91] font-mono truncate"
                    >
                      {k.meta}
                    </p>
                  </Surface>
                );
              })}
            </section>

            <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 stagger-2">
              <Surface variant="elevated" className="xl:col-span-8 p-6 space-y-4 min-w-0 overflow-hidden">
                <div>
                  <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                    {formatColumnHeader(realSummary.metricColumn)} by {formatColumnHeader(realSummary.labelColumn)}
                  </h2>
                  <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                    Live values from {realSummary.sourceLabel}
                  </p>
                </div>
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {realSummary.isTimeSeries ? (
                      <AreaChart data={realSummary.series} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-[#0f172a]/[0.08] dark:text-[#eef2f8]/[0.08]" />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'currentColor' }} axisLine={false} tickLine={false} />
                        <YAxis tickFormatter={(v) => formatRealVal(Number(v), true)} tick={{ fontSize: 11, fill: 'currentColor' }} axisLine={false} tickLine={false} width={64} />
                        <Tooltip formatter={(val) => formatRealVal(Number(val))} />
                        <Area type="monotone" dataKey="value" stroke="#2563eb" fill="#2563eb" fillOpacity={0.15} strokeWidth={2} />
                      </AreaChart>
                    ) : (
                      <BarChart data={realSummary.series} margin={{ top: 8, right: 8, left: -6, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-[#0f172a]/[0.08] dark:text-[#eef2f8]/[0.08]" />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'currentColor' }} axisLine={false} tickLine={false} />
                        <YAxis tickFormatter={(v) => formatRealVal(Number(v), true)} tick={{ fontSize: 11, fill: 'currentColor' }} axisLine={false} tickLine={false} width={64} />
                        <Tooltip formatter={(val) => formatRealVal(Number(val))} />
                        <Bar dataKey="value" fill="#2563eb" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </Surface>

              <Surface className="xl:col-span-4 p-6 space-y-4">
                <div>
                  <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                    Top segments
                  </h2>
                  <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                    Share of {formatColumnHeader(realSummary.metricColumn)}
                  </p>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={realSummary.segments} dataKey="value" nameKey="label" innerRadius={48} outerRadius={84} paddingAngle={2}>
                        {realSummary.segments.map((_, idx) => (
                          <Cell key={idx} fill={CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val) => formatRealVal(Number(val))} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-1.5 text-xs">
                  {realSummary.segments.map((s, idx) => (
                    <div key={s.label} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 truncate text-[#0f172a] dark:text-[#eef2f8]">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length] }} />
                        <span className="truncate">{s.label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[#64748b] dark:text-[#9aa5b8]">
                        {s.sharePct.toFixed(1)}%
                      </span>
                    </div>
                  ))}
                </div>
              </Surface>
            </section>

            <Surface className="p-6 space-y-4 stagger-3">
              <div>
                <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                  Dataset records
                </h2>
                <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                  Showing top {realSummary.topRows.length} of {formatNumber(realSummary.rowCount)} rows
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] font-mono text-[#64748b] dark:text-[#6e7b91]">
                      {realSummary.columns.map((c) => (
                        <th key={c} className="py-2 pr-4 font-normal whitespace-nowrap">
                          {formatColumnHeader(c)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0f172a]/[0.06] dark:divide-[#eef2f8]/[0.06]">
                    {realSummary.topRows.map((r, rIdx) => (
                      <tr key={rIdx} className="hover:bg-[#ebeef4]/60 dark:hover:bg-[#19202e]/60">
                        {realSummary.columns.map((c) => (
                          <td key={c} className={`py-2.5 pr-4 whitespace-nowrap ${typeof r[c] === 'number' ? 'font-mono tabular-nums' : ''}`}>
                            {formatCellValue(c, r[c])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Surface>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-enter">
      {/* Page Header & Filter Strip */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-medium text-[#0f172a] dark:text-[#eef2f8]">
              Interactive dashboards
            </h1>
            <Badge variant="amber" dot>
              Demo Data
            </Badge>
          </div>
          <p className="text-sm text-[#475569] dark:text-[#9aa5b8] mt-1">
            Filter PostgreSQL revenue, product margins, and regional distribution
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs text-[#64748b] dark:text-[#6e7b91] mr-1">
            <Filter className="w-4 h-4" strokeWidth={1.5} />
            <span className="hidden sm:inline">Filters</span>
          </div>

          <label className="sr-only" htmlFor="dash-year">
            Filter by year
          </label>
          <select
            id="dash-year"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="h-8 px-3 text-xs font-medium rounded-lg bg-white dark:bg-[#121722] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] text-[#0f172a] dark:text-[#eef2f8] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 cursor-pointer transition-colors duration-150"
          >
            <option value="all">All years</option>
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="dash-region">
            Filter by region
          </label>
          <select
            id="dash-region"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="h-8 px-3 text-xs font-medium rounded-lg bg-white dark:bg-[#121722] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] text-[#0f172a] dark:text-[#eef2f8] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 cursor-pointer transition-colors duration-150"
          >
            <option value="all">All regions</option>
            {regionsList.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="dash-category">
            Filter by category
          </label>
          <select
            id="dash-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-8 px-3 text-xs font-medium rounded-lg bg-white dark:bg-[#121722] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] text-[#0f172a] dark:text-[#eef2f8] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/40 cursor-pointer transition-colors duration-150"
          >
            <option value="all">All categories</option>
            {categoriesList.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <Button size="sm" variant="ghost" onClick={handleResetFilters}>
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Reset</span>
            </Button>
          )}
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

      {/* Filtered Live Summary Strip */}
      <section
        aria-label="Filtered summary metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 stagger-1"
      >
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <Surface key={i} className="p-5 space-y-3">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-3 w-20" />
            </Surface>
          ))
        ) : (
          <>
            <Surface className="p-5 space-y-2">
              <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block">
                Filtered revenue
              </span>
              <div className="text-2xl font-medium font-mono tabular-nums text-[#0f172a] dark:text-[#eef2f8]">
                {formatCurrency(filteredSummary.totalRevenue)}
              </div>
              <p className="text-xs font-mono text-[#64748b] dark:text-[#6e7b91] tabular-nums">
                {revenueSeries.length} monthly periods
              </p>
            </Surface>

            <Surface className="p-5 space-y-2">
              <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block">
                Filtered orders
              </span>
              <div className="text-2xl font-medium font-mono tabular-nums text-[#0f172a] dark:text-[#eef2f8]">
                {formatNumber(filteredSummary.totalOrders)}
              </div>
              <p className="text-xs font-mono text-[#64748b] dark:text-[#6e7b91] tabular-nums">
                Avg {formatCurrency(filteredSummary.avgOrder)} / order
              </p>
            </Surface>

            <Surface className="p-5 space-y-2">
              <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block">
                Catalog gross profit
              </span>
              <div className="text-2xl font-medium font-mono tabular-nums text-[#0f172a] dark:text-[#eef2f8]">
                {formatCurrency(filteredSummary.totalProfit)}
              </div>
              <p className="text-xs font-mono text-[#64748b] dark:text-[#6e7b91] tabular-nums">
                {formatNumber(filteredSummary.totalUnits)} units sold
              </p>
            </Surface>

            <Surface className="p-5 space-y-2">
              <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block">
                Blended gross margin
              </span>
              <div className="text-2xl font-medium font-mono tabular-nums text-[#047857] dark:text-[#34d399]">
                {filteredSummary.blendedMarginPct.toFixed(1)}%
              </div>
              <p className="text-xs font-mono text-[#64748b] dark:text-[#6e7b91] tabular-nums">
                Across {products.length} active SKUs
              </p>
            </Surface>
          </>
        )}
      </section>

      {/* Row 1: Revenue Trajectory + Category Mix Allocation */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 stagger-2">
        <Surface variant="elevated" className="xl:col-span-8 p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                  Revenue trajectory
                </h2>
                {revenueSeries.length > 0 && (
                  <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono tabular-nums bg-[#ebeef4] dark:bg-[#19202e] text-[#475569] dark:text-[#9aa5b8]">
                    Peak {revenueStats.peakLabel}: {formatRevenueAxis(revenueStats.peakVal)}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5 font-mono">
                {year === 'all' ? 'All periods' : year} · {region === 'all' ? 'All regions' : region} ·{' '}
                {category === 'all' ? 'All categories' : category}
              </p>
            </div>

            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-[#ebeef4] dark:bg-[#19202e] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]"
              role="tablist"
              aria-label="Dashboard chart metric"
            >
              {revenueMetricOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={revenueMetric === opt.id}
                  onClick={() => setRevenueMetric(opt.id)}
                  className={`h-6 px-2.5 text-[11px] font-medium rounded-md transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                    revenueMetric === opt.id
                      ? 'bg-white dark:bg-[#121722] text-[#0f172a] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(17,24,39,0.05)] dark:shadow-none'
                      : 'text-[#64748b] hover:text-[#0f172a] dark:text-[#6e7b91] dark:hover:text-[#eef2f8]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <Skeleton className="h-80 w-full" />
          ) : revenueSeries.length === 0 ? (
            <div className="h-80 w-full flex items-center justify-center text-xs text-[#64748b] dark:text-[#6e7b91]">
              No revenue data for the selected filters
            </div>
          ) : (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueSeries} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dashRevGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.16} />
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
                    tickFormatter={(v) => formatRevenueAxis(Number(v), true)}
                    tick={{ fontSize: 11, fill: 'currentColor' }}
                    className="text-[#64748b] dark:text-[#6e7b91] font-mono"
                    axisLine={false}
                    tickLine={false}
                    width={58}
                  />
                  <Tooltip content={<RevenueChartTooltip />} />
                  {revenueStats.avg > 0 && (
                    <ReferenceLine
                      y={revenueStats.avg}
                      stroke="currentColor"
                      strokeDasharray="4 4"
                      className="text-[#64748b]/45 dark:text-[#6e7b91]/45"
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey={revenueMetric}
                    stroke="#2563eb"
                    strokeWidth={2}
                    fill="url(#dashRevGrad)"
                    dot={{ r: 2.5, fill: '#2563eb' }}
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
            <div className="mb-4">
              <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                Category mix
              </h2>
              <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                Share by product line
              </p>
            </div>

            {loading ? (
              <Skeleton className="h-80 w-full" />
            ) : categoryBreakdown.length === 0 ? (
              <div className="h-80 w-full flex items-center justify-center text-xs text-[#64748b] dark:text-[#6e7b91]">
                No category data for the selected filters
              </div>
            ) : (
              <div className="space-y-4">
                <div className="h-44 w-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categoryBreakdown}
                        dataKey="revenue"
                        nameKey="category"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={74}
                        paddingAngle={2}
                        animationDuration={450}
                        animationEasing="ease-out"
                      >
                        {categoryBreakdown.map((_, idx) => (
                          <Cell
                            key={idx}
                            fill={CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length]}
                            stroke="transparent"
                          />
                        ))}
                      </Pie>
                      <Tooltip content={<CategoryChartTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[11px] text-[#64748b] dark:text-[#6e7b91]">Total</span>
                    <span className="text-xs font-mono tabular-nums font-medium text-[#0f172a] dark:text-[#eef2f8]">
                      {formatCurrency(categoryTotalRevenue, true)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-[#0f172a]/[0.06] dark:border-[#eef2f8]/[0.06]">
                  {categoryBreakdown.map((c, idx) => {
                    const share = ((Number(c.revenue) || 0) / categoryTotalRevenue) * 100;
                    return (
                      <div key={c.category} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length] }}
                          />
                          <span className="truncate text-[#0f172a] dark:text-[#eef2f8]">
                            {c.category}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                          <span className="text-[#64748b] dark:text-[#6e7b91] w-10 text-right">
                            {share.toFixed(0)}%
                          </span>
                          <span className="font-medium text-[#0f172a] dark:text-[#eef2f8] w-16 text-right">
                            {formatCurrency(c.revenue, true)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </Surface>
      </div>

      {/* Row 2: Regional Bar Comparison (Clean Single-Scale Switcher) */}
      <Surface variant="elevated" className="p-6 stagger-3">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
              Regional performance comparison
            </h2>
            <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
              Compare territory revenue, average order value, and order volume cleanly on matching scales
            </p>
          </div>

          <div
            className="inline-flex items-center p-0.5 rounded-lg bg-[#ebeef4] dark:bg-[#19202e] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]"
            role="tablist"
            aria-label="Regional metric comparison"
          >
            {(
              [
                { id: 'revenue', label: 'Total revenue' },
                { id: 'avg_order_value', label: 'Avg order value' },
                { id: 'orders', label: 'Order volume' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={regionMetric === opt.id}
                onClick={() => setRegionMetric(opt.id)}
                className={`h-6 px-2.5 text-[11px] font-medium rounded-md transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                  regionMetric === opt.id
                    ? 'bg-white dark:bg-[#121722] text-[#0f172a] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(17,24,39,0.05)] dark:shadow-none'
                    : 'text-[#64748b] hover:text-[#0f172a] dark:text-[#6e7b91] dark:hover:text-[#eef2f8]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : regionsData.length === 0 ? (
          <div className="h-64 w-full flex items-center justify-center text-xs text-[#64748b] dark:text-[#6e7b91]">
            No regional comparison data for the selected filters
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={regionsData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="currentColor"
                  className="text-[#0f172a]/[0.08] dark:text-[#eef2f8]/[0.08]"
                  vertical={false}
                />
                <XAxis
                  dataKey="region"
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                  className="text-[#64748b] dark:text-[#6e7b91] font-mono"
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => formatRegionAxis(Number(v), true)}
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                  className="text-[#64748b] dark:text-[#6e7b91] font-mono"
                  axisLine={false}
                  tickLine={false}
                  width={58}
                />
                <Tooltip content={<RegionChartTooltip />} />
                {regionAverage > 0 && (
                  <ReferenceLine
                    y={regionAverage}
                    stroke="currentColor"
                    strokeDasharray="4 4"
                    className="text-[#64748b]/45 dark:text-[#6e7b91]/45"
                  />
                )}
                <Bar
                  dataKey={regionMetric}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={48}
                  animationDuration={450}
                  animationEasing="ease-out"
                >
                  {regionsData.map((entry, idx) => (
                    <Cell
                      key={entry.region}
                      fill={
                        region !== 'all'
                          ? entry.region === region
                            ? '#2563eb'
                            : '#94a3b8'
                          : idx === 0
                            ? '#2563eb'
                            : '#64748b'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Surface>

      {/* Row 3: Product Profitability & Inventory Ledger */}
      <Surface className="p-6 stagger-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
              Product profitability and stock
            </h2>
            <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5 font-mono tabular-nums">
              {products.length} products matching criteria
            </p>
          </div>
          <Button size="xs" variant="secondary" onClick={handleExportProducts} disabled={products.length === 0}>
            <Download className="w-4 h-4" strokeWidth={1.5} />
            <span>Export CSV</span>
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] text-xs font-mono text-[#64748b] dark:text-[#6e7b91]">
                <th className="py-2 pr-4 font-normal">Product</th>
                <th className="py-2 px-3 font-normal">Category</th>
                <th className="py-2 px-3 text-right font-normal">Unit price</th>
                <th className="py-2 px-3 text-right font-normal">Units sold</th>
                <th className="py-2 px-3 text-right font-normal">Revenue</th>
                <th className="py-2 px-3 text-right font-normal">Gross profit</th>
                <th className="py-2 px-3 text-right font-normal">Margin</th>
                <th className="py-2 pl-3 text-right font-normal">Stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0f172a]/[0.06] dark:divide-[#eef2f8]/[0.06] text-xs">
              {products.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-[#64748b] dark:text-[#6e7b91]">
                    No products match the selected filters
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const marginVal = Number(p.margin_pct) || 0;
                  const lowStock = p.stock_quantity < 80;
                  return (
                    <tr
                      key={p.product_id}
                      className="hover:bg-[#ebeef4]/60 dark:hover:bg-[#19202e]/60 transition-colors duration-150"
                    >
                      <td className="py-3 pr-4 font-medium text-[#0f172a] dark:text-[#eef2f8] whitespace-nowrap">
                        {p.product_name}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <Badge variant="neutral">{p.category}</Badge>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#475569] dark:text-[#9aa5b8]">
                        {formatCurrency(p.unit_price)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#475569] dark:text-[#9aa5b8]">
                        {formatNumber(p.units_sold)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#0f172a] dark:text-[#eef2f8]">
                        {formatCurrency(p.revenue)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#475569] dark:text-[#9aa5b8]">
                        {formatCurrency(p.gross_profit)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        <span className="inline-flex items-center gap-2 justify-end">
                          <span className="hidden sm:inline-block w-12 h-1 rounded-full bg-[#ebeef4] dark:bg-[#19202e] overflow-hidden">
                            <span
                              className="block h-full rounded-full bg-[#047857] dark:bg-[#34d399]"
                              style={{ width: `${Math.max(8, Math.min(100, marginVal))}%` }}
                            />
                          </span>
                          <span className="text-[#047857] dark:text-[#34d399] w-11 text-right">
                            {marginVal.toFixed(1)}%
                          </span>
                        </span>
                      </td>
                      <td className="py-3 pl-3 text-right font-mono tabular-nums">
                        <span
                          className={`inline-flex items-center gap-1.5 justify-end ${
                            lowStock
                              ? 'text-[#b45309] dark:text-[#fbbf24]'
                              : 'text-[#475569] dark:text-[#9aa5b8]'
                          }`}
                        >
                          {lowStock && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[#d97706] dark:bg-[#fbbf24]" />
                          )}
                          <span>{formatNumber(p.stock_quantity)}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Surface>
    </div>
  );
}
