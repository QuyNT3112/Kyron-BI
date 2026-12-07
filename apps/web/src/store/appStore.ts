import { create } from 'zustand';

export type NavSection =
  | 'home'
  | 'workspaces'
  | 'datasources'
  | 'etl'
  | 'modeling'
  | 'studio'
  | 'ai'
  | 'reports'
  | 'automation'
  | 'admin'
  | 'settings';

interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  organizationId?: string;
}

interface AppState {
  user: User | null;
  token: string | null;
  theme: 'light' | 'dark';
  mode: 'simple' | 'advanced';
  activeNav: NavSection;
  activeProjectId: string | null;
  activeWorkspaceId: string | null;
  activeDashboardId: string | null;
  datasets: any[];
  projects: any[];
  workspaces: any[];

  setAuth: (user: User, token: string) => void;
  logout: () => void;
  toggleTheme: () => void;
  setMode: (mode: 'simple' | 'advanced') => void;
  setActiveNav: (nav: NavSection) => void;
  setActiveProjectId: (id: string | null) => void;
  setActiveWorkspaceId: (id: string | null) => void;
  setActiveDashboardId: (id: string | null) => void;
  setDatasets: (datasets: any[]) => void;
  setProjects: (projects: any[]) => void;
  setWorkspaces: (workspaces: any[]) => void;
}

export const useAppStore = create<AppState>((set) => ({
  user: (() => {
    try {
      const raw = localStorage.getItem('kyron_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })(),
  token: localStorage.getItem('kyron_token'),
  theme: (localStorage.getItem('kyron_theme') as 'light' | 'dark') || 'light',
  mode: 'advanced',
  activeNav: 'home',
  activeProjectId: null,
  activeWorkspaceId: null,
  activeDashboardId: null,
  datasets: [],
  projects: [],
  workspaces: [],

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
  setMode: (mode) => set({ mode }),
  setActiveNav: (activeNav) => set({ activeNav }),
  setActiveProjectId: (activeProjectId) => set({ activeProjectId }),
  setActiveWorkspaceId: (activeWorkspaceId) => set({ activeWorkspaceId }),
  setActiveDashboardId: (activeDashboardId) => set({ activeDashboardId }),
  setDatasets: (datasets) => set({ datasets }),
  setProjects: (projects) => set({ projects }),
  setWorkspaces: (workspaces) => set({ workspaces }),
}));
