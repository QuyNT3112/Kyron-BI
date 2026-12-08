import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AuthScreen } from '../components/AuthScreen';
import { Sidebar } from '../components/Sidebar';
import { EChartRenderer } from '../components/charts/EChartRenderer';
import { HomeView } from '../pages/HomeView';
import { useAppStore } from '../store/appStore';

vi.mock('../lib/api', () => ({
  api: {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({ data: {} }),
  },
  biApi: {
    get: vi.fn().mockResolvedValue({ data: { dashboards: [] } }),
    post: vi.fn().mockResolvedValue({ data: {} }),
  },
  listAutoDashboards: vi.fn().mockResolvedValue([]),
  triggerSampleAutoDashboard: vi.fn().mockResolvedValue({ job_id: 'j1', dataset_id: 'd1', status: 'QUEUED' }),
  uploadAutoDashboardFile: vi.fn().mockResolvedValue({ job_id: 'j2', dataset_id: 'd2', filename: 'a.csv', status: 'QUEUED' }),
  getJobStatus: vi.fn().mockResolvedValue({ job_id: 'j1', dataset_id: 'd1', status: 'COMPLETED', progress_pct: 100, step_timings_ms: {}, total_duration_ms: 10 }),
  API_BASE_URL: 'http://localhost:4000/api/v1',
  BI_ENGINE_URL: 'http://localhost:8000/api/v1',
}));

describe('KYRON BI Zero-Config Frontend', () => {
  beforeEach(() => {
    useAppStore.setState({
      user: { id: 'u1', email: 'test@kyron.dev', name: 'Test User', role: 'admin' },
      token: 'fake-jwt',
      theme: 'light',
      activeNav: 'home',
      activeDashboardId: null,
    });
  });

  it('AuthScreen toggles between Sign In and Register', () => {
    render(<AuthScreen />);
    expect(screen.getByText('Sign in to KYRON BI')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Need an account? Register'));
    expect(screen.getByText('Create your workspace account')).toBeInTheDocument();
  });

  it('Sidebar renders streamlined 2-flow navigation and toggles theme', () => {
    render(<Sidebar />);
    expect(screen.getByText('Upload & Dashboards')).toBeInTheDocument();
    expect(screen.getByText('Smart Dashboard')).toBeInTheDocument();
    expect(screen.queryByText('Data Preparation')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Toggle theme'));
    expect(useAppStore.getState().theme).toBe('dark');
  });

  it('HomeView renders 1-Click Banking Sample button and upload zone', () => {
    render(<HomeView />);
    expect(screen.getByText('Chạy thử dữ liệu mẫu Ngân hàng (1-Click)')).toBeInTheDocument();
  });

  it('EChartRenderer renders KPI, Scorecard, Loading, Error, and Empty states', () => {
    const { rerender } = render(
      <EChartRenderer
        visual={{ type: 'kpi', title: 'Total Revenue', metric: 'revenue', aggregation: 'SUM' }}
        rows={[{ metric_value: 2500000 }]}
      />,
    );
    expect(screen.getByText('2.50M')).toBeInTheDocument();

    rerender(
      <EChartRenderer
        visual={{ type: 'scorecard', title: 'Credit Score', metric: 'credit_score', aggregation: 'AVG', referenceLine: 800 }}
        rows={[{ metric_value: 720 }]}
      />,
    );
    expect(screen.getByText('90%')).toBeInTheDocument();

    rerender(<EChartRenderer visual={{ type: 'bar' }} rows={[]} loading />);
    expect(screen.getByText('Executing DuckDB query...')).toBeInTheDocument();

    rerender(<EChartRenderer visual={{ type: 'bar' }} rows={[]} error="SQL validation error" />);
    expect(screen.getByText('SQL validation error')).toBeInTheDocument();

    rerender(<EChartRenderer visual={{ type: 'bar' }} rows={[]} />);
    expect(screen.getByText('No rows returned')).toBeInTheDocument();
  });
});
