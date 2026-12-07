import React, { useEffect, useState } from 'react';
import { Upload, Database, FileCode2, Eye, CheckCircle2 } from 'lucide-react';
import { AgGridReact } from 'ag-grid-react';
import { api } from '../lib/api';
import { useAppStore } from '../store/appStore';

export const DataSourcesView: React.FC = () => {
  const { activeProjectId, datasets, setDatasets, theme } = useAppStore();
  const [uploading, setUploading] = useState(false);
  const [previewRows, setPreviewRows] = useState<any[]>([]);
  const [selectedDs, setSelectedDs] = useState<any>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Connector state
  const [connType, setConnType] = useState('sqlite');
  const [connHost, setConnHost] = useState('');
  const [connTable, setConnTable] = useState('');
  const [connResult, setConnResult] = useState<string | null>(null);

  // Power BI inspect state
  const [pbiReport, setPbiReport] = useState<any>(null);

  const loadDatasets = async () => {
    const { data } = await api.get('/datasets', { params: activeProjectId ? { projectId: activeProjectId } : {} });
    setDatasets(data);
  };

  useEffect(() => {
    loadDatasets();
  }, [activeProjectId]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeProjectId) return;
    setUploading(true);
    setStatusMsg(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('projectId', activeProjectId);
      const { data } = await api.post('/datasets/upload', form);
      setStatusMsg(`Imported '${data.dataset.name}' (${data.dataset.rowCount} rows, ${data.dataset.columnCount} columns).`);
      setPreviewRows(data.preview_rows || []);
      setSelectedDs(data.dataset);
      await loadDatasets();
    } catch (err: any) {
      setStatusMsg(err?.response?.data?.detail || err?.response?.data?.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handlePreview = async (ds: any) => {
    setSelectedDs(ds);
    const { data } = await api.get(`/datasets/${ds.id}/preview`, { params: { limit: 100 } });
    setPreviewRows(data.rows || []);
  };

  const handleTestConnector = async () => {
    const cfg = connType === 'sqlite' ? { path: connHost } : connType === 'rest_api' ? { url: connHost } : { url: connHost };
    const { data } = await api.post('/datasets/connectors/test', { connector_type: connType, config: cfg });
    setConnResult(data.ok ? `Connected (${data.engine})` : `Failed: ${data.message}`);
  };

  const handleImportConnector = async () => {
    if (!activeProjectId) return;
    const cfg = connType === 'sqlite' ? { path: connHost } : connType === 'rest_api' ? { url: connHost } : { url: connHost };
    const { data } = await api.post('/datasets/connectors/import', {
      projectId: activeProjectId,
      connector_type: connType,
      config: cfg,
      table_name: connTable || 'endpoint_data',
      name: connTable || `${connType}_import`,
    });
    setPreviewRows(data.preview_rows || []);
    setConnResult(`Imported dataset '${data.dataset.name}'`);
    loadDatasets();
  };

  const handlePbiInspect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    const { data } = await api.post('/datasets/powerbi/inspect', form);
    setPbiReport(data);
  };

  const colDefs = previewRows[0]
    ? Object.keys(previewRows[0]).map((k) => ({ field: k, sortable: true, filter: true, resizable: true, minWidth: 120 }))
    : [];

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Data Sources & Ingestion</h1>
          <p className="text-xs text-slate-500">Upload CSV, Excel (XLSX/XLS), JSON, XML, Parquet, PDF tables, or connect databases.</p>
        </div>
        <label className="cursor-pointer rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">
          <span className="flex items-center gap-2">
            <Upload className="h-4 w-4" /> {uploading ? 'Ingesting...' : 'Upload File'}
          </span>
          <input type="file" onChange={handleFileUpload} className="hidden" accept=".csv,.txt,.tsv,.xlsx,.xls,.json,.xml,.parquet,.pdf" />
        </label>
      </div>

      {statusMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
          <CheckCircle2 className="h-4 w-4" /> {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 text-sm font-semibold">Project Datasets ({datasets.length})</h2>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {datasets.map((ds) => (
              <div
                key={ds.id}
                className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs dark:border-slate-800"
              >
                <div>
                  <div className="font-semibold text-slate-800 dark:text-slate-200">{ds.name}</div>
                  <div className="text-[10px] text-slate-400">
                    {ds.rowCount} rows · {ds.columnCount} cols · {ds.sourceType}
                  </div>
                </div>
                <button onClick={() => handlePreview(ds)} className="flex items-center gap-1 text-blue-600 hover:underline">
                  <Eye className="h-3.5 w-3.5" /> Preview
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Database className="h-4 w-4 text-emerald-600" /> Database & REST Connectors
          </h2>
          <div className="space-y-2.5 text-xs">
            <select
              value={connType}
              onChange={(e) => setConnType(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="sqlite">SQLite (Local File)</option>
              <option value="postgresql">PostgreSQL</option>
              <option value="mysql">MySQL</option>
              <option value="mssql">Microsoft SQL Server</option>
              <option value="rest_api">REST API (JSON Endpoint)</option>
            </select>
            <input
              value={connHost}
              onChange={(e) => setConnHost(e.target.value)}
              placeholder={connType === 'sqlite' ? 'Path to .db file' : connType === 'rest_api' ? 'https://api.example.com/data' : 'postgresql://user:pass@host:5432/db'}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              value={connTable}
              onChange={(e) => setConnTable(e.target.value)}
              placeholder="Table name (optional for REST)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex gap-2">
              <button onClick={handleTestConnector} className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium dark:border-slate-700">
                Test
              </button>
              <button onClick={handleImportConnector} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white">
                Import Table
              </button>
            </div>
            {connResult && <div className="text-[11px] text-slate-500">{connResult}</div>}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <FileCode2 className="h-4 w-4 text-purple-600" /> Power BI Interop Inspector
          </h2>
          <p className="mb-3 text-[11px] text-slate-500">
            Inspect .tmdl, .pbir, .pbit, or .pbix files for tables, DAX measures, visuals, and compatibility diagnostics.
          </p>
          <label className="inline-block cursor-pointer rounded-lg border border-purple-300 bg-purple-50 px-3 py-1.5 text-xs font-semibold text-purple-700 dark:border-purple-800 dark:bg-purple-950/40 dark:text-purple-300">
            Inspect Power BI File
            <input type="file" onChange={handlePbiInspect} className="hidden" accept=".tmdl,.pbir,.pbit,.pbix,.json" />
          </label>
          {pbiReport && (
            <div className="mt-3 max-h-36 overflow-y-auto rounded bg-slate-50 p-2 text-[11px] dark:bg-slate-800">
              <div className="font-semibold">{pbiReport.filename}</div>
              <div>Tables: {pbiReport.extracted?.tables?.length || 0} · Measures: {pbiReport.extracted?.measures?.length || 0} · Visuals: {pbiReport.extracted?.visuals?.length || 0}</div>
              {pbiReport.diagnostics?.unsupported?.map((u: string, i: number) => (
                <div key={i} className="text-amber-600">⚠ {u}</div>
              ))}
            </div>
          )}
        </div>
      </div>

      {previewRows.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 text-sm font-semibold">
            Data Preview {selectedDs ? `— ${selectedDs.name}` : ''}
          </div>
          <div className={`h-80 w-full ${theme === 'dark' ? 'ag-theme-quartz-dark' : 'ag-theme-quartz'}`}>
            <AgGridReact rowData={previewRows} columnDefs={colDefs} pagination paginationPageSize={20} />
          </div>
        </div>
      )}
    </div>
  );
};
