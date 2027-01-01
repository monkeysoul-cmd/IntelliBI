import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Database,
  Download,
  FileDown,
  Lightbulb,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { analyticsApi, dashboardApi, reportsApi } from '../services/api';
import type { AnalyticsQueryResponse, PipelineTraceStep } from '../types/api';
import { Badge, Button, Keycap, Surface } from '../components/ui/Primitives';
import { DynamicChart } from '../components/charts/DynamicChart';
import { AgentPipelineTrace } from '../components/analyst/AgentPipelineTrace';
import { downloadCsvFile, exportReportToPdf } from '../utils/formatters';

export function AnalystPage() {
  const navigate = useNavigate();
  const { settings, switchDataMode } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [suggestedQuestions, setSuggestedQuestions] = useState<string[]>([]);
  const [activeDatasetName, setActiveDatasetName] = useState<string | null>(null);
  const [hasActiveData, setHasActiveData] = useState<boolean>(true);
  const [conversationId, setConversationId] = useState(() => `conv-${Date.now()}`);
  const [messages, setMessages] = useState<AnalyticsQueryResponse[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeQuestion, setActiveQuestion] = useState<string | null>(null);
  const [liveSteps, setLiveSteps] = useState<PipelineTraceStep[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [savedReportIds, setSavedReportIds] = useState<Record<number, boolean>>({});
  const [savingReportId, setSavingReportId] = useState<number | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<number, 'helpful' | 'needs_improvement'>>({});
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const initializedParamRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isStreamingRef = useRef(false);

  useEffect(() => {
    isStreamingRef.current = isStreaming;
  }, [isStreaming]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let active = true;
    dashboardApi
      .getInsights()
      .then((res) => {
        if (!active) return;
        setHasActiveData(res.hasData);
        setActiveDatasetName(res.datasetName);
        setSuggestedQuestions(res.suggestedPrompts ?? []);
      })
      .catch(() => {
        if (active) setSuggestedQuestions([]);
      });
    return () => {
      active = false;
    };
  }, [settings.dataMode]);

  const runQuestion = useCallback(
    async (
      questionText: string,
      existingHistory: AnalyticsQueryResponse[],
      forceReplace = false,
      overrideConversationId?: string
    ) => {
      const cleaned = questionText.trim();
      if (!cleaned) return;
      if (isStreamingRef.current && !forceReplace) return;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const targetConvId = overrideConversationId ?? conversationId;

      setError(null);
      isStreamingRef.current = true;
      setIsStreaming(true);
      setActiveQuestion(cleaned);
      setLiveSteps([]);

      const historyContext = existingHistory
        .filter((m) => m.executionStatus === 'succeeded')
        .slice(-4)
        .map((m) => ({
          question: m.question,
          generatedSql: m.generatedSql,
          summary: m.answer,
        }));

      try {
        await analyticsApi.queryStream(
          {
            question: cleaned,
            conversationId: targetConvId,
            conversationHistory: historyContext,
          },
          {
            onNodeEvent: (step) => {
              if (controller.signal.aborted) return;
              setLiveSteps((prev) => {
                const idx = prev.findIndex(
                  (s) => s.node === step.node && s.status === 'running'
                );
                if (idx >= 0) {
                  const next = [...prev];
                  next[idx] = step;
                  return next;
                }
                return [...prev, step];
              });
            },
            onResult: (result) => {
              if (controller.signal.aborted) return;
              isStreamingRef.current = false;
              setMessages((prev) => [...prev, result]);
              setActiveQuestion(null);
              setLiveSteps([]);
              setIsStreaming(false);
            },
            onError: (msg) => {
              if (controller.signal.aborted) return;
              isStreamingRef.current = false;
              setError(msg);
              setActiveQuestion(null);
              setIsStreaming(false);
            },
          },
          controller.signal
        );
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        isStreamingRef.current = false;
        setError(err instanceof Error ? err.message : 'Unexpected network error during analysis.');
        setActiveQuestion(null);
        setIsStreaming(false);
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          isStreamingRef.current = false;
        }
      }
    },
    [conversationId]
  );

  useEffect(() => {
    const qParam = searchParams.get('q');
    const historyIdParam = searchParams.get('historyId');
    const paramKey = `${qParam ?? ''}|${historyIdParam ?? ''}`;
    if (!qParam && !historyIdParam) {
      initializedParamRef.current = null;
      return;
    }
    if (initializedParamRef.current === paramKey) return;
    initializedParamRef.current = paramKey;

    if (historyIdParam) {
      const id = Number(historyIdParam);
      let active = true;
      if (Number.isInteger(id) && id > 0) {
        abortControllerRef.current?.abort();
        setError(null);
        setIsStreaming(false);
        setActiveQuestion(null);
        setLiveSteps([]);
        analyticsApi
          .getHistoryItem(id)
          .then((record) => {
            if (!active) return;
            setConversationId(record.conversationId || `conv-${Date.now()}`);
            setMessages([record]);
            setSavedReportIds({});
            setFeedbackMap(record.feedback ? { [record.queryId]: record.feedback } : {});
          })
          .catch(() => {
            if (active) setError('Could not reopen the selected historical query.');
          });
      }
      setSearchParams({}, { replace: true });
      return () => {
        active = false;
      };
    }

    if (qParam) {
      const nextConvId = `conv-${Date.now()}`;
      setSearchParams({}, { replace: true });
      setConversationId(nextConvId);
      setMessages([]);
      setSavedReportIds({});
      setFeedbackMap({});
      void runQuestion(qParam, [], true, nextConvId);
    }
  }, [searchParams, setSearchParams, runQuestion]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, liveSteps.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isStreaming) return;
    const nextQ = input.trim();
    setInput('');
    runQuestion(nextQ, messages);
  };

  const handleNewSession = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
    setConversationId(`conv-${Date.now()}`);
    setMessages([]);
    setSavedReportIds({});
    setFeedbackMap({});
    setInput('');
    setError(null);
    setLiveSteps([]);
    setActiveQuestion(null);
  };

  const handleCancelStream = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
    setActiveQuestion(null);
    setLiveSteps([]);
  };

  const handleSaveReport = async (item: AnalyticsQueryResponse) => {
    if (savingReportId === item.queryId || savedReportIds[item.queryId]) return;
    setSavingReportId(item.queryId);
    setError(null);
    try {
      await reportsApi.generate({
        title: item.visualization?.title || item.question.slice(0, 120),
        description: item.sqlExplanation || 'Generated from IntelliBI AI Analyst session.',
        queryHistoryId: item.queryId,
        question: item.question,
        generatedSql: item.generatedSql,
        summary: item.answer,
        insights: item.insights ?? [],
        visualization: item.visualization,
        columns: item.columns ?? [],
        rows: item.rows ?? [],
      });
      setSavedReportIds((prev) => ({ ...prev, [item.queryId]: true }));
    } catch (err: unknown) {
      const serverMsg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(serverMsg || 'Unable to save analytical report. Please try again.');
    } finally {
      setSavingReportId(null);
    }
  };

  const handleFeedback = async (queryId: number, value: 'helpful' | 'needs_improvement') => {
    setFeedbackMap((prev) => ({ ...prev, [queryId]: value }));
    try {
      await analyticsApi.submitFeedback(queryId, value);
    } catch {
      // Ignore silent feedback failure
    }
  };

  return (
    <div className="flex flex-col min-h-[calc(100vh-8rem)] space-y-6 animate-enter">
      {/* Page Title & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08]">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-medium text-[#0f172a] dark:text-[#eef2f8]">
              AI Business Analyst
            </h1>
            <Badge variant={settings.dataMode === 'real' ? 'blue' : 'amber'} dot>
              {settings.dataMode === 'real' ? 'Real Data' : 'Demo Data'}
            </Badge>
          </div>
          <p className="text-sm text-[#64748b] dark:text-[#6e7b91] mt-1">
            {activeDatasetName
              ? `Natural-language insights grounded in ${activeDatasetName}`
              : 'Natural-language insights and interactive charts powered by Gemini'}
          </p>
        </div>

        {messages.length > 0 && (
          <Button variant="secondary" size="sm" onClick={handleNewSession}>
            <Plus className="w-4 h-4" strokeWidth={1.5} />
            <span>New analysis</span>
          </Button>
        )}
      </div>

      {/* Empty State Welcome & Dynamic Gemini Prompt Deck */}
      {messages.length === 0 && !isStreaming && (
        <Surface variant="elevated" className="p-6 sm:p-7 space-y-6 stagger-1">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
              {settings.dataMode === 'real' && !hasActiveData
                ? 'Load real data or switch on Demo Data to start querying'
                : `Ask anything about ${activeDatasetName || 'your active dataset'} in plain English`}
            </h2>
            <p className="text-sm text-[#475569] dark:text-[#9aa5b8] leading-relaxed">
              {settings.dataMode === 'real'
                ? 'Gemini plans structured aggregations over your uploaded CSV or live market dataset, computes verified statistics, chooses the right visualization, and summarizes exact figures.'
                : 'Each inquiry runs through a 9-node verification graph that inspects schema relationships, generates read-only SQL, checks AST constraints, executes in a bounded transaction, and summarizes exact results.'}
            </p>
          </div>

          {settings.dataMode === 'real' && !hasActiveData ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="primary" size="sm" onClick={() => navigate('/data-sources')}>
                <Sparkles className="w-4 h-4" strokeWidth={1.5} />
                <span>Fetch live data or upload CSV</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => switchDataMode('demo')}>
                <Database className="w-4 h-4" strokeWidth={1.5} />
                <span>Use Demo Data</span>
              </Button>
            </div>
          ) : (
            suggestedQuestions.length > 0 && (
              <div className="space-y-3">
                <span className="text-xs text-[#64748b] dark:text-[#6e7b91] block">
                  Gemini suggested inquiries
                </span>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {suggestedQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => runQuestion(q, messages)}
                      className="p-4 text-left rounded-lg border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] bg-[#f4f6f9] dark:bg-[#0b0e16] hover:border-[#0f172a]/[0.18] dark:hover:border-[#eef2f8]/[0.18] transition-colors duration-150 cursor-pointer group"
                    >
                      <span className="text-xs text-[#0f172a] dark:text-[#eef2f8] leading-snug block">
                        {q}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )
          )}
        </Surface>
      )}

      {/* Analysis Thread */}
      <div className="flex-1 space-y-6 stagger-2">
        {messages.map((item, idx) => (
          <div key={`${item.queryId}-${idx}`} className="space-y-3">
            <div className="flex items-center justify-between gap-4 px-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#2563eb] dark:bg-[#3b82f6] shrink-0" />
                <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8] truncate">
                  {item.question}
                </h2>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#64748b] dark:text-[#6e7b91] whitespace-nowrap shrink-0">
                Query #{item.queryId}
              </span>
            </div>

            <Surface variant="elevated" className="p-6 space-y-5">
              {/* Security Blocked Banner */}
              {item.executionStatus === 'blocked' && (
                <div className="p-4 rounded-lg bg-[#fffbeb] dark:bg-[#d97706]/10 border border-[#d97706]/25 flex items-start gap-3">
                  <ShieldAlert
                    className="w-4 h-4 text-[#b45309] dark:text-[#fbbf24] shrink-0 mt-0.5"
                    strokeWidth={1.5}
                  />
                  <div className="space-y-1 text-xs">
                    <p className="font-medium text-[#0f172a] dark:text-[#eef2f8]">
                      Blocked by read-only AST guard
                    </p>
                    <p className="text-[#475569] dark:text-[#9aa5b8] leading-relaxed">
                      {item.answer}
                    </p>
                  </div>
                </div>
              )}

              {/* Failure Banner */}
              {item.executionStatus === 'failed' && (
                <div className="space-y-3">
                  <div className="p-4 rounded-lg bg-[#fef2f2] dark:bg-[#f87171]/10 border border-[#dc2626]/20 dark:border-[#f87171]/25 flex items-start gap-3">
                    <AlertTriangle
                      className="w-4 h-4 text-[#dc2626] dark:text-[#f87171] shrink-0 mt-0.5"
                      strokeWidth={1.5}
                    />
                    <div className="space-y-1 text-xs">
                      <p className="font-medium text-[#0f172a] dark:text-[#eef2f8]">
                        Execution unsuccessful
                      </p>
                      <p className="text-[#475569] dark:text-[#9aa5b8] leading-relaxed">
                        {item.answer}
                      </p>
                    </div>
                  </div>
                  {item.recommendations && item.recommendations.length > 0 && (
                    <div className="p-4 rounded-lg bg-[#f4f6f9] dark:bg-[#0b0e16] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] space-y-2">
                      <div className="flex items-center gap-2 text-xs font-medium text-[#0f172a] dark:text-[#eef2f8]">
                        <Target className="w-4 h-4 text-[#64748b] dark:text-[#6e7b91]" strokeWidth={1.5} />
                        <span>Suggested next steps</span>
                      </div>
                      <ul className="space-y-1 text-xs text-[#475569] dark:text-[#9aa5b8] list-disc pl-4">
                        {item.recommendations.map((rec, i) => (
                          <li key={i} className="leading-relaxed">
                            {rec}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Standard Executive Answer */}
              {(item.executionStatus === 'succeeded' || item.executionStatus === 'clarification') && (
                <div className="space-y-4">
                  <p className="text-sm text-[#0f172a] dark:text-[#eef2f8] leading-relaxed">
                    {item.answer}
                  </p>

                  {((item.insights && item.insights.length > 0) ||
                    (item.recommendations && item.recommendations.length > 0)) && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {item.insights && item.insights.length > 0 && (
                        <div className="p-4 rounded-lg bg-[#f4f6f9] dark:bg-[#0b0e16] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] space-y-2">
                          <div className="flex items-center gap-2 text-xs font-medium text-[#0f172a] dark:text-[#eef2f8]">
                            <Lightbulb className="w-4 h-4 text-[#2563eb] dark:text-[#3b82f6]" strokeWidth={1.5} />
                            <span>Key findings</span>
                          </div>
                          <ul className="space-y-1.5 text-xs text-[#475569] dark:text-[#9aa5b8] list-disc pl-4">
                            {item.insights.map((ins, i) => (
                              <li key={i} className="leading-relaxed">
                                {ins}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {item.recommendations && item.recommendations.length > 0 && (
                        <div className="p-4 rounded-lg bg-[#f4f6f9] dark:bg-[#0b0e16] border border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] space-y-2">
                          <div className="flex items-center gap-2 text-xs font-medium text-[#0f172a] dark:text-[#eef2f8]">
                            <Target className="w-4 h-4 text-[#047857] dark:text-[#34d399]" strokeWidth={1.5} />
                            <span>Recommendations</span>
                          </div>
                          <ul className="space-y-1.5 text-xs text-[#475569] dark:text-[#9aa5b8] list-disc pl-4">
                            {item.recommendations.map((rec, i) => (
                              <li key={i} className="leading-relaxed">
                                {rec}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Interactive Visualization */}
              {item.executionStatus === 'succeeded' && item.visualization && item.rows && item.rows.length > 0 && (
                <div className="pt-2">
                  <DynamicChart
                    config={item.visualization}
                    columns={item.columns ?? []}
                    rows={item.rows ?? []}
                  />
                </div>
              )}

              {/* Multi-Agent Pipeline Trace */}
              {item.pipelineTrace && item.pipelineTrace.length > 0 && (
                <AgentPipelineTrace steps={item.pipelineTrace} />
              )}

              {/* Actions Footer */}
              <div className="pt-3 border-t border-[#0f172a]/[0.08] dark:border-[#eef2f8]/[0.08] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {item.executionStatus === 'succeeded' && (
                    <>
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => handleSaveReport(item)}
                        disabled={savingReportId === item.queryId || savedReportIds[item.queryId]}
                      >
                        {savedReportIds[item.queryId] ? (
                          <>
                            <Check className="w-4 h-4 text-[#047857] dark:text-[#34d399]" strokeWidth={1.5} />
                            <span>Saved</span>
                          </>
                        ) : (
                          <>
                            <BookmarkPlus className="w-4 h-4" strokeWidth={1.5} />
                            <span>{savingReportId === item.queryId ? 'Saving...' : 'Save report'}</span>
                          </>
                        )}
                      </Button>

                      {item.rows && item.rows.length > 0 && (
                        <Button
                          size="xs"
                          variant="secondary"
                          onClick={() =>
                            downloadCsvFile(
                              `intellibi-query-${item.queryId}.csv`,
                              item.columns ?? [],
                              item.rows ?? []
                            )
                          }
                        >
                          <Download className="w-4 h-4" strokeWidth={1.5} />
                          <span>CSV</span>
                        </Button>
                      )}

                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() =>
                          exportReportToPdf({
                            title: item.visualization?.title || item.question,
                            question: item.question,
                            summary: item.answer,
                            insights: item.insights ?? [],
                            generatedSql: null,
                            columns: item.columns ?? [],
                            rows: item.rows ?? [],
                            createdAt: item.createdAt,
                          })
                        }
                      >
                        <FileDown className="w-4 h-4" strokeWidth={1.5} />
                        <span>PDF</span>
                      </Button>
                    </>
                  )}

                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => runQuestion(item.question, messages.slice(0, idx))}
                    disabled={isStreaming}
                  >
                    <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
                    <span>Regenerate</span>
                  </Button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleFeedback(item.queryId, 'helpful')}
                    aria-label={`Mark query ${item.queryId} helpful`}
                    className={`p-1.5 rounded-md transition-colors duration-150 cursor-pointer ${
                      feedbackMap[item.queryId] === 'helpful'
                        ? 'text-[#047857] bg-[#f0fdf4] dark:bg-[#34d399]/12 dark:text-[#34d399]'
                        : 'text-[#64748b] hover:text-[#0f172a] dark:text-[#6e7b91] dark:hover:text-[#eef2f8] hover:bg-[#ebeef4] dark:hover:bg-[#19202e]'
                    }`}
                  >
                    <ThumbsUp className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFeedback(item.queryId, 'needs_improvement')}
                    aria-label={`Mark query ${item.queryId} needs improvement`}
                    className={`p-1.5 rounded-md transition-colors duration-150 cursor-pointer ${
                      feedbackMap[item.queryId] === 'needs_improvement'
                        ? 'text-[#dc2626] bg-[#fef2f2] dark:bg-[#f87171]/12 dark:text-[#f87171]'
                        : 'text-[#64748b] hover:text-[#0f172a] dark:text-[#6e7b91] dark:hover:text-[#eef2f8] hover:bg-[#ebeef4] dark:hover:bg-[#19202e]'
                    }`}
                  >
                    <ThumbsDown className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>
              </div>
            </Surface>
          </div>
        ))}

        {/* Live Streaming State */}
        {isStreaming && activeQuestion && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Loader2 className="w-4 h-4 text-[#2563eb] dark:text-[#3b82f6] animate-spin shrink-0" strokeWidth={1.5} />
              <h2 className="text-base font-medium text-[#0f172a] dark:text-[#eef2f8]">
                {activeQuestion}
              </h2>
            </div>
            <Surface className="p-6 space-y-4">
              <div className="flex items-center gap-2 text-xs text-[#475569] dark:text-[#9aa5b8]">
                <span>
                  {settings.dataMode === 'real'
                    ? 'Executing Gemini analytics pipeline over active dataset...'
                    : 'Executing verification pipeline against PostgreSQL...'}
                </span>
              </div>
              <AgentPipelineTrace steps={liveSteps} isRunning defaultExpanded />
            </Surface>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-4 rounded-lg bg-[#fef2f2] dark:bg-[#f87171]/10 border border-[#dc2626]/20 dark:border-[#f87171]/25 text-xs text-[#dc2626] dark:text-[#f87171] flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
            <span>{error}</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Sticky Query Input Console */}
      <div className="sticky bottom-4 z-20">
        <Surface className="p-2 shadow-[0_8px_24px_rgba(0,0,0,0.06)] dark:shadow-none border border-[#0f172a]/[0.12] dark:border-[#eef2f8]/[0.12]">
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <label htmlFor="analyst-question-input" className="sr-only">
              Ask a natural language question about your PostgreSQL data
            </label>
            <input
              id="analyst-question-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={isStreaming}
              placeholder={messages.length > 0 ? 'Ask a follow-up question' : 'Ask a question'}
              className="flex-1 h-9 px-3 text-sm bg-transparent text-[#0f172a] dark:text-[#eef2f8] placeholder:text-[#64748b] dark:placeholder:text-[#6e7b91] focus:outline-none"
            />
            <div className="hidden sm:flex items-center px-1">
              <Keycap>Enter</Keycap>
            </div>
            {isStreaming ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleCancelStream}
              >
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                <span>Stop</span>
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!input.trim()}
              >
                <Send className="w-4 h-4" strokeWidth={1.5} />
                <span>Run query</span>
              </Button>
            )}
          </form>
        </Surface>
      </div>
    </div>
  );
}
