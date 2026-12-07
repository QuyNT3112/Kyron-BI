import React, { useEffect, useState } from 'react';
import { Sparkles, Upload, LayoutDashboard, Landmark, Star, Activity, Bell, ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import { useAppStore } from '../store/appStore';

export const HomeView: React.FC = () => {
  const { setActiveNav, setActiveProjectId, setActiveDashboardId, activeProjectId, setDatasets, setProjects, setWorkspaces } = useAppStore();
  const [homeData, setHomeData] = useState<any>(null);
  const [seeding, setSeeding] = useState(false);
  const [seedMsg, setSeedMsg] = useState<string | null>(null);

  const loadHome = async () => {
    try {
      const { data } = await api.get('/home');
      setHomeData(data);
      setWorkspaces(data.workspaces || []);
      setProjects(data.recentProjects || []);
      setDatasets(data.recentDatasets || []);
      if (!activeProjectId && data.recentProjects?.[0]) {
        setActiveProjectId(data.recentProjects[0].id);
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    loadHome();
  }, []);

  const handleSeedBanking = async () => {
    if (!activeProjectId) return;
    setSeeding(true);
    setSeedMsg(null);
    try {
      await api.post('/datasets/banking/seed', { projectId: activeProjectId });
      setSeedMsg('Synthetic Banking & Financial BI datasets loaded (clearly labeled SYNTHETIC_DEMO).');
      await loadHome();
    } catch (e: any) {
      setSeedMsg(e?.response?.data?.message || 'Failed to seed banking datasets');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Welcome to KYRON BI</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Intelligence Beyond Data — Connect, transform, model, and analyze with local-first AI.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setActiveNav('datasources')}
            className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Upload className="h-4 w-4 text-blue-600" /> Upload Dataset
          </button>
          <button
            onClick={() => setActiveNav('ai')}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Sparkles className="h-4 w-4" /> Ask AI Assistant
          </button>
          <button
            onClick={handleSeedBanking}
            disabled={seeding || !activeProjectId}
            className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            <Landmark className="h-4 w-4" /> {seeding ? 'Loading...' : 'Load Banking BI Demo (Synthetic)'}
          </button>
        </div>
      </div>

      {seedMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          {seedMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recent Projects</h2>
            <button onClick={() => setActiveNav('workspaces')} className="text-xs text-blue-600 hover:underline">
              Manage
            </button>
          </div>
          <div className="space-y-2">
            {(homeData?.recentProjects || []).map((p: any) => (
              <button
                key={p.id}
                onClick={() => setActiveProjectId(p.id)}
                className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                  activeProjectId === p.id
                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                }`}
              >
                <span className="font-medium text-slate-800 dark:text-slate-200">{p.name}</span>
                {activeProjectId === p.id && <span className="text-[10px] font-semibold text-blue-600">ACTIVE</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
              <LayoutDashboard className="h-4 w-4 text-blue-600" /> Recent Dashboards
            </h2>
            <button onClick={() => setActiveNav('studio')} className="text-xs text-blue-600 hover:underline">
              Studio
            </button>
          </div>
          <div className="space-y-2">
            {(homeData?.recentDashboards || []).length === 0 ? (
              <p className="text-xs text-slate-400">No dashboards yet. Create one in Dashboard Studio or via AI.</p>
            ) : (
              (homeData?.recentDashboards || []).map((d: any) => (
                <button
                  key={d.id}
                  onClick={() => {
                    setActiveDashboardId(d.id);
                    setActiveNav('studio');
                  }}
                  className="flex w-full items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-left text-xs hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                >
                  <span className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                    {d.isFavorite && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
                    {d.title}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                </button>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recent Datasets</h2>
            <button onClick={() => setActiveNav('datasources')} className="text-xs text-blue-600 hover:underline">
              All Sources
            </button>
          </div>
          <div className="space-y-2">
            {(homeData?.recentDatasets || []).length === 0 ? (
              <p className="text-xs text-slate-400">Upload a CSV/Excel file or load the Synthetic Banking Demo.</p>
            ) : (
              (homeData?.recentDatasets || []).map((ds: any) => (
                <div
                  key={ds.id}
                  className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs dark:border-slate-800"
                >
                  <div>
                    <div className="font-medium text-slate-800 dark:text-slate-200">{ds.name}</div>
                    <div className="text-[10px] text-slate-400">
                      {ds.rowCount} rows · {ds.columnCount} cols {ds.isSynthetic ? '· SYNTHETIC' : ''}
                    </div>
                  </div>
                  <button onClick={() => setActiveNav('etl')} className="text-blue-600 hover:underline">
                    Prep
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
            <Activity className="h-4 w-4 text-emerald-600" /> Recent Activity
          </h2>
          <div className="space-y-1.5 text-xs">
            {(homeData?.recentActivity || []).slice(0, 6).map((a: any) => (
              <div key={a.id} className="flex items-center justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
                <span className="font-medium text-slate-700 dark:text-slate-300">{a.action}</span>
                <span className="text-slate-400">{a.userEmail}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
            <Bell className="h-4 w-4 text-amber-500" /> Notifications
          </h2>
          {(homeData?.notifications || []).length === 0 ? (
            <p className="text-xs text-slate-400">No new notifications.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {(homeData?.notifications || []).map((n: any) => (
                <div key={n.id} className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">{n.title}</div>
                  <div className="text-slate-500 dark:text-slate-400">{n.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
