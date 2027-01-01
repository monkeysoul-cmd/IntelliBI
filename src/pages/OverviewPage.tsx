import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Database,
  Globe,
  Loader2,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { dashboardApi, databaseApi } from '../services/api';
import type {
  DashboardKpis,
  LiveConnectorInfo,
  ProductMetricRow,
  RealDatasetSummary,
  RecentQuerySummary,
  RegionMetricRow,
  RevenueSeriesPoint,
} from '../types/api';
import { Badge, Button, Skeleton, Surface } from '../components/ui/Primitives';
import {
  formatCellValue,
  formatColumnHeader,
  formatCurrency,
  formatDateTime,
  formatNumber,
  formatPercent,
} from '../utils/formatters';

type OverviewMetric = 'revenue' | 'orders' | 'avg_order_value';

interface OverviewTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: Array<{ payload?: RevenueSeriesPoint }>;
  isRealMode?: boolean;
  metricLabel?: string;
  formatVal?: (val: number, compact?: boolean) => string;
}

function OverviewTooltip({
  active,
  label,
  payload,
  isRealMode,
  metricLabel,
  formatVal,
}: OverviewTooltipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

  return (
    <div className="rounded-lg border border-[#0f172a]/[0.1] dark:border-[#eef2f8]/[0.12] bg-white/95 dark:bg-[#121722]/95 backdrop-blur-sm px-3 py-2.5 text-xs text-[#0f172a] dark:text-[#eef2f8] shadow-[0_8px_24px_rgba(17,24,39,0.12)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] min-w-[180px]">
      <div className="font-mono text-[11px] text-[#64748b] dark:text-[#9aa5b8] mb-2 pb-1.5 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
        {String(label ?? row.month)}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#475569] dark:text-[#9aa5b8]">
            {isRealMode ? metricLabel || 'Value' : 'Revenue'}
          </span>
          <span className="font-mono tabular-nums font-medium">
            {formatVal ? formatVal(row.revenue, false) : formatCurrency(row.revenue)}
          </span>
        </div>
        {!isRealMode && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#475569] dark:text-[#9aa5b8]">Orders</span>
            <span className="font-mono tabular-nums">{formatNumber(row.orders)}</span>
          </div>
        )}
        {!isRealMode && typeof row.avg_order_value === 'number' && (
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
  const { settings, switchDataMode } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [yearFilter, setYearFilter] = useState<string>('all');
  const [availableYears, setAvailableYears] = useState<string[]>([]);
  const [dateRangeLabel, setDateRangeLabel] = useState<string | null>(null);
  const [latestYear, setLatestYear] = useState<string>('');
  const [chartMetric, setChartMetric] = useState<OverviewMetric>('revenue');

  const [hasData, setHasData] = useState<boolean>(true);
  const [realSummary, setRealSummary] = useState<RealDatasetSummary | null>(null);
  const [connectors, setConnectors] = useState<LiveConnectorInfo[]>([]);

  const [kpis, setKpis] = useState<DashboardKpis | null>(null);
  const [recentQueries, setRecentQueries] = useState<RecentQuerySummary[]>([]);
  const [revenueSeries, setRevenueSeries] = useState<RevenueSeriesPoint[]>([]);
  const [topProducts, setTopProducts] = useState<ProductMetricRow[]>([]);
  const [regions, setRegions] = useState<RegionMetricRow[]>([]);

  const [geminiSummary, setGeminiSummary] = useState<string | null>(null);
  const [geminiInsights, setGeminiInsights] = useState<string[]>([]);
  const [suggestedPrompts, setSuggestedPrompts] = useState<string[]>([]);
  const [insightsSource, setInsightsSource] = useState<'gemini' | 'statistical'>('gemini');

  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const overviewRes = await dashboardApi.getOverview();
      setHasData(overviewRes.hasData);
      setRecentQueries(overviewRes.recentQueries ?? []);
      setDateRangeLabel(overviewRes.dateRangeLabel ?? null);
      setAvailableYears(overviewRes.availableYears ?? []);
      setLatestYear(overviewRes.latestYear ?? '');

      if (overviewRes.dataMode === 'real') {
        setKpis(null);
        setRealSummary(overviewRes.realSummary ?? null);

        const [realMetaRes, insightsRes] = await Promise.all([
          databaseApi.getRealDatasets().catch(() => null),
          overviewRes.hasData ? dashboardApi.getInsights().catch(() => null) : Promise.resolve(null),
        ]);
        if (realMetaRes) {
          setConnectors(realMetaRes.connectors ?? []);
        }

        if (overviewRes.realSummary) {
          setRevenueSeries(
            overviewRes.realSummary.series.map((s) => ({
              month: s.label,
              revenue: s.value,
              orders: s.secondary ?? 0,
            }))
          );
        } else {
          setRevenueSeries([]);
        }
        setTopProducts([]);
        setRegions([]);

        if (insightsRes && insightsRes.hasData) {
          setGeminiSummary(insightsRes.summary);
          setGeminiInsights(insightsRes.insights ?? []);
          setSuggestedPrompts(insightsRes.suggestedPrompts ?? []);
          setInsightsSource(insightsRes.source);
        } else {
          setGeminiSummary(overviewRes.realSummary?.geminiBrief ?? null);
          setGeminiInsights(overviewRes.realSummary?.geminiInsights ?? []);
          setSuggestedPrompts(overviewRes.realSummary?.suggestedPrompts ?? []);
        }
        return;
      }

      // Demo Mode
      setRealSummary(null);
      setKpis(overviewRes.kpis);
      const [revRes, prodRes, regRes, insightsRes] = await Promise.all([
        dashboardApi.getRevenue({ year: yearFilter }),
        dashboardApi.getProducts({ year: yearFilter, limit: 6 }),
        dashboardApi.getRegions({ year: yearFilter }),
        dashboardApi.getInsights().catch(() => null),
      ]);
      setRevenueSeries(revRes.series ?? []);
      setTopProducts(prodRes.products ?? []);
      setRegions(regRes.regions ?? []);
      if (insightsRes && insightsRes.hasData) {
        setGeminiSummary(insightsRes.summary);
        setGeminiInsights(insightsRes.insights ?? []);
        setSuggestedPrompts(insightsRes.suggestedPrompts ?? []);
        setInsightsSource(insightsRes.source);
      }
    } catch {
      setError('Unable to load workspace metrics from PostgreSQL.');
    } finally {
      setLoading(false);
    }
  }, [yearFilter]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace, settings.dataMode]);

  const handleFetchLiveConnector = async (
    connectorId: 'live_crypto' | 'live_fx' | 'live_worldbank'
  ) => {
    setBusyAction(connectorId);
    setError(null);
    try {
      await databaseApi.fetchLiveRealDataset(connectorId);
      if (settings.dataMode !== 'real') {
        await switchDataMode('real');
      } else {
        await loadWorkspace();
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Unable to fetch live dataset right now.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 550_000) {
      setError('Please select a CSV file under 550 KB.');
      return;
    }
    setBusyAction('csv_upload');
    setError(null);
    try {
      const csvText = await file.text();
      const baseName = file.name.replace(/\.csv$/i, '') || 'Uploaded CSV';
      await databaseApi.uploadRealCsv(baseName, csvText);
      if (settings.dataMode !== 'real') {
        await switchDataMode('real');
      } else {
        await loadWorkspace();
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Unable to import CSV file.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleModeSwitch = async (mode: 'real' | 'demo') => {
    if (mode === settings.dataMode || busyAction) return;
    setBusyAction(`mode_${mode}`);
    setError(null);
    try {
      setYearFilter('all');
      await switchDataMode(mode);
    } catch {
      setError('Failed to switch workspace data mode.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshGeminiInsights = async () => {
    if (busyAction) return;
    setBusyAction('refresh_insights');
    setError(null);
    try {
      const fresh = await dashboardApi.getInsights(true);
      if (fresh.hasData) {
        setGeminiSummary(fresh.summary);
        setGeminiInsights(fresh.insights ?? []);
        setSuggestedPrompts(fresh.suggestedPrompts ?? []);
        setInsightsSource(fresh.source);
      }
    } catch {
      setError('Unable to refresh Gemini executive insights right now.');
    } finally {
      setBusyAction(null);
    }
  };

  const isRealMode = settings.dataMode === 'real';

  const formatRealKpiValue = (
    val: number,
    format: 'currency' | 'number' | 'percent',
    compact: boolean
  ) =>
    format === 'currency'
      ? formatCurrency(val, compact)
      : format === 'percent'
        ? formatPercent(val)
        : formatNumber(val, compact);

  const kpiCards = isRealMode
    ? (realSummary?.kpis ?? []).map((k) => ({
        label: k.label,
        value: formatRealKpiValue(k.value, k.format, Math.abs(k.value) >= 1_000_000),
        fullValue: formatRealKpiValue(k.value, k.format, false),
        delta: null as number | null,
        meta: k.meta,
      }))
    : kpis
      ? [
          {
            label: 'Total revenue',
            value: formatCurrency(kpis.totalRevenue, Math.abs(kpis.totalRevenue) >= 10_000_000),
            fullValue: formatCurrency(kpis.totalRevenue),
            delta: kpis.revenueGrowthPct,
            meta: 'vs prior year',
          },
          {
            label: 'Total orders',
            value: formatNumber(kpis.totalOrders, Math.abs(kpis.totalOrders) >= 1_000_000),
            fullValue: formatNumber(kpis.totalOrders),
            delta: kpis.ordersGrowthPct,
            meta: 'vs prior year',
          },
          {
            label: 'Active customers',
            value: formatNumber(kpis.totalCustomers, Math.abs(kpis.totalCustomers) >= 1_000_000),
            fullValue: formatNumber(kpis.totalCustomers),
            delta: null,
            meta: `${kpis.activeBuyers} buyers${latestYear ? ` · ${kpis.newCustomers2026} new in ${latestYear}` : ''}`,
          },
          {
            label: 'Average order value',
            value: formatCurrency(kpis.avgOrderValue, Math.abs(kpis.avgOrderValue) >= 1_000_000),
            fullValue: formatCurrency(kpis.avgOrderValue),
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
    const metricKey = isRealMode ? 'revenue' : chartMetric;
    let sum = 0;
    let peak = revenueSeries[0];
    let peakVal = Number(peak[metricKey] ?? 0);
    for (const point of revenueSeries) {
      const v = Number(point[metricKey] ?? 0);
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
  }, [revenueSeries, chartMetric, isRealMode]);

  const formatChartVal = (val: number, compact = false) => {
    if (isRealMode) {
      const metric = realSummary?.metricColumn ?? '';
      return /(usd|price|revenue|amount|cap|volume|gdp|cost|sales)/i.test(metric)
        ? formatCurrency(val, compact)
        : formatNumber(val, compact);
    }
    if (chartMetric === 'orders') return formatNumber(val, compact);
    return formatCurrency(val, compact);
  };

  const maxProductRev = topProducts[0]?.revenue || 1;

  return (
    <div className="space-y-6 animate-enter">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={handleCsvUpload}
      />

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-medium text-[#0f172a] dark:text-[#eef2f8]">
              Executive overview
            </h1>
            <Badge variant={isRealMode ? 'blue' : 'amber'} dot>
              {isRealMode ? 'Real Data' : 'Demo Data'}
            </Badge>
          </div>
          <p className="text-sm text-[#475569] dark:text-[#9aa5b8] mt-1">
            {isRealMode
              ? realSummary
                ? `${realSummary.name} · ${realSummary.sourceLabel}`
                : 'Connect live public feeds or upload your own CSV for Gemini-powered analytics'
              : `PostgreSQL demo warehouse${dateRangeLabel ? ` · ${dateRangeLabel}` : ''}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Data Mode Selector */}
          <div
            className="inline-flex items-center p-1 rounded-lg bg-[#ebeef4] dark:bg-[#19202e] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]"
            role="tablist"
            aria-label="Data source mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={isRealMode}
              onClick={() => handleModeSwitch('real')}
              disabled={Boolean(busyAction)}
              className={`h-7 px-3 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                isRealMode
                  ? 'bg-white dark:bg-[#121722] text-[#0f172a] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(17,24,39,0.05)] dark:shadow-none'
                  : 'text-[#64748b] hover:text-[#0f172a] dark:text-[#6e7b91] dark:hover:text-[#eef2f8]'
              }`}
            >
              Real Data
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!isRealMode}
              onClick={() => handleModeSwitch('demo')}
              disabled={Boolean(busyAction)}
              className={`h-7 px-3 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                !isRealMode
                  ? 'bg-white dark:bg-[#121722] text-[#0f172a] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(17,24,39,0.05)] dark:shadow-none'
                  : 'text-[#64748b] hover:text-[#0f172a] dark:text-[#6e7b91] dark:hover:text-[#eef2f8]'
              }`}
            >
              Demo Data
            </button>
          </div>

          {!isRealMode && availableYears.length > 0 && (
            <div
              className="inline-flex items-center p-1 rounded-lg bg-[#ebeef4] dark:bg-[#19202e] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]"
              role="tablist"
              aria-label="Overview timeframe filter"
            >
              {(['all', ...availableYears] as const).map((yr) => (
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
          )}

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

      {/* Real Data Onboarding Empty State when no dataset is loaded yet */}
      {!loading && isRealMode && !hasData ? (
        <Surface variant="elevated" className="p-6 sm:p-8 space-y-6 stagger-1">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#2563eb] dark:text-[#3b82f6]" strokeWidth={1.5} />
                <span className="text-xs font-mono text-[#2563eb] dark:text-[#3b82f6]">
                  Real Data Mode · Gemini Ready
                </span>
              </div>
              <h2 className="text-xl font-medium text-[#0f172a] dark:text-[#eef2f8]">
                Load live real-world data or upload a CSV
              </h2>
              <p className="text-sm text-[#475569] dark:text-[#9aa5b8] max-w-2xl">
                No demo records are shown by default. Fetch a live public dataset analyzed by Gemini, upload your own CSV file, or switch to the optional Demo Data workspace anytime.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button
                variant="primary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={Boolean(busyAction)}
              >
                {busyAction === 'csv_upload' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" strokeWidth={1.5} />
                )}
                <span>Upload CSV</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleModeSwitch('demo')}
                disabled={Boolean(busyAction)}
              >
                <Database className="w-4 h-4" strokeWidth={1.5} />
                <span>Use Demo Data</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {connectors.map((c) => (
              <div
                key={c.id}
                className="p-4 rounded-xl bg-[#f4f6f9] dark:bg-[#0b0e16] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Globe className="w-4 h-4 text-[#2563eb] dark:text-[#3b82f6]" strokeWidth={1.5} />
                    <span className="text-[11px] font-mono text-[#64748b] dark:text-[#6e7b91]">
                      {c.sourceLabel}
                    </span>
                  </div>
                  <h3 className="text-sm font-medium text-[#0f172a] dark:text-[#eef2f8]">
                    {c.name}
                  </h3>
                  <p className="text-xs text-[#475569] dark:text-[#9aa5b8] leading-relaxed">
                    {c.description}
                  </p>
                </div>

                <Button
                  size="xs"
                  variant="accent"
                  onClick={() => handleFetchLiveConnector(c.id)}
                  disabled={Boolean(busyAction)}
                >
                  {busyAction === c.id ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Fetching + analyzing...</span>
                    </>
                  ) : (
                    <>
                      <span>Fetch live & analyze with Gemini</span>
                      <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </>
                  )}
                </Button>
              </div>
            ))}
          </div>
        </Surface>
      ) : (
        <>
          {/* 4-Column Stat Cards */}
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
                    className="p-5 flex flex-col justify-between gap-4 min-w-0 overflow-hidden"
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-xs text-[#64748b] dark:text-[#6e7b91] truncate min-w-0">
                          {card.label}
                        </span>
                        {idx === 0 && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#2563eb] dark:bg-[#3b82f6] shrink-0" />
                        )}
                      </div>
                      <div
                        title={card.fullValue}
                        className="text-xl sm:text-2xl leading-tight font-medium font-mono tabular-nums text-[#0f172a] dark:text-[#eef2f8] truncate"
                      >
                        {card.value}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-xs pt-2 border-t border-[#0f172a]/[0.06] dark:border-[#eef2f8]/[0.06] min-w-0">
                      {card.delta !== null ? (
                        <>
                          <span
                            className={`inline-flex items-center gap-1 font-mono tabular-nums font-medium shrink-0 ${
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
                          <span className="text-[#64748b] dark:text-[#6e7b91] truncate min-w-0">
                            {card.meta}
                          </span>
                        </>
                      ) : (
                        <span
                          title={card.meta}
                          className="text-[#64748b] dark:text-[#6e7b91] font-mono tabular-nums truncate min-w-0"
                        >
                          {card.meta}
                        </span>
                      )}
                    </div>
                  </Surface>
                ))}
          </section>

          {/* Gemini Live Executive Insights */}
          {!loading && (geminiSummary || geminiInsights.length > 0) && (
            <Surface className="p-6 space-y-3 stagger-1">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#2563eb] dark:text-[#3b82f6]" strokeWidth={1.5} />
                  <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                    {insightsSource === 'gemini'
                      ? 'Gemini live executive brief'
                      : 'Statistical executive brief'}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={handleRefreshGeminiInsights}
                    disabled={Boolean(busyAction)}
                  >
                    {busyAction === 'refresh_insights' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                    )}
                    <span>Refresh Gemini</span>
                  </Button>
                  {isRealMode && (
                    <>
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={Boolean(busyAction)}
                      >
                        <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>Upload CSV</span>
                      </Button>
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => navigate('/data-sources')}
                      >
                        <span>Switch live feed</span>
                      </Button>
                    </>
                  )}
                </div>
              </div>
              {geminiSummary && (
                <p className="text-sm text-[#0f172a] dark:text-[#eef2f8] leading-relaxed">
                  {geminiSummary}
                </p>
              )}
              {geminiInsights.length > 0 && (
                <ul className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                  {geminiInsights.slice(0, 3).map((ins, idx) => (
                    <li
                      key={idx}
                      className="p-3 rounded-lg bg-[#f4f6f9] dark:bg-[#0b0e16] border border-[#0f172a]/[0.06] dark:border-[#eef2f8]/[0.06] text-xs text-[#475569] dark:text-[#9aa5b8] leading-relaxed"
                    >
                      {ins}
                    </li>
                  ))}
                </ul>
              )}
            </Surface>
          )}

          {/* Primary Visual Band */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch stagger-2">
            <Surface
              variant="elevated"
              className="xl:col-span-8 p-6 flex flex-col justify-between min-w-0 overflow-hidden"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 mb-5 min-w-0">
                <div className="min-w-0 max-w-full">
                  <div className="flex flex-wrap items-center gap-3 min-w-0">
                    <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8] truncate">
                      {isRealMode
                        ? `${formatColumnHeader(realSummary?.metricColumn || 'metric')} trend`
                        : chartMetric === 'revenue'
                          ? 'Revenue trajectory'
                          : chartMetric === 'orders'
                            ? 'Order volume trajectory'
                            : 'Average order value'}
                    </h2>
                    {revenueSeries.length > 0 && (
                      <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono tabular-nums bg-[#ebeef4] dark:bg-[#19202e] text-[#475569] dark:text-[#9aa5b8] max-w-full truncate">
                        Peak {trajectoryStats.peakLabel}:{' '}
                        {formatChartVal(
                          trajectoryStats.peakValue,
                          Math.abs(trajectoryStats.peakValue) >= 1_000_000
                        )}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                    {isRealMode
                      ? `Live ${realSummary?.name ?? 'dataset'} distribution · dashed line indicates period mean`
                      : 'Monthly non-cancelled performance · dashed line indicates period mean'}
                  </p>
                </div>

                {!isRealMode && (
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
                  </div>
                )}
              </div>

              {loading ? (
                <Skeleton className="h-80 w-full" />
              ) : revenueSeries.length === 0 ? (
                <div className="h-80 w-full flex items-center justify-center text-xs text-[#64748b] dark:text-[#6e7b91]">
                  No records available for selected period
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
                        width={62}
                      />
                      <Tooltip
                        content={
                          <OverviewTooltip
                            isRealMode={isRealMode}
                            metricLabel={formatColumnHeader(realSummary?.metricColumn || 'value')}
                            formatVal={formatChartVal}
                          />
                        }
                      />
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
                        dataKey={isRealMode ? 'revenue' : chartMetric}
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

            {/* Right Breakdown Card */}
            <Surface className="xl:col-span-4 p-6 flex flex-col justify-between min-w-0 overflow-hidden">
              <div className="min-w-0">
                <div className="flex items-start justify-between gap-2 mb-5 min-w-0">
                  <div className="min-w-0">
                    <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8] truncate">
                      {isRealMode
                        ? `Top ${formatColumnHeader(realSummary?.labelColumn || 'segments')}`
                        : 'Regional revenue'}
                    </h2>
                    <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5 truncate">
                      {isRealMode
                        ? `Share by ${formatColumnHeader(realSummary?.metricColumn || 'value')}`
                        : 'Share and average order value by territory'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/dashboards')}
                    className="text-xs font-medium text-[#475569] dark:text-[#9aa5b8] hover:text-[#0f172a] dark:hover:text-[#eef2f8] whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150"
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
                ) : isRealMode ? (
                  <div className="space-y-4">
                    {(realSummary?.segments ?? []).map((seg, idx) => (
                      <div key={seg.label} className="space-y-1.5 min-w-0">
                        <div className="flex items-baseline justify-between gap-2 text-xs min-w-0">
                          <span className="font-medium text-[#0f172a] dark:text-[#eef2f8] flex items-center gap-2 min-w-0 flex-1">
                            <span className="text-[11px] font-mono tabular-nums text-[#64748b] dark:text-[#6e7b91] w-3 shrink-0">
                              {idx + 1}
                            </span>
                            <span className="truncate">{seg.label}</span>
                          </span>
                          <span
                            title={formatChartVal(seg.value, false)}
                            className="font-mono tabular-nums font-medium text-[#0f172a] dark:text-[#eef2f8] shrink-0"
                          >
                            {formatChartVal(seg.value, Math.abs(seg.value) >= 1_000_000)}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-[#ebeef4] dark:bg-[#19202e] overflow-hidden">
                          <div
                            className={`h-full w-full origin-left rounded-full ${
                              idx === 0
                                ? 'bg-[#2563eb] dark:bg-[#3b82f6]'
                                : 'bg-[#94a3b8] dark:bg-[#475569]'
                            }`}
                            style={{
                              transform: `scaleX(${Math.max(0.04, Math.min(1, seg.sharePct / 100))})`,
                            }}
                          />
                        </div>
                        <div className="text-right text-[11px] font-mono tabular-nums text-[#64748b] dark:text-[#6e7b91]">
                          {seg.sharePct.toFixed(1)}%
                        </div>
                      </div>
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
                        <div key={r.region} className="space-y-1.5 min-w-0">
                          <div className="flex items-baseline justify-between gap-2 text-xs min-w-0">
                            <span className="font-medium text-[#0f172a] dark:text-[#eef2f8] flex items-center gap-2 min-w-0 flex-1">
                              <span className="text-[11px] font-mono tabular-nums text-[#64748b] dark:text-[#6e7b91] w-3 shrink-0">
                                {idx + 1}
                              </span>
                              <span className="truncate">{r.region}</span>
                            </span>
                            <span className="font-mono tabular-nums font-medium text-[#0f172a] dark:text-[#eef2f8] shrink-0">
                              {formatCurrency(rev, Math.abs(rev) >= 1_000_000)}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#ebeef4] dark:bg-[#19202e] overflow-hidden">
                            <div
                              className={`h-full w-full origin-left rounded-full transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                                idx === 0
                                  ? 'bg-[#2563eb] dark:bg-[#3b82f6]'
                                  : 'bg-[#94a3b8] dark:bg-[#475569]'
                              }`}
                              style={{
                                transform: `scaleX(${Math.max(0.04, Math.min(1, share / 100))})`,
                              }}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs text-[#64748b] dark:text-[#6e7b91] font-mono tabular-nums min-w-0">
                            <span className="truncate min-w-0">
                              {r.customers} accounts · {r.orders} orders · AOV{' '}
                              {formatCurrency(r.avg_order_value)}
                            </span>
                            <span className="shrink-0">{share.toFixed(1)}%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </Surface>
          </section>

          {/* Secondary Strip: Live Table + Recent Inquiries */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 stagger-3">
            <Surface className="xl:col-span-7 p-6 min-w-0 overflow-hidden">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                    {isRealMode
                      ? `${realSummary?.name ?? 'Dataset'} records`
                      : 'Top products by revenue'}
                  </h2>
                  <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                    {isRealMode
                      ? `Live rows from ${realSummary?.sourceLabel ?? 'active source'}`
                      : 'Line-item realized sales and gross margin'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/dashboards')}
                  className="text-xs font-medium text-[#475569] dark:text-[#9aa5b8] hover:text-[#0f172a] dark:hover:text-[#eef2f8] whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150"
                >
                  View full table
                </button>
              </div>

              {loading ? (
                <div className="space-y-3">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton key={i} className="h-10 w-full" />
                  ))}
                </div>
              ) : isRealMode ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] text-xs font-mono text-[#64748b] dark:text-[#6e7b91]">
                        {(realSummary?.columns ?? []).slice(0, 6).map((c) => (
                          <th key={c} className="pb-2 pr-3 font-normal whitespace-nowrap">
                            {formatColumnHeader(c)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#0f172a]/[0.06] dark:divide-[#eef2f8]/[0.06]">
                      {(realSummary?.topRows ?? []).map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className="hover:bg-[#ebeef4]/60 dark:hover:bg-[#19202e]/60 transition-colors duration-150"
                        >
                          {(realSummary?.columns ?? []).slice(0, 6).map((c) => (
                            <td
                              key={c}
                              className={`py-2.5 pr-3 whitespace-nowrap text-[#0f172a] dark:text-[#eef2f8] ${
                                typeof row[c] === 'number' ? 'font-mono tabular-nums' : ''
                              }`}
                            >
                              {formatCellValue(c, row[c])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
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

            <Surface className="xl:col-span-5 p-6 min-w-0 overflow-hidden">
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

          {/* Dynamic Gemini Suggested Queries */}
          {suggestedPrompts.length > 0 && (
            <Surface className="p-6 stagger-4">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                    Gemini suggested inquiries
                  </h2>
                  <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                    Generated from your active dataset schema
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {suggestedPrompts.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => navigate(`/analyst?q=${encodeURIComponent(q)}`)}
                    className="p-3 text-left flex items-center justify-between gap-2 text-xs rounded-lg border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] bg-[#f4f6f9] dark:bg-[#0b0e16] hover:border-[#0f172a]/[0.18] dark:hover:border-[#eef2f8]/[0.18] text-[#0f172a] dark:text-[#eef2f8] transition-colors duration-150 cursor-pointer group min-w-0 overflow-hidden"
                  >
                    <span className="truncate min-w-0">{q}</span>
                    <ArrowUpRight
                      className="w-4 h-4 text-[#64748b] dark:text-[#6e7b91] group-hover:text-[#2563eb] dark:group-hover:text-[#3b82f6] shrink-0 transition-colors duration-150"
                      strokeWidth={1.5}
                    />
                  </button>
                ))}
              </div>
            </Surface>
          )}
        </>
      )}
    </div>
  );
}
