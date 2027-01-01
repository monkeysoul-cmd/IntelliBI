import axios from 'axios';
import { supabase } from '../utils/supabase';
import type {
  AnalyticsQueryResponse,
  AuthPreviewInfo,
  CategoryMetricRow,
  DashboardKpis,
  DatabaseStatusInfo,
  DataMode,
  LiveConnectorInfo,
  PipelineTraceStep,
  ProductMetricRow,
  QueryHistoryItem,
  RealDatasetMeta,
  RealDatasetSummary,
  RecentQuerySummary,
  RegionMetricRow,
  RevenueSeriesPoint,
  SavedReport,
  SchemaRelationship,
  TableSchemaInfo,
  UserProfile,
  WorkspaceSettings,
} from '../types/api';

let authTokenMemory: string | null =
  typeof window !== 'undefined' ? window.sessionStorage.getItem('intellibi_jwt') : null;

export function setAuthToken(token: string | null) {
  authTokenMemory = token;
  if (typeof window !== 'undefined') {
    if (token) {
      window.sessionStorage.setItem('intellibi_jwt', token);
    } else {
      window.sessionStorage.removeItem('intellibi_jwt');
    }
  }
}

export function getAuthToken(): string | null {
  return authTokenMemory;
}

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 45000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((req) => {
  if (authTokenMemory) {
    req.headers.Authorization = `Bearer ${authTokenMemory}`;
  }
  return req;
});

let refreshPromise: Promise<string | null> | null = null;

