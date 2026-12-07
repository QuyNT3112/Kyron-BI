import React, { useEffect, useState } from 'react';
import { Download, Play, Plus, RefreshCw, ShieldCheck, Cpu } from 'lucide-react';
import { api } from '../lib/api';
import { useAppStore } from '../store/appStore';

export const ReportsView: React.FC = () => {
  const { datasets } = useAppStore();
  const [selectedDsId, setSelectedDsId] = useState(datasets[0]?.id || '');

  useEffect(() => {
    if (!selectedDsId && datasets[0]) setSelectedDsId(datasets[0].id);
  }, [datasets]);

  const exportFile = async (format: 'csv' | 'xlsx' | 'pdf') => {
    if (!selectedDsId) return;
    const resp = await api.post(`/datasets/${selectedDsId}/export`, { format }, { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([resp.data]));
    const a = document.createElement('a');
    a.href = url;
    a.download = `kyron_report.${format}`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white">Reports & Export</h1>
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <select
            value={selectedDsId}
            onChange={(e) => setSelectedDsId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          <button onClick={() => exportFile('csv')} className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold dark:border-slate-700">
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button onClick={() => exportFile('xlsx')} className="flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Download className="h-3.5 w-3.5" /> Export Excel (XLSX)
          </button>
          <button onClick={() => exportFile('pdf')} className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white">
            <Download className="h-3.5 w-3.5" /> Export PDF Report
          </button>
        </div>
      </div>
    </div>
  );
};

export const AutomationView: React.FC = () => {
  const { activeProjectId, datasets } = useAppStore();
  const [jobs, setJobs] = useState<any[]>([]);
  const [name, setName] = useState('Daily Data Refresh');
  const [jobType, setJobType] = useState('dataset_refresh');
  const [targetId, setTargetId] = useState('');
  const [cron, setCron] = useState('0 6 * * *');
  const [notifyEmail, setNotifyEmail] = useState('');

  const load = async () => {
    const { data } = await api.get('/automation/jobs', { params: activeProjectId ? { projectId: activeProjectId } : {} });
    setJobs(data);
  };

  useEffect(() => {
    load();
  }, [activeProjectId]);

  const createJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    await api.post('/automation/jobs', {
      name,
      projectId: activeProjectId,
      cronExpression: cron,
      jobType,
      targetId: targetId || undefined,
      configJson: notifyEmail ? { notifyEmail } : {},
    });
    load();
  };

  const runNow = async (id: string) => {
    await api.post(`/automation/jobs/${id}/run`);
    load();
  };

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white">Automation Center</h1>
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <form onSubmit={createJob} className="mb-4 flex flex-wrap gap-2 text-xs">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Job name" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-800" />
          <select value={jobType} onChange={(e) => setJobType(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
            <option value="dataset_refresh">Dataset Refresh</option>
            <option value="anomaly_alert">Anomaly Alert</option>
            <option value="threshold_alert">Threshold Alert</option>
          </select>
          <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
            <option value="">-- Target Dataset (Optional) --</option>
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          <input value={cron} onChange={(e) => setCron(e.target.value)} placeholder="Cron (e.g. 0 6 * * *)" className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-800" />
          <input value={notifyEmail} onChange={(e) => setNotifyEmail(e.target.value)} placeholder="Notify email (optional)" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-800" />
          <button type="submit" className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white">
            <Plus className="h-3.5 w-3.5" /> Schedule Job
          </button>
        </form>
        <div className="space-y-2 text-xs">
          {jobs.map((j) => (
            <div key={j.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 dark:border-slate-800">
              <div>
                <div className="font-semibold">{j.name} <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] dark:bg-slate-800">{j.jobType}</span></div>
                <div className="text-[10px] text-slate-400">Cron: {j.cronExpression} · Last run: {j.lastRunAt ? new Date(j.lastRunAt).toLocaleString() : 'Never'}</div>
              </div>
              <button onClick={() => runNow(j.id)} className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-white">
                <Play className="h-3 w-3" /> Run Now
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const AdminView: React.FC = () => {
  const [logs, setLogs] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);

  useEffect(() => {
    Promise.all([api.get('/admin/audit-logs'), api.get('/admin/users')]).then(([l, u]) => {
      setLogs(l.data);
      setUsers(u.data);
    });
  }, []);

  return (
    <div className="space-y-6 p-6">
      <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
        <ShieldCheck className="h-5 w-5 text-blue-600" /> Governance & Administration
      </h1>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 text-sm font-semibold">Users & RBAC ({users.length})</h2>
          <div className="space-y-2 text-xs">
            {users.map((u) => (
              <div key={u.id} className="flex justify-between rounded border border-slate-100 px-3 py-2 dark:border-slate-800">
                <span>{u.name} ({u.email})</span>
                <span className="rounded bg-blue-50 px-2 py-0.5 font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">{u.role}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 text-sm font-semibold">Audit Trail</h2>
          <div className="max-h-72 space-y-1.5 overflow-y-auto text-xs">
            {logs.map((l) => (
              <div key={l.id} className="flex justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
                <span className="font-mono font-semibold">{l.action}</span>
                <span className="text-slate-400">{l.userEmail}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const SettingsView: React.FC = () => {
  const [ollamaUrl, setOllamaUrl] = useState('http://localhost:11434');
  const [status, setStatus] = useState<any>(null);

  const testOllama = async () => {
    const { data } = await api.get('/bi/ai/ollama-status', { params: { baseUrl: ollamaUrl } });
    setStatus(data);
  };

  useEffect(() => {
    testOllama();
  }, []);

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white">Settings & Local AI (Ollama)</h1>
      <div className="max-w-xl rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <Cpu className="h-4 w-4 text-blue-600" /> Ollama Local LLM Connection
        </h2>
        <div className="flex gap-2 text-xs">
          <input
            value={ollamaUrl}
            onChange={(e) => setOllamaUrl(e.target.value)}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
          />
          <button onClick={testOllama} className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white">
            <RefreshCw className="h-3.5 w-3.5" /> Test
          </button>
        </div>
        {status && (
          <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800">
            <div>Status: <strong className={status.available ? 'text-emerald-600' : 'text-amber-600'}>{status.available ? 'Online' : 'Offline (Using Schema Heuristic Fallback)'}</strong></div>
            {status.models?.length > 0 && <div className="mt-1">Models: {status.models.join(', ')}</div>}
          </div>
        )}
      </div>
    </div>
  );
};
