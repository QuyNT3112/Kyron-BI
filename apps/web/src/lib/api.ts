import axios from 'axios';

export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';
export const BI_ENGINE_URL = import.meta.env.VITE_BI_ENGINE_URL || 'http://localhost:8000/api/v1';

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 45000,
});

export const biApi = axios.create({
  baseURL: BI_ENGINE_URL,
  timeout: 60000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('kyron_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err?.response?.status === 401) {
      localStorage.removeItem('kyron_token');
    }
    return Promise.reject(err);
  },
);

export interface PipelineJobState {
  job_id: string;
  dataset_id: string;
  status:
    | 'QUEUED'
    | 'INGESTING'
    | 'CLEANING_SILVER'
    | 'BUILDING_GOLD'
    | 'GENERATING_DASHBOARD'
    | 'COMPLETED'
    | 'FAILED';
  current_step: string;
  progress_pct: number;
  step_timings_ms: Record<string, number>;
  total_duration_ms: number;
  dashboard_id?: string | null;
  error?: string | null;
}

export async function triggerSampleAutoDashboard(sampleKey: 'credit_risk' | 'bank_churn' = 'credit_risk', rows = 5000) {
  const { data } = await biApi.post<{ job_id: string; dataset_id: string; status: string }>('/auto-dashboard/sample', {
    sample_key: sampleKey,
    rows,
    sync: false,
  });
  return data;
}

export async function uploadAutoDashboardFile(file: File) {
  const form = new FormData();
  form.append('file', file);
  const { data } = await biApi.post<{ job_id: string; dataset_id: string; filename: string; status: string }>(
    '/auto-dashboard/upload',
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } },
  );
  return data;
}

export async function getJobStatus(jobId: string) {
  const { data } = await biApi.get<PipelineJobState>(`/jobs/${jobId}`);
  return data;
}

export async function listAutoDashboards() {
  const { data } = await biApi.get<{ dashboards: any[] }>('/dashboards');
  return data.dashboards;
}

export async function getAutoDashboard(datasetId: string) {
  const { data } = await biApi.get(`/dashboards/${datasetId}`);
  return data;
}

export async function copilotModifyDashboard(datasetId: string, prompt: string) {
  const { data } = await biApi.post(`/dashboards/${datasetId}/copilot`, { prompt });
  return data;
}
