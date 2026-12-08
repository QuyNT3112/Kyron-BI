import React, { useEffect, useRef, useState } from 'react';
import {
  UploadCloud,
  Sparkles,
  CheckCircle2,
  Loader2,
  AlertCircle,
  LayoutDashboard,
  Landmark,
  Users,
  ArrowRight,
  Clock,
} from 'lucide-react';
import {
  getJobStatus,
  listAutoDashboards,
  PipelineJobState,
  triggerSampleAutoDashboard,
  uploadAutoDashboardFile,
} from '../lib/api';
import { useAppStore } from '../store/appStore';

const PIPELINE_STEPS = [
  { key: 'INGESTING', label: 'Bronze', desc: 'Raw Ingestion' },
  { key: 'CLEANING_SILVER', label: 'Silver', desc: 'Cleaning & Quality' },
  { key: 'BUILDING_GOLD', label: 'Gold', desc: 'Parquet & Pre-Aggs' },
  { key: 'GENERATING_DASHBOARD', label: 'AI Dashboard', desc: 'Pydantic Blueprint + DuckDB' },
];

export const HomeView: React.FC = () => {
  const { navigateToDashboard } = useAppStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [dragActive, setDragActive] = useState(false);
  const [jobState, setJobState] = useState<PipelineJobState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dashboards, setDashboards] = useState<any[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  useEffect(() => {
    listAutoDashboards()
      .then((list) => setDashboards(list))
      .catch(() => setDashboards([]))
      .finally(() => setLoadingList(false));
  }, []);

  // Poll job status until COMPLETED or FAILED
  useEffect(() => {
    if (!jobState || jobState.status === 'COMPLETED' || jobState.status === 'FAILED') return;
    const timer = setInterval(async () => {
      try {
        const latest = await getJobStatus(jobState.job_id);
        setJobState(latest);
        if (latest.status === 'COMPLETED' && latest.dashboard_id) {
          clearInterval(timer);
          setTimeout(() => navigateToDashboard(latest.dashboard_id!), 450);
        } else if (latest.status === 'FAILED') {
          clearInterval(timer);
          setError(latest.error || 'Pipeline execution failed');
        }
      } catch (err: any) {
        clearInterval(timer);
        setError(err?.response?.data?.detail || err?.message || 'Failed to poll job status');
      }
    }, 350);
    return () => clearInterval(timer);
  }, [jobState, navigateToDashboard]);

  const handleFile = async (file: File) => {
    setError(null);
    try {
      const res = await uploadAutoDashboardFile(file);
      setJobState({
        job_id: res.job_id,
        dataset_id: res.dataset_id,
        status: 'QUEUED',
        current_step: `Uploading ${res.filename}...`,
        progress_pct: 5,
        step_timings_ms: {},
        total_duration_ms: 0,
      });
    } catch (err: any) {
      setError(err?.response?.data?.detail || err?.message || 'Upload failed');
    }
  };

  const handleSample = async (sampleKey: 'credit_risk' | 'bank_churn') => {
    setError(null);
    try {
      const res = await triggerSampleAutoDashboard(sampleKey, 5000);
      setJobState({
        job_id: res.job_id,
        dataset_id: res.dataset_id,
        status: 'QUEUED',
        current_step: 'Starting 1-Click Banking Pipeline...',
        progress_pct: 5,
        step_timings_ms: {},
        total_duration_ms: 0,
      });
    } catch (err: any) {
      setError(err?.response?.data?.detail || err?.message || 'Could not start sample pipeline');
    }
  };

  const isRunning = jobState !== null && jobState.status !== 'COMPLETED' && jobState.status !== 'FAILED';

  const getStepStatus = (stepKey: string, idx: number) => {
    if (!jobState) return 'pending';
    if (jobState.step_timings_ms[stepKey] !== undefined || jobState.status === 'COMPLETED') return 'done';
    const order = ['QUEUED', 'INGESTING', 'CLEANING_SILVER', 'BUILDING_GOLD', 'GENERATING_DASHBOARD', 'COMPLETED'];
    const curIdx = order.indexOf(jobState.status);
    if (curIdx === idx + 1) return 'active';
    if (curIdx > idx + 1) return 'done';
    return 'pending';
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6 md:p-10">
      {/* Header */}
      <div className="text-center">
        <div className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
          <Sparkles className="h-3.5 w-3.5" />
          Zero-Config Auto-Dashboard • Medallion + DuckDB + Celery
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Upload Data. Get an Executive Dashboard in Seconds.
        </h1>
        <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
          Drop any CSV, Excel, JSON, or Parquet file — or launch a 1-Click Banking dataset. KYRON automatically runs
          Bronze → Silver → Gold Medallion ETL, Data Quality checks, and AI Chart Blueprinting.
        </p>
      </div>

      {/* Unified Upload & 1-Click Sample Hub */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const f = e.dataTransfer.files?.[0];
            if (f && !isRunning) handleFile(f);
          }}
          onClick={() => !isRunning && fileInputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 text-center transition ${
            dragActive
              ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
              : 'border-slate-300 hover:border-blue-400 hover:bg-slate-50/70 dark:border-slate-700 dark:hover:bg-slate-800/40'
          } ${isRunning ? 'pointer-events-none opacity-60' : ''}`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.xlsx,.xlsm,.xls,.parquet,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
            <UploadCloud className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            Kéo & thả file dữ liệu vào đây hoặc bấm để chọn file
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Hỗ trợ CSV, Excel (.xlsx/.xls), Parquet, JSON (tối đa 200MB)
          </p>
        </div>

        {/* 1-Click Banking Samples */}
        <div className="mt-5 flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-5 sm:flex-row dark:border-slate-800">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Hoặc trải nghiệm ngay không cần chuẩn bị file:
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              disabled={isRunning}
              onClick={() => handleSample('credit_risk')}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
            >
              <Landmark className="h-4 w-4" />
              Chạy thử dữ liệu mẫu Ngân hàng (1-Click)
            </button>
            <button
              disabled={isRunning}
              onClick={() => handleSample('bank_churn')}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Users className="h-4 w-4 text-emerald-500" />
              Bank Churn Sample (5,000 rows)
            </button>
          </div>
        </div>

        {/* Realtime Celery Pipeline Progress */}
        {jobState && (
          <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900/50 dark:bg-blue-950/20">
            <div className="mb-3 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                {jobState.status === 'COMPLETED' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : jobState.status === 'FAILED' ? (
                  <AlertCircle className="h-4 w-4 text-rose-500" />
                ) : (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                )}
                <span>{jobState.current_step}</span>
              </div>
              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                {jobState.progress_pct}%
              </span>
            </div>

            <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-600 transition-all duration-300"
                style={{ width: `${jobState.progress_pct}%` }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {PIPELINE_STEPS.map((st, idx) => {
                const status = getStepStatus(st.key, idx);
                const timing = jobState.step_timings_ms[st.key];
                return (
                  <div
                    key={st.key}
                    className={`rounded-lg border px-3 py-2 text-xs ${
                      status === 'done'
                        ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/30'
                        : status === 'active'
                        ? 'border-blue-300 bg-white dark:border-blue-700 dark:bg-slate-900'
                        : 'border-slate-200 bg-white/60 opacity-60 dark:border-slate-800 dark:bg-slate-900/40'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-100">
                      <span>{st.label}</span>
                      {timing !== undefined && (
                        <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                          {timing}ms
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{st.desc}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Generated Dashboards List */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Generated Auto-Dashboards
          </h2>
          <span className="text-xs text-slate-400">{dashboards.length} dashboard(s)</span>
        </div>

        {loadingList ? (
          <div className="flex items-center gap-2 py-8 text-xs text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading dashboards...
          </div>
        ) : dashboards.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            Chưa có dashboard nào. Hãy tải file lên hoặc bấm <strong>Chạy thử dữ liệu mẫu Ngân hàng (1-Click)</strong> ở trên.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {dashboards.map((d) => (
              <button
                key={d.dataset_id}
                onClick={() => navigateToDashboard(d.dataset_id)}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-blue-400 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                      {d.domain || 'Analytics'}
                    </span>
                    <LayoutDashboard className="h-4 w-4 text-slate-400 group-hover:text-blue-600" />
                  </div>
                  <div className="line-clamp-1 text-sm font-bold text-slate-900 dark:text-white">{d.title}</div>
                  <div className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{d.subtitle}</div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" /> {d.kpi_count} KPIs • {d.chart_count} Charts
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-blue-600 group-hover:translate-x-0.5 transition">
                    Open <ArrowRight className="h-3 w-3" />
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
