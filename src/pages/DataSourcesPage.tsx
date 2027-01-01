import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  Check,
  Database,
  Globe,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { databaseApi } from '../services/api';
import type {
  DatabaseStatusInfo,
  LiveConnectorInfo,
  RealDatasetMeta,
  SchemaRelationship,
  TableSchemaInfo,
} from '../types/api';
import { Badge, Button, Skeleton, Surface } from '../components/ui/Primitives';
import { formatCellValue, formatColumnHeader, formatNumber } from '../utils/formatters';
import { cn } from '../utils/cn';

export function DataSourcesPage() {
  const navigate = useNavigate();
  const { settings, switchDataMode } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [status, setStatus] = useState<DatabaseStatusInfo | null>(null);
  const [tables, setTables] = useState<TableSchemaInfo[]>([]);
  const [relationships, setRelationships] = useState<SchemaRelationship[]>([]);
  const [connectors, setConnectors] = useState<LiveConnectorInfo[]>([]);
  const [realDatasets, setRealDatasets] = useState<RealDatasetMeta[]>([]);
  const [selectedTable, setSelectedTable] = useState<string>('');
  const [preview, setPreview] = useState<{
    columns: string[];
    rows: Record<string, unknown>[];
    executionTimeMs: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statusRes, schemaRes, realRes] = await Promise.all([
        databaseApi.getStatus(),
        databaseApi.getSchema(),
        databaseApi.getRealDatasets(),
      ]);
      setStatus(statusRes);
      const schemaTables = schemaRes.tables ?? [];
      setTables(schemaTables);
      setRelationships(schemaRes.relationships ?? []);
      setConnectors(realRes.connectors ?? []);
      setRealDatasets(realRes.datasets ?? []);

      if (schemaTables.length > 0) {
        const nextSelected = schemaTables.some((t) => t.name === selectedTable)
          ? selectedTable
          : schemaTables[0].name;
        setSelectedTable(nextSelected);
        setLoadingPreview(true);
        databaseApi
          .getTablePreview(nextSelected)
          .then((res) => setPreview(res))
          .catch(() => setPreview(null))
          .finally(() => setLoadingPreview(false));
      } else {
        setSelectedTable('');
        setPreview(null);
      }
    } catch (err) {
      console.error('Failed to load database schema', err);
      setError('Unable to load PostgreSQL database status and schema metadata.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, settings.dataMode]);

  useEffect(() => {
    if (!selectedTable) return;
    let active = true;
    setLoadingPreview(true);
    databaseApi
      .getTablePreview(selectedTable)
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch(() => {
        if (active) setPreview(null);
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });
    return () => {
      active = false;
    };
  }, [selectedTable, settings.dataMode]);

  const handleFetchLive = async (connector: 'live_crypto' | 'live_fx' | 'live_worldbank') => {
    setBusyAction(connector);
    setError(null);
    try {
      await databaseApi.fetchLiveRealDataset(connector);
      if (settings.dataMode !== 'real') {
        await switchDataMode('real');
      } else {
        await loadData();
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Failed to fetch live public dataset.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 550_000) {
      setError('CSV file exceeds 550 KB size limit.');
      return;
    }
    setBusyAction('csv_upload');
    setError(null);
    try {
      const csvText = await file.text();
      await databaseApi.uploadRealCsv(file.name.replace(/\.csv$/i, '') || 'Uploaded CSV', csvText);
      if (settings.dataMode !== 'real') {
        await switchDataMode('real');
      } else {
        await loadData();
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Failed to upload CSV dataset.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleActivateDataset = async (id: number) => {
    setBusyAction(`activate_${id}`);
    setError(null);
    try {
      await databaseApi.activateRealDataset(id);
      if (settings.dataMode !== 'real') {
        await switchDataMode('real');
      } else {
        await loadData();
      }
    } catch {
      setError('Unable to activate dataset.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteDataset = async (id: number) => {
    setBusyAction(`delete_${id}`);
    setError(null);
    try {
      await databaseApi.deleteRealDataset(id);
      await loadData();
    } catch {
      setError('Unable to delete dataset.');
    } finally {
      setBusyAction(null);
    }
  };

  const isRealMode = settings.dataMode === 'real';
  const activeSchema = tables.find((t) => t.name === selectedTable) ?? tables[0];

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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
        <div>
          <h1 className="text-2xl sm:text-3xl font-medium text-[#0f172a] dark:text-[#eef2f8]">
            Data sources
          </h1>
          <p className="text-sm text-[#64748b] dark:text-[#6e7b91] mt-1">
            Fetch live public feeds with Gemini, upload real CSV files, or inspect the optional demo warehouse
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="inline-flex items-center p-1 rounded-lg bg-[#ebeef4] dark:bg-[#19202e] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]"
            role="tablist"
            aria-label="Data source mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={isRealMode}
              onClick={() => switchDataMode('real')}
              className={`h-7 px-3 text-xs font-medium rounded-md transition-colors duration-150 cursor-pointer ${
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
              onClick={() => switchDataMode('demo')}
              className={`h-7 px-3 text-xs font-medium rounded-md transition-colors duration-150 cursor-pointer ${
                !isRealMode
                  ? 'bg-white dark:bg-[#121722] text-[#0f172a] dark:text-[#eef2f8] shadow-[0_1px_2px_rgba(17,24,39,0.05)] dark:shadow-none'
                  : 'text-[#64748b] hover:text-[#0f172a] dark:text-[#6e7b91] dark:hover:text-[#eef2f8]'
              }`}
            >
              Demo Data
            </button>
          </div>

          <Button
            size="sm"
            variant="primary"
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

      {/* Connection Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 stagger-1">
        <Surface className="p-5 space-y-2">
          <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block">Database engine</span>
          <p className="text-sm font-medium text-[#0f172a] dark:text-[#eef2f8] font-mono">
            {status ? status.version : 'Connecting...'}
          </p>
          <div className="flex items-center gap-2 text-xs font-mono text-[#047857] dark:text-[#34d399]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#047857] dark:bg-[#34d399] shrink-0" />
            <span>Connected · {status?.latencyMs ?? 0}ms</span>
          </div>
        </Surface>

        <Surface className="p-5 space-y-2">
          <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block">
            {isRealMode ? 'Your real datasets' : 'Demo warehouse tables'}
          </span>
          <p className="text-2xl font-medium font-mono tabular-nums text-[#0f172a] dark:text-[#eef2f8]">
            {status ? status.tableCount : '—'}
          </p>
          <p className="text-xs text-[#64748b] dark:text-[#6e7b91] font-mono tabular-nums">
            {status ? `${formatNumber(status.totalRecords)} records indexed` : '—'}
          </p>
        </Surface>

        <Surface className="p-5 space-y-2">
          <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block">Active mode</span>
          <p className="text-sm font-medium text-[#0f172a] dark:text-[#eef2f8] font-mono">
            {isRealMode ? 'Real Data + Gemini' : 'Optional Demo Data'}
          </p>
          <p className="text-xs text-[#64748b] dark:text-[#6e7b91] truncate">
            {status?.activeDatasetName || 'No active dataset loaded'}
          </p>
        </Surface>

        <Surface className="p-5 space-y-2">
          <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block">AI analysis engine</span>
          <p className="text-sm font-medium font-mono text-[#0f172a] dark:text-[#eef2f8]">
            {status?.llmModel || 'gemini-2.5-flash'}
          </p>
          <p className="text-xs text-[#64748b] dark:text-[#6e7b91]">
            {status?.aiConfigured ? 'Gemini key active' : 'Gemini key missing'}
          </p>
        </Surface>
      </div>

      {/* Live Public Data Connectors (Gemini Enriched) */}
      <Surface className="p-6 space-y-4 stagger-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
              Live public data connectors
            </h2>
            <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
              Pull real-time external datasets and analyze them immediately using your Gemini API key
            </p>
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
                <h3 className="text-sm font-medium text-[#0f172a] dark:text-[#eef2f8]">{c.name}</h3>
                <p className="text-xs text-[#475569] dark:text-[#9aa5b8] leading-relaxed">
                  {c.description}
                </p>
              </div>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => handleFetchLive(c.id)}
                disabled={Boolean(busyAction)}
              >
                {busyAction === c.id ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Fetching + analyzing...</span>
                  </>
                ) : (
                  <>
                    <span>Fetch live & analyze</span>
                    <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </>
                )}
              </Button>
            </div>
          ))}
        </div>
      </Surface>

      {/* Main Schema Explorer Split */}
      {isRealMode && tables.length === 0 ? (
        <Surface className="p-10 text-center space-y-3 stagger-2">
          <Database className="w-6 h-6 text-[#64748b] dark:text-[#6e7b91] mx-auto" strokeWidth={1.5} />
          <p className="text-sm font-medium text-[#0f172a] dark:text-[#eef2f8]">
            No real datasets imported yet
          </p>
          <p className="text-xs text-[#64748b] dark:text-[#6e7b91] max-w-md mx-auto">
            Fetch one of the live public data feeds above, upload your own CSV file, or toggle Demo Data ON if you want to explore the sample PostgreSQL warehouse.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button size="xs" variant="primary" onClick={() => fileInputRef.current?.click()}>
              Upload CSV
            </Button>
            <Button size="xs" variant="secondary" onClick={() => switchDataMode('demo')}>
              Use Demo Data
            </Button>
          </div>
        </Surface>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start stagger-2">
          {/* Left Selector Column */}
          <Surface className="lg:col-span-4 p-4 space-y-3">
            <div className="px-2 text-xs text-[#64748b] dark:text-[#6e7b91]">
              {isRealMode ? 'Imported real datasets' : 'Demo PostgreSQL tables'}
            </div>
            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : isRealMode ? (
              <div className="space-y-1.5">
                {realDatasets.map((ds) => (
                  <div
                    key={ds.id}
                    className={cn(
                      'p-2.5 rounded-lg border transition-colors duration-150 space-y-2',
                      ds.isActive
                        ? 'bg-[#ebeef4] border-[#0f172a]/[0.1] dark:bg-[#19202e] dark:border-[#eef2f8]/[0.1]'
                        : 'bg-transparent border-[#0f172a]/[0.06] dark:border-[#eef2f8]/[0.06]'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleActivateDataset(ds.id)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <p className="text-xs font-medium text-[#0f172a] dark:text-[#eef2f8] truncate flex items-center gap-1.5">
                          {ds.isActive && (
                            <Check className="w-3.5 h-3.5 text-[#047857] dark:text-[#34d399] shrink-0" />
                          )}
                          <span className="truncate">{ds.name}</span>
                        </p>
                        <span className="text-[11px] font-mono text-[#64748b] dark:text-[#6e7b91]">
                          {ds.columns.length} cols · {formatNumber(ds.rowCount)} rows
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDataset(ds.id)}
                        aria-label={`Delete ${ds.name}`}
                        disabled={Boolean(busyAction)}
                        className="p-1 rounded text-[#64748b] hover:text-[#dc2626] dark:hover:text-[#f87171] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-1">
                {tables.map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => setSelectedTable(t.name)}
                    className={cn(
                      'w-full px-3 py-2 rounded-lg text-left transition-colors duration-150 cursor-pointer flex items-center justify-between gap-2',
                      selectedTable === t.name
                        ? 'bg-[#ebeef4] text-[#0f172a] font-medium dark:bg-[#19202e] dark:text-[#eef2f8]'
                        : 'text-[#475569] dark:text-[#9aa5b8] hover:bg-[#ebeef4]/60 dark:hover:bg-[#19202e]/60'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-mono font-medium truncate">{t.name}</p>
                      <span className="text-xs text-[#64748b] dark:text-[#6e7b91]">
                        {t.columns.length} columns
                      </span>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-[#64748b] dark:text-[#6e7b91] shrink-0">
                      {formatNumber(t.rowCount)} rows
                    </span>
                  </button>
                ))}
              </div>
            )}

            {relationships.length > 0 && (
              <div className="pt-4 border-t border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] px-2 space-y-2">
                <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block">
                  Entity relationships
                </span>
                <div className="space-y-2 text-xs font-mono">
                  {relationships.map((rel) => (
                    <div
                      key={rel.constraintName}
                      className="text-[#475569] dark:text-[#9aa5b8] flex items-center gap-1.5 flex-wrap"
                    >
                      <span className="text-[#0f172a] dark:text-[#eef2f8]">
                        {rel.fromTable}.{rel.fromColumn}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#64748b] shrink-0" strokeWidth={1.5} />
                      <span className="text-[#2563eb] dark:text-[#3b82f6]">
                        {rel.toTable}.{rel.toColumn}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Surface>

          {/* Active Table Columns + Sample Data Preview */}
          <div className="lg:col-span-8 space-y-4">
            {activeSchema && (
              <Surface className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-medium font-mono text-[#0f172a] dark:text-[#eef2f8]">
                        {isRealMode ? activeSchema.name : `public.${activeSchema.name}`}
                      </h2>
                      <Badge variant="neutral">{activeSchema.columns?.length ?? 0} columns</Badge>
                    </div>
                    <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-1">
                      {activeSchema.description}
                    </p>
                  </div>
                  <Button
                    size="xs"
                    variant="primary"
                    onClick={() =>
                      navigate(
                        `/analyst?q=${encodeURIComponent(
                          isRealMode
                            ? `Summarize key trends, top performers, and outliers in ${activeSchema.name}.`
                            : `Summarize key metrics, averages, and outliers from the ${activeSchema.name} table.`
                        )}`
                      )
                    }
                  >
                    <Bot className="w-4 h-4" strokeWidth={1.5} />
                    <span>Analyze with Gemini</span>
                  </Button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] text-xs font-mono text-[#64748b] dark:text-[#6e7b91]">
                        <th className="py-2 pr-4 font-normal">Column</th>
                        <th className="py-2 px-3 font-normal">Type</th>
                        <th className="py-2 px-3 font-normal">Nullable</th>
                        <th className="py-2 pl-3 font-normal">Constraint</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#0f172a]/[0.06] dark:divide-[#eef2f8]/[0.06] text-xs">
                      {(activeSchema.columns ?? []).map((col) => (
                        <tr
                          key={col.name}
                          className="hover:bg-[#f4f6f9] dark:hover:bg-[#19202e]/40 transition-colors duration-150"
                        >
                          <td className="py-2.5 pr-4 font-mono font-medium text-[#0f172a] dark:text-[#eef2f8]">
                            {col.name}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[#475569] dark:text-[#9aa5b8]">
                            {col.dataType}
                          </td>
                          <td className="py-2.5 px-3 text-[#64748b] dark:text-[#6e7b91] font-mono">
                            {col.isNullable ? 'NULL' : 'NOT NULL'}
                          </td>
                          <td className="py-2.5 pl-3 font-mono">
                            {col.isPrimaryKey && (
                              <Badge variant="amber" dot>
                                PRIMARY KEY
                              </Badge>
                            )}
                            {col.foreignKey && (
                              <span className="text-xs text-[#2563eb] dark:text-[#3b82f6]">
                                FK → {col.foreignKey.referencesTable}.{col.foreignKey.referencesColumn}
                              </span>
                            )}
                            {!col.isPrimaryKey && !col.foreignKey && (
                              <span className="text-[#64748b] dark:text-[#6e7b91]">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Surface>
            )}

            <Surface className="p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium text-[#0f172a] dark:text-[#eef2f8]">
                    Sample records
                  </h3>
                  <p className="text-xs text-[#64748b] dark:text-[#6e7b91] mt-0.5">
                    First 12 rows (read-only)
                  </p>
                </div>
                {preview && (
                  <span className="text-xs font-mono tabular-nums text-[#64748b] dark:text-[#6e7b91]">
                    {preview.executionTimeMs}ms
                  </span>
                )}
              </div>

              {loadingPreview ? (
                <Skeleton className="h-40 w-full" />
              ) : preview && preview.rows && preview.rows.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[#f4f6f9] dark:bg-[#0b0e16] text-[#475569] dark:text-[#9aa5b8] border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
                      <tr>
                        {(preview.columns ?? []).map((c) => (
                          <th key={c} className="py-2 px-3 whitespace-nowrap font-mono font-normal">
                            {formatColumnHeader(c)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#0f172a]/[0.06] dark:divide-[#eef2f8]/[0.06]">
                      {(preview.rows ?? []).map((row, idx) => (
                        <tr
                          key={idx}
                          className="hover:bg-[#f4f6f9] dark:hover:bg-[#19202e]/40 transition-colors duration-150"
                        >
                          {(preview.columns ?? []).map((c) => (
                            <td
                              key={c}
                              className={cn(
                                'py-2 px-3 whitespace-nowrap text-[#0f172a] dark:text-[#eef2f8]',
                                typeof row[c] === 'number' && 'font-mono tabular-nums text-right'
                              )}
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
                <p className="text-xs text-[#64748b] dark:text-[#6e7b91]">
                  No preview records returned
                </p>
              )}
            </Surface>
          </div>
        </div>
      )}
    </div>
  );
}
