import { create } from 'zustand';

export type NavSection = 'home' | 'dashboard';

interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  organizationId?: string;
}

function parseDashboardIdFromPath(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/dashboard\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

interface AppState {
  user: User | null;
  token: string | null;
  theme: 'light' | 'dark';
  activeNav: NavSection;
  activeDashboardId: string | null;

  setAuth: (user: User, token: string) => void;
  logout: () => void;
  toggleTheme: () => void;
  setActiveNav: (nav: NavSection) => void;
  setActiveDashboardId: (id: string | null) => void;
  navigateToDashboard: (datasetId: string) => void;
  navigateHome: () => void;
}

const initialDashboardId = parseDashboardIdFromPath();

export const useAppStore = create<AppState>((set) => ({
  user: (() => {
    try {
      const raw = localStorage.getItem('kyron_user');
      return raw ? JSON.parse(raw) : { id: 'demo-architect', email: 'architect@kyron.bi', name: 'Data Architect', role: 'admin' };
    } catch {
      return { id: 'demo-architect', email: 'architect@kyron.bi', name: 'Data Architect', role: 'admin' };
    }
  })(),
  token: localStorage.getItem('kyron_token') || 'zero-config-session',
  theme: (localStorage.getItem('kyron_theme') as 'light' | 'dark') || 'light',
  activeNav: initialDashboardId ? 'dashboard' : 'home',
  activeDashboardId: initialDashboardId,

  setAuth: (user, token) => {
    localStorage.setItem('kyron_token', token);
    localStorage.setItem('kyron_user', JSON.stringify(user));
    set({ user, token });
  },
  logout: () => {
    localStorage.removeItem('kyron_token');
    localStorage.removeItem('kyron_user');
    set({ user: null, token: null });
  },
  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'light' ? 'dark' : 'light';
      localStorage.setItem('kyron_theme', next);
      if (next === 'dark') document.documentElement.classList.add('dark');
      else document.documentElement.classList.remove('dark');
      return { theme: next };
    }),
  setActiveNav: (activeNav) => set({ activeNav }),
  setActiveDashboardId: (activeDashboardId) => set({ activeDashboardId }),
  navigateToDashboard: (datasetId) => {
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', `/dashboard/${encodeURIComponent(datasetId)}`);
    }
    set({ activeDashboardId: datasetId, activeNav: 'dashboard' });
  },
  navigateHome: () => {
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', '/');
    }
    set({ activeNav: 'home' });
  },
}));
