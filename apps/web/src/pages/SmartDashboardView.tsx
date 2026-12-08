import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Database,
  Loader2,
  Send,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { EChartRenderer } from '../components/charts/EChartRenderer';
import { copilotModifyDashboard, getAutoDashboard } from '../lib/api';
import { useAppStore } from '../store/appStore';

interface SmartDashboardViewProps {
  datasetId: string;
}

const COPILOT_SUGGESTIONS = [
  'Đổi biểu đồ 1 sang biểu đồ cột',
  'Đổi biểu đồ 2 sang donut',
  'Giới hạn top 5 cho biểu đồ 2',
  'Đổi biểu đồ 3 sang đường',
];

export const SmartDashboardView: React.FC<SmartDashboardViewProps> = ({ datasetId }) => {
  const { navigateHome } = useAppStore();

  const [payload, setPayload] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotLog, setCopilotLog] = useState<string[]>([]);

  const [metricsModalOpen, setMetricsModalOpen] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError(null);
    getAutoDashboard(datasetId)
      .then((data) => setPayload(data))
      .catch((err) => setError(err?.response?.data?.detail || err?.message || 'Failed to load dashboard'))
      .finally(() => setLoading(false));
  }, [datasetId]);

  const handleCopilotSubmit = async (promptText?: string) => {
    const text = (promptText ?? copilotPrompt).trim();
    if (!text) return;
    setCopilotLoading(true);
    try {
      const res = await copilotModifyDashboard(datasetId, text);
      setPayload((prev: any) => ({ ...prev, dashboard: res.dashboard }));
      setCopilotLog((prev) => [
        `You: ${text}`,
        ...(res.changes_applied || []).map((c: string) => `AI: ${c}`),
        ...prev,
      ]);
      if (!promptText) setCopilotPrompt('');
    } catch (err: any) {
      setCopilotLog((prev) => [`Error: ${err?.response?.data?.detail || err?.message}`, ...prev]);
    } finally {
      setCopilotLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" /> Loading Smart Dashboard & DuckDB metrics...
      </div>
    );
  }

  if (error || !payload?.dashboard) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-rose-600">{error || 'Dashboard not found'}</p>
        <button
          onClick={navigateHome}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Home
        </button>
      </div>
    );
  }

  const { dashboard, quality_report, gold_schema, pipeline_metrics } = payload;
  const charts = dashboard.charts || [];
  const kpis = dashboard.kpis || [];

  return (
    <div className="relative flex h-full overflow-hidden">
      {/* Main Clean View Mode */}
      <div className="flex-1 overflow-y-auto p-6">
        {/* Top Bar */}
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <button
                onClick={navigateHome}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Home
              </button>
              <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                {dashboard.domain}
              </span>
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                Quality {quality_report?.quality_score ?? 100}%
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{dashboard.title}</h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{dashboard.subtitle}</p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setMetricsModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Activity className="h-4 w-4 text-emerald-500" />
              Pipeline & Query Metrics
            </button>
            <button
              onClick={() => setCopilotOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold shadow-sm transition ${
                copilotOpen
                  ? 'bg-blue-700 text-white'
                  : 'bg-blue-600 text-white hover:bg-blue-700'
              }`}
            >
              <Sparkles className="h-4 w-4" />
              AI Copilot
            </button>
          </div>
        </div>

        {/* AI Summary Insight */}
        {dashboard.summary_insight && (
          <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs text-slate-700 dark:border-blue-900/50 dark:bg-blue-950/20 dark:text-slate-300">
            <Sparkles className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-600" />
            <span>{dashboard.summary_insight}</span>
          </div>
        )}

        {/* KPI Cards Row */}
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kpis.map((kpi: any) => (
            <div
              key={kpi.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{kpi.title}</div>
              <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                {kpi.formatted_value ?? kpi.value ?? '0'}
              </div>
              <div className="mt-1 text-[10px] font-mono text-slate-400">
                {kpi.aggregation}({kpi.column})
              </div>
            </div>
          ))}
        </div>

        {/* ECharts Grid */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {charts.map((chart: any, idx: number) => (
            <div
              key={chart.id}
              className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="mb-2 flex items-center justify-between">
                <div>
                  <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 dark:bg-slate-800">
                    #{idx + 1}
                  </span>
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{chart.title}</span>
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-400">
                  <Zap className="h-3 w-3 text-amber-500" />
                  {chart.query_time_ms ?? 0}ms {chart.cache_hit ? '• cached' : ''}
                </span>
              </div>
              <div className="h-72 w-full">
                <EChartRenderer visual={chart} rows={chart.rows || []} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right-Side AI Copilot Drawer */}
      {copilotOpen && (
        <aside className="flex h-full w-80 flex-shrink-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
              <Sparkles className="h-4 w-4 text-blue-600" />
              AI Dashboard Copilot
            </div>
            <button onClick={() => setCopilotOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nhập yêu cầu để chỉnh sửa trực tiếp loại biểu đồ, top N hoặc phép tổng hợp:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {COPILOT_SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  disabled={copilotLoading}
                  onClick={() => handleCopilotSubmit(s)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:border-blue-400 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  {s}
                </button>
              ))}
            </div>

            <div className="space-y-2 pt-2">
              {copilotLog.map((line, i) => (
                <div
                  key={i}
                  className={`rounded-lg px-3 py-2 text-xs ${
                    line.startsWith('You:')
                      ? 'bg-blue-50 text-blue-900 dark:bg-blue-950/40 dark:text-blue-200'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {line}
                </div>
              ))}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCopilotSubmit();
            }}
            className="border-t border-slate-200 p-3 dark:border-slate-800"
          >
            <div className="flex gap-2">
              <input
                value={copilotPrompt}
                onChange={(e) => setCopilotPrompt(e.target.value)}
                placeholder="VD: Đổi biểu đồ 1 sang biểu đồ cột"
                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="submit"
                disabled={copilotLoading || !copilotPrompt.trim()}
                className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-3 text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {copilotLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </div>
          </form>
        </aside>
      )}

      {/* Pipeline & Query Metrics Modal */}
      {metricsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Cpu className="h-5 w-5 text-blue-600" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Pipeline & Query Metrics (Medallion + DuckDB)
                </h3>
              </div>
              <button
                onClick={() => setMetricsModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* ETL Timings */}
            <div className="mb-5">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                Celery Medallion ETL Execution
              </h4>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                {Object.entries(pipeline_metrics?.step_timings_ms || {}).map(([k, v]: any) => (
                  <div key={k} className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                    <div className="text-[10px] font-semibold text-slate-400">{k}</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-800 dark:text-white">{v} ms</div>
                  </div>
                ))}
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                  <div className="text-[10px] font-semibold text-emerald-600">TOTAL PIPELINE</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300">
                    {pipeline_metrics?.total_duration_ms ?? 0} ms
                  </div>
                </div>
              </div>
            </div>

            {/* Data Quality Summary */}
            {quality_report && (
              <div className="mb-5">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Silver Data Quality Report
                </h4>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                    <div className="text-[10px] text-slate-400">Quality Score</div>
                    <div className="font-mono text-sm font-bold text-emerald-600">{quality_report.quality_score}%</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                    <div className="text-[10px] text-slate-400">Completeness</div>
                    <div className="font-mono text-sm font-bold">{quality_report.overall_completeness_pct}%</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                    <div className="text-[10px] text-slate-400">Duplicates Removed</div>
                    <div className="font-mono text-sm font-bold">{quality_report.duplicate_rows_removed}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                    <div className="text-[10px] text-slate-400">Outliers Capped</div>
                    <div className="font-mono text-sm font-bold">{quality_report.outliers_capped}</div>
                  </div>
                </div>
              </div>
            )}

            {/* Gold Schema & Pre-Aggregations */}
            {gold_schema?.columns && (
              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Database className="h-3.5 w-3.5" />
                  Gold Parquet Schema ({gold_schema.row_count?.toLocaleString()} rows •{' '}
                  {Math.round((gold_schema.parquet_size_bytes || 0) / 1024)} KB)
                </h4>
                <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] text-slate-500 dark:bg-slate-800">
                      <tr>
                        <th className="px-3 py-2">Column</th>
                        <th className="px-3 py-2">Parquet Type</th>
                        <th className="px-3 py-2">Semantic Role</th>
                        <th className="px-3 py-2">Null %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {gold_schema.columns.map((c: any) => {
                        const qCol = quality_report?.columns?.find((qc: any) => qc.name === c.name);
                        return (
                          <tr key={c.name}>
                            <td className="px-3 py-1.5 font-mono font-semibold">{c.name}</td>
                            <td className="px-3 py-1.5 text-slate-500">{c.dtype}</td>
                            <td className="px-3 py-1.5">
                              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                                {c.semantic_role}
                              </span>
                            </td>
                            <td className="px-3 py-1.5 font-mono">{qCol?.null_pct ?? 0}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
