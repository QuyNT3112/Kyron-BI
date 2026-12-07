import React, { useEffect, useState } from 'react';
import { Sparkles, Send, LayoutDashboard, TrendingUp, AlertTriangle, Sliders } from 'lucide-react';
import { api } from '../lib/api';
import { useAppStore } from '../store/appStore';
import { EChartRenderer } from '../components/charts/EChartRenderer';

export const AiAnalyticsView: React.FC = () => {
  const { datasets, activeProjectId, setActiveDashboardId, setActiveNav } = useAppStore();
  const [selectedDsId, setSelectedDsId] = useState(datasets[0]?.id || '');
  const [question, setQuestion] = useState('');
  const [nlResult, setNlResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  // AI Dashboard Generator
  const [dashPrompt, setDashPrompt] = useState('Create an executive banking performance dashboard');
  const [generatedDash, setGeneratedDash] = useState<any>(null);
  const [refineText, setRefineText] = useState('');

  // Analytics
  const [anomalies, setAnomalies] = useState<any>(null);
  const [forecast, setForecast] = useState<any>(null);
  const [whatIfPct, setWhatIfPct] = useState(10);
  const [whatIfResult, setWhatIfResult] = useState<any>(null);

  useEffect(() => {
    if (!selectedDsId && datasets[0]) setSelectedDsId(datasets[0].id);
  }, [datasets]);

  const activeDs = datasets.find((d) => d.id === selectedDsId);
  const cols = activeDs?.schemaJson?.columns || [];
  const numCols = cols.filter((c: any) => c.role === 'measure' || /int|float/i.test(c.dtype)).map((c: any) => c.name);
  const dateCols = cols.filter((c: any) => /date|month|year/i.test(c.name)).map((c: any) => c.name);

  const askAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || !selectedDsId) return;
    setLoading(true);
    try {
      const { data } = await api.post('/bi/ai/nl-query', {
        question,
        datasetId: selectedDsId,
        projectId: activeProjectId,
      });
      setNlResult(data);
    } finally {
      setLoading(false);
    }
  };

  const generateDashboard = async () => {
    if (!selectedDsId) return;
    setLoading(true);
    try {
      const { data } = await api.post('/bi/ai/generate-dashboard', { prompt: dashPrompt, datasetId: selectedDsId });
      setGeneratedDash(data);
    } finally {
      setLoading(false);
    }
  };

  const refineDashboard = async () => {
    if (!generatedDash || !refineText.trim()) return;
    const { data } = await api.post('/bi/ai/refine-dashboard', { dashboard: generatedDash, instruction: refineText });
    setGeneratedDash(data.dashboard);
    setRefineText('');
  };

  const saveGeneratedDashboard = async () => {
    if (!generatedDash || !activeProjectId) return;
    const { data } = await api.post('/dashboards', {
      title: generatedDash.title,
      description: generatedDash.description,
      projectId: activeProjectId,
      specJson: { pages: generatedDash.pages },
    });
    setActiveDashboardId(data.id);
    setActiveNav('studio');
  };

  const runAnomalies = async () => {
    if (!selectedDsId || !numCols[0]) return;
    const { data } = await api.post('/bi/analytics/anomalies', {
      dataset_id: selectedDsId,
      value_column: numCols[0],
      z_threshold: 2.5,
    });
    setAnomalies(data);
  };

  const runForecast = async () => {
    if (!selectedDsId || !dateCols[0] || !numCols[0]) return;
    const { data } = await api.post('/bi/analytics/forecast', {
      dataset_id: selectedDsId,
      date_column: dateCols[0],
      value_column: numCols[0],
      periods: 6,
    });
    setForecast(data);
  };

  const runWhatIf = async () => {
    const { data } = await api.post('/bi/analytics/what-if', {
      base_metrics: { Projected_Revenue: 1250000, Operating_Cost: 480000 },
      adjustments: { Projected_Revenue: whatIfPct, Operating_Cost: 0 },
    });
    setWhatIfResult(data);
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">AI BI Assistant & Predictive Analytics</h1>
          <p className="text-xs text-slate-500">Ask business questions in natural language, generate dashboards, detect anomalies, and forecast trends.</p>
        </div>
        <select
          value={selectedDsId}
          onChange={(e) => setSelectedDsId(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
        >
          {datasets.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </div>

      {/* NL to SQL */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-blue-600" /> Natural Language to SQL & Visualization
        </h2>
        <form onSubmit={askAi} className="flex gap-2">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Compare loan_balance by branch_name, or Show monthly revenue..."
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <button type="submit" disabled={loading} className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
            <Send className="h-3.5 w-3.5" /> {loading ? 'Analyzing...' : 'Ask AI'}
          </button>
        </form>

        {nlResult && (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-2 text-xs">
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
                <div className="font-semibold text-slate-700 dark:text-slate-200">Explanation ({nlResult.mode})</div>
                <div className="mt-1 text-slate-600 dark:text-slate-300">{nlResult.reasoning}</div>
                <div className="mt-1 text-[10px] font-semibold uppercase text-emerald-600">
                  Classification: {nlResult.data_classification}
                </div>
              </div>
              <div className="rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-emerald-400">
                {nlResult.sql}
              </div>
            </div>
            <div className="h-64 rounded-lg border border-slate-200 p-2 dark:border-slate-800">
              <EChartRenderer
                visual={{ type: nlResult.recommended_chart || 'bar', title: nlResult.question }}
                rows={nlResult.result?.rows || []}
              />
            </div>
          </div>
        )}
      </div>

      {/* AI Dashboard Generator */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <LayoutDashboard className="h-4 w-4 text-purple-600" /> AI Dashboard Generator & Refinement
        </h2>
        <div className="flex gap-2">
          <input
            value={dashPrompt}
            onChange={(e) => setDashPrompt(e.target.value)}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <button onClick={generateDashboard} className="rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white">
            Generate Spec
          </button>
        </div>

        {generatedDash && (
          <div className="mt-4 space-y-3 rounded-lg border border-purple-200 bg-purple-50/40 p-4 text-xs dark:border-purple-900 dark:bg-purple-950/30">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-bold text-slate-900 dark:text-white">{generatedDash.title}</div>
                <div className="text-slate-500">{generatedDash.explanation}</div>
              </div>
              <button onClick={saveGeneratedDashboard} className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white">
                Open in Studio
              </button>
            </div>
            <div className="flex gap-2">
              <input
                value={refineText}
                onChange={(e) => setRefineText(e.target.value)}
                placeholder="Refine: e.g. Replace the pie chart with a horizontal bar chart"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-800"
              />
              <button onClick={refineDashboard} className="rounded-lg border border-purple-400 px-3 py-1.5 font-semibold text-purple-700 dark:text-purple-300">
                Refine
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Diagnostic, Predictive & Prescriptive Analytics */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <AlertTriangle className="h-4 w-4 text-amber-500" /> Anomaly Detection
            </h3>
            <button onClick={runAnomalies} className="rounded bg-amber-500 px-2.5 py-1 text-xs font-semibold text-white">
              Scan
            </button>
          </div>
          {anomalies && (
            <div className="text-xs">
              <div className="mb-1 text-slate-500">Found {anomalies.anomaly_count} outliers (Z ≥ {anomalies.threshold})</div>
              <pre className="max-h-40 overflow-auto rounded bg-slate-50 p-2 text-[10px] dark:bg-slate-800">
                {JSON.stringify(anomalies.anomalies.slice(0, 5), null, 2)}
              </pre>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <TrendingUp className="h-4 w-4 text-emerald-600" /> Time-Series Forecast
            </h3>
            <button onClick={runForecast} className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white">
              Forecast 6M
            </button>
          </div>
          {forecast && (
            <div className="text-xs">
              <div className="mb-1 text-slate-500">Model: {forecast.model} (Slope: {forecast.slope_per_period})</div>
              <div className="max-h-40 space-y-1 overflow-auto">
                {forecast.forecast.map((f: any, idx: number) => (
                  <div key={idx} className="flex justify-between rounded bg-slate-50 px-2 py-1 text-[11px] dark:bg-slate-800">
                    <span>{f.period}</span>
                    <span className="font-semibold">{f.forecast.toLocaleString()} (±95% CI)</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Sliders className="h-4 w-4 text-blue-600" /> What-If Simulator
            </h3>
            <button onClick={runWhatIf} className="rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white">
              Simulate
            </button>
          </div>
          <div className="mb-2 text-xs">
            <label className="block text-slate-500">Revenue Growth Adjustment: {whatIfPct}%</label>
            <input type="range" min={-30} max={50} value={whatIfPct} onChange={(e) => setWhatIfPct(Number(e.target.value))} className="w-full" />
          </div>
          {whatIfResult && (
            <pre className="max-h-32 overflow-auto rounded bg-slate-50 p-2 text-[10px] dark:bg-slate-800">
              {JSON.stringify(whatIfResult.scenarios, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
