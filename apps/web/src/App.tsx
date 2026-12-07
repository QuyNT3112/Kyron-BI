import React, { useEffect } from 'react';
import { useAppStore } from './store/appStore';
import { AuthScreen } from './components/AuthScreen';
import { Sidebar } from './components/Sidebar';
import { HomeView } from './pages/HomeView';
import { WorkspacesView } from './pages/WorkspacesView';
import { DataSourcesView } from './pages/DataSourcesView';
import { DataPrepView } from './pages/DataPrepView';
import { DataModelView } from './pages/DataModelView';
import { DashboardStudioView } from './pages/DashboardStudioView';
import { AiAnalyticsView } from './pages/AiAnalyticsView';
import { AdminView, AutomationView, ReportsView, SettingsView } from './pages/ManagementViews';

export function App() {
  const { token, activeNav, theme } = useAppStore();

  useEffect(() => {
    if (theme === 'dark') document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  }, [theme]);

  if (!token) {
    return <AuthScreen />;
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar />
      <main className="flex-1 overflow-y-auto">
        {activeNav === 'home' && <HomeView />}
        {activeNav === 'workspaces' && <WorkspacesView />}
        {activeNav === 'datasources' && <DataSourcesView />}
        {activeNav === 'etl' && <DataPrepView />}
        {activeNav === 'modeling' && <DataModelView />}
        {activeNav === 'studio' && <DashboardStudioView />}
        {activeNav === 'ai' && <AiAnalyticsView />}
        {activeNav === 'reports' && <ReportsView />}
        {activeNav === 'automation' && <AutomationView />}
        {activeNav === 'admin' && <AdminView />}
        {activeNav === 'settings' && <SettingsView />}
      </main>
    </div>
  );
}

export default App;
