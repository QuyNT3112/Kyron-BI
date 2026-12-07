import React from 'react';
import {
  Home,
  FolderKanban,
  Database,
  Wand2,
  GitBranch,
  LayoutDashboard,
  Sparkles,
  FileSpreadsheet,
  Clock,
  Shield,
  Settings,
  Sun,
  Moon,
  LogOut,
  BarChart3,
} from 'lucide-react';
import { NavSection, useAppStore } from '../store/appStore';

const NAV_ITEMS: { id: NavSection; label: string; icon: React.FC<any>; advancedOnly?: boolean }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'workspaces', label: 'Workspaces & Projects', icon: FolderKanban },
  { id: 'datasources', label: 'Data Sources', icon: Database },
  { id: 'etl', label: 'Data Preparation', icon: Wand2, advancedOnly: true },
  { id: 'modeling', label: 'Data Model & Semantic', icon: GitBranch, advancedOnly: true },
  { id: 'studio', label: 'Dashboard Studio', icon: LayoutDashboard },
  { id: 'ai', label: 'AI Analytics', icon: Sparkles },
  { id: 'reports', label: 'Reports & Export', icon: FileSpreadsheet },
  { id: 'automation', label: 'Automation', icon: Clock, advancedOnly: true },
  { id: 'admin', label: 'Administration', icon: Shield, advancedOnly: true },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar: React.FC = () => {
  const { activeNav, setActiveNav, theme, toggleTheme, mode, setMode, user, logout } = useAppStore();

  const visibleItems = NAV_ITEMS.filter((item) => mode === 'advanced' || !item.advancedOnly);

  return (
    <aside className="flex h-screen w-60 flex-shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-4 dark:border-slate-800">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
          <BarChart3 className="h-5 w-5" />
        </div>
        <div>
          <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">KYRON BI</div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">Intelligence Beyond Data</div>
        </div>
      </div>

      <div className="px-3 pt-3">
        <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
          <button
            onClick={() => setMode('simple')}
            className={`flex-1 rounded-md py-1 font-medium transition ${
              mode === 'simple'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            Simple
          </button>
          <button
            onClick={() => setMode('advanced')}
            className={`flex-1 rounded-md py-1 font-medium transition ${
              mode === 'advanced'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
            }`}
          >
            Advanced
          </button>
        </div>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveNav(item.id)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                active
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="h-4 w-4 flex-shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="mb-2 flex items-center justify-between">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">{user?.name}</div>
            <div className="truncate text-[10px] text-slate-500">{user?.role?.toUpperCase()}</div>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={toggleTheme}
              title="Toggle theme"
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
            <button
              onClick={logout}
              title="Sign out"
              className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
