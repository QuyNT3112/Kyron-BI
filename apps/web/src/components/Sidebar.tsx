import React from 'react';
import {
  Home,
  LayoutDashboard,
  Sun,
  Moon,
  LogOut,
  BarChart3,
  Layers,
} from 'lucide-react';
import { NavSection, useAppStore } from '../store/appStore';

const NAV_ITEMS: { id: NavSection; label: string; icon: React.FC<any> }[] = [
  { id: 'home', label: 'Upload & Dashboards', icon: Home },
  { id: 'dashboard', label: 'Smart Dashboard', icon: LayoutDashboard },
];

export const Sidebar: React.FC = () => {
  const {
    activeNav,
    activeDashboardId,
    navigateHome,
    navigateToDashboard,
    theme,
    toggleTheme,
    user,
    logout,
  } = useAppStore();

  const handleNav = (id: NavSection) => {
    if (id === 'home') {
      navigateHome();
    } else if (activeDashboardId) {
      navigateToDashboard(activeDashboardId);
    } else {
      navigateHome();
    }
  };

  return (
    <aside className="flex h-screen w-60 flex-shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-4 dark:border-slate-800">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
          <BarChart3 className="h-5 w-5" />
        </div>
        <div>
          <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">KYRON BI</div>
          <div className="text-[10px] font-medium text-blue-600 dark:text-blue-400">Zero-Config Auto-Dashboard</div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-2.5 py-4">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          const disabled = item.id === 'dashboard' && !activeDashboardId;
          return (
            <button
              key={item.id}
              disabled={disabled}
              onClick={() => handleNav(item.id)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition ${
                active
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : disabled
                  ? 'cursor-not-allowed text-slate-300 dark:text-slate-700'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="h-4 w-4 flex-shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            <Layers className="h-3.5 w-3.5 text-blue-600" />
            <span>Engine Stack</span>
          </div>
          <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
            Medallion (Bronze → Silver → Gold) • DuckDB OLAP • Parquet • Celery • Pydantic AI
          </p>
        </div>
      </nav>

      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
              {user?.name || 'Data Architect'}
            </div>
            <div className="truncate text-[10px] text-slate-400">{user?.email || 'architect@kyron.bi'}</div>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={toggleTheme}
              title="Toggle theme"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={logout}
              title="Sign out"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/40"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
