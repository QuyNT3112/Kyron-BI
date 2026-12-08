import React, { useEffect } from 'react';
import { useAppStore } from './store/appStore';
import { AuthScreen } from './components/AuthScreen';
import { Sidebar } from './components/Sidebar';
import { HomeView } from './pages/HomeView';
import { SmartDashboardView } from './pages/SmartDashboardView';

export function App() {
  const { token, activeNav, activeDashboardId, theme, setActiveDashboardId, setActiveNav } = useAppStore();

  useEffect(() => {
    if (theme === 'dark') document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  }, [theme]);

  useEffect(() => {
    const onPopState = () => {
      const m = window.location.pathname.match(/^\/dashboard\/([^/]+)/);
      if (m) {
        setActiveDashboardId(decodeURIComponent(m[1]));
        setActiveNav('dashboard');
      } else {
        setActiveNav('home');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setActiveDashboardId, setActiveNav]);

  if (!token) {
    return <AuthScreen />;
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar />
      <main className="flex-1 overflow-y-auto">
        {activeNav === 'dashboard' && activeDashboardId ? (
          <SmartDashboardView datasetId={activeDashboardId} />
        ) : (
          <HomeView />
        )}
      </main>
    </div>
  );
}

export default App;