async function tryRefreshSupabaseToken(): Promise<string | null> {
  if (!supabase) return null;
  if (!refreshPromise) {
    refreshPromise = supabase.auth
      .refreshSession()
      .then(({ data }) => {
        const nextToken = data.session?.access_token ?? null;
        if (nextToken) {
          setAuthToken(nextToken);
        }
        return nextToken;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

apiClient.interceptors.response.use(
  (res) => res,
  async (err) => {
    const config = err.config as (typeof err.config & { _retriedAuth?: boolean }) | undefined;
    if (err.response?.status === 401) {
      if (config && !config._retriedAuth && supabase) {
        const refreshed = await tryRefreshSupabaseToken();
        if (refreshed) {
          config._retriedAuth = true;
          config.headers = config.headers ?? {};
          config.headers.Authorization = `Bearer ${refreshed}`;
          return apiClient.request(config);
        }
      }
      const hadToken = Boolean(authTokenMemory);
      setAuthToken(null);
      if (hadToken && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('intellibi:unauthorized'));
      }
    }
    return Promise.reject(err);
  }
);

export interface AuthResponse {
  token: string;
  user: UserProfile;
  settings: WorkspaceSettings;
}

export const authApi = {
  async login(email: string, password: string): Promise<AuthResponse> {
    const { data } = await apiClient.post<AuthResponse>('/auth/login', { email, password });
    return data;
  },
  async register(name: string, email: string, password: string): Promise<AuthResponse> {
    const { data } = await apiClient.post<AuthResponse>('/auth/register', { name, email, password });
    return data;
  },
  async demoSession(): Promise<AuthResponse> {
    const { data } = await apiClient.post<AuthResponse>('/auth/demo');
    return data;
  },
  async mode(): Promise<{ demoEnabled: boolean; supabaseEnabled?: boolean }> {
    const { data } = await apiClient.get<{ demoEnabled: boolean; supabaseEnabled?: boolean }>(
      '/auth/mode'
    );
    return data;
  },
  async preview(): Promise<AuthPreviewInfo> {
    const { data } = await apiClient.get<AuthPreviewInfo>('/auth/preview');
    return data;
  },
  async logout(tokenOverride?: string | null): Promise<{ ok: boolean }> {
    const token = tokenOverride ?? authTokenMemory;
    const { data } = await apiClient.post<{ ok: boolean }>(
      '/auth/logout',
      undefined,
      token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
    );
    return data;
  },
  async me(): Promise<{ user: UserProfile; settings: WorkspaceSettings }> {
    const { data } = await apiClient.get<{ user: UserProfile; settings: WorkspaceSettings }>('/auth/me');
    return data;
  },
  async updateSettings(
    settings: Partial<WorkspaceSettings>
  ): Promise<{ settings: WorkspaceSettings }> {
    const { data } = await apiClient.patch<{ settings: WorkspaceSettings }>('/auth/settings', settings);
    return data;
  },
};

export const dashboardApi = {
  async getOverview(): Promise<{
    dataMode: DataMode;
    hasData: boolean;
    kpis: DashboardKpis | null;
    realSummary: RealDatasetSummary | null;
    availableYears: string[];
    dateRangeLabel: string | null;
    latestYear?: string;
    recentQueries: RecentQuerySummary[];
  }> {
    const { data } = await apiClient.get('/dashboard/overview');
    return data;
  },
  async getInsights(refresh = false): Promise<{
    dataMode: DataMode;
    hasData: boolean;
    datasetName: string | null;
    summary: string | null;
    insights: string[];
    suggestedPrompts: string[];
    source: 'gemini' | 'statistical';
  }> {
    const { data } = await apiClient.get('/dashboard/insights', {
      params: refresh ? { refresh: '1' } : undefined,
    });
    return data;
  },
  async getRevenue(params?: {
    year?: string;
    region?: string;
    category?: string;
  }): Promise<{ dataMode?: DataMode; hasData?: boolean; series: RevenueSeriesPoint[] }> {
    const { data } = await apiClient.get('/dashboard/revenue', { params });
    return data;
  },
  async getProducts(params?: {
    year?: string;
    region?: string;
    category?: string;
    limit?: number;
  }): Promise<{
    dataMode?: DataMode;
    hasData?: boolean;
    products: ProductMetricRow[];
    categories: string[];
    realSummary?: RealDatasetSummary | null;
  }> {
    const { data } = await apiClient.get('/dashboard/products', { params });
    return data;
  },
  async getRegions(params?: {
    year?: string;
    region?: string;
    category?: string;
  }): Promise<{
    dataMode?: DataMode;
    hasData?: boolean;
    regions: RegionMetricRow[];
    categories: CategoryMetricRow[];
  }> {
    const { data } = await apiClient.get('/dashboard/regions', { params });
    return data;
  },
};

export const databaseApi = {
  async getStatus(): Promise<DatabaseStatusInfo> {
    const { data } = await apiClient.get('/database/status');
    return data;
  },
  async getSchema(): Promise<{
    dialect: string;
    engine: string;
    dataMode?: DataMode;
    tables: TableSchemaInfo[];
    relationships: SchemaRelationship[];
  }> {
    const { data } = await apiClient.get('/database/schema');
    return data;
  },
  async getTablePreview(tableName: string): Promise<{
    table: string;
    columns: string[];
    rows: Record<string, unknown>[];
    executionTimeMs: number;
  }> {
    const { data } = await apiClient.get(`/database/tables/${encodeURIComponent(tableName)}/preview`);
    return data;
  },
  async getRealDatasets(): Promise<{
    dataMode: DataMode;
    connectors: LiveConnectorInfo[];
    datasets: RealDatasetMeta[];
  }> {
    const { data } = await apiClient.get('/database/real/datasets');
    return data;
  },
  async fetchLiveRealDataset(
    connector: 'live_crypto' | 'live_fx' | 'live_worldbank'
  ): Promise<{ dataset: RealDatasetMeta; aiSource: 'gemini' | 'statistical' }> {
    const { data } = await apiClient.post('/database/real/fetch-live', { connector });
    return data;
  },
  async uploadRealCsv(
    name: string,
    csvText: string
  ): Promise<{ dataset: RealDatasetMeta; aiSource: 'gemini' | 'statistical' }> {
    const { data } = await apiClient.post('/database/real/upload-csv', { name, csvText });
    return data;
  },
  async activateRealDataset(datasetId: number): Promise<{ ok: boolean }> {
    const { data } = await apiClient.post(`/database/real/${datasetId}/activate`);
    return data;
  },
  async deleteRealDataset(datasetId: number): Promise<{ ok: boolean }> {
    const { data } = await apiClient.delete(`/database/real/${datasetId}`);
    return data;
  },
};

export interface StreamHandlers {
  onNodeEvent?: (step: PipelineTraceStep) => void;
  onResult: (result: AnalyticsQueryResponse) => void;
  onError: (message: string) => void;
}

export const analyticsApi = {
  async queryStream(
    payload: {
      question: string;
      conversationId: string;
      conversationHistory: Array<{
        question: string;
        generatedSql?: string | null;
        summary?: string | null;
      }>;
    },
    handlers: StreamHandlers,
    signal?: AbortSignal
  ): Promise<void> {
    const buildHeaders = (token: string | null) => ({
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    });

    let res = await fetch('/api/analytics/query/stream', {
      method: 'POST',
      headers: buildHeaders(authTokenMemory),
      body: JSON.stringify(payload),
      signal,
    });

    if (res.status === 401 && supabase && !signal?.aborted) {
      const refreshed = await tryRefreshSupabaseToken();
      if (refreshed) {
        res = await fetch('/api/analytics/query/stream', {
          method: 'POST',
          headers: buildHeaders(refreshed),
          body: JSON.stringify(payload),
          signal,
        });
      }
    }

    if (!res.ok) {
      if (res.status === 401) {
        const hadToken = Boolean(authTokenMemory);
        setAuthToken(null);
        if (hadToken && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('intellibi:unauthorized'));
        }
      }
      let msg = `Request failed (${res.status})`;
      try {
        const errJson = await res.json();
        if (errJson?.error) msg = errJson.error;
      } catch {
        // ignore JSON parse error
      }
      handlers.onError(msg);
      return;
    }

    const reader = res.body?.getReader();
    if (!reader) {
      handlers.onError('Streaming response body unavailable.');
      return;
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let receivedTerminal = false;

    const processChunk = (chunk: string) => {
      const dataLines = chunk
        .split(/\r?\n/)
        .filter((l) => l.trimStart().startsWith('data: '));
      for (const line of dataLines) {
        try {
          const raw = line.slice(line.indexOf('data: ') + 6).trim();
          const event = JSON.parse(raw);
          if (event.type === 'node_start' || event.type === 'node_complete') {
            handlers.onNodeEvent?.({
              node: event.node,
              label: event.label,
              status: event.status,
              durationMs: event.durationMs ?? 0,
              detail: event.detail,
            });
          } else if (event.type === 'result') {
            receivedTerminal = true;
            handlers.onResult(event.payload as AnalyticsQueryResponse);
          } else if (event.type === 'error') {
            receivedTerminal = true;
            handlers.onError(event.error || 'Workflow execution failed.');
          }
        } catch {
          // Ignore malformed chunk
        }
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          if (buffer.trim()) {
            for (const chunk of buffer.split(/\r?\n\r?\n/)) {
              if (chunk.trim()) processChunk(chunk);
            }
          }
          break;
        }
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split(/\r?\n\r?\n/);
        buffer = chunks.pop() ?? '';

        for (const chunk of chunks) {
          processChunk(chunk);
        }
      }
    } finally {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
      }
      reader.releaseLock();
    }

    if (!receivedTerminal && !signal?.aborted) {
      handlers.onError('The analytics stream closed before completing. Please try again.');
    }
  },

  async getHistory(params?: {
    search?: string;
    status?: string;
  }): Promise<{ items: QueryHistoryItem[] }> {
    const { data } = await apiClient.get('/analytics/history', { params });
    return data;
  },

  async getHistoryItem(queryId: number): Promise<AnalyticsQueryResponse> {
    const { data } = await apiClient.get(`/analytics/history/${queryId}`);
    return data;
  },

  async submitFeedback(queryId: number, feedback: 'helpful' | 'needs_improvement'): Promise<void> {
    await apiClient.post('/analytics/feedback', { queryId, feedback });
  },
};

export const reportsApi = {
  async list(): Promise<{ reports: SavedReport[] }> {
    const { data } = await apiClient.get('/reports');
    return data;
  },
  async generate(payload: {
    title: string;
    description: string;
    queryHistoryId?: number | null;
    question: string;
    generatedSql: string | null;
    summary: string;
    insights: string[];
    visualization: unknown;
    columns: string[];
    rows: Record<string, unknown>[];
  }): Promise<SavedReport> {
    const { data } = await apiClient.post('/reports/generate', payload);
    return data;
  },
  async remove(reportId: number): Promise<void> {
    await apiClient.delete(`/reports/${reportId}`);
  },
  async download(reportId: number, format: 'csv' | 'md', filename: string): Promise<void> {
    const response = await apiClient.get(`/reports/${reportId}/download`, {
      params: { format },
      responseType: 'blob',
    });
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filename}.${format}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
