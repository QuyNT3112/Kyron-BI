import React, { useEffect, useState } from 'react';
import { Undo2, Redo2, Play, Sparkles, Save, Trash2, Plus } from 'lucide-react';
import { AgGridReact } from 'ag-grid-react';
import { api } from '../lib/api';
import { useAppStore } from '../store/appStore';

export const DataPrepView: React.FC = () => {
  const { datasets, theme } = useAppStore();
  const [selectedDsId, setSelectedDsId] = useState<string>(datasets[0]?.id || '');
  const [steps, setSteps] = useState<any[]>([]);
  const [redoStack, setRedoStack] = useState<any[]>([]);
  const [previewRows, setPreviewRows] = useState<any[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [aiInstr, setAiInstr] = useState('');
  const [aiProposals, setAiProposals] = useState<any[]>([]);
  const [status, setStatus] = useState<string | null>(null);

  // Quick step builder state
  const [op, setOp] = useState('remove_duplicates');
  const [targetCol, setTargetCol] = useState('');
  const [paramVal, setParamVal] = useState('');

  useEffect(() => {
    if (!selectedDsId && datasets[0]) setSelectedDsId(datasets[0].id);
  }, [datasets]);

  const loadPreview = async (dsId: string) => {
    if (!dsId) return;
    const ds = datasets.find((d) => d.id === dsId);
    setSteps(ds?.etlStepsJson || []);
    const { data } = await api.get(`/datasets/${dsId}/preview`, { params: { limit: 100 } });
    setPreviewRows(data.rows || []);
    setColumns((data.columns || []).map((c: any) => c.name));
  };

  useEffect(() => {
    if (selectedDsId) loadPreview(selectedDsId);
  }, [selectedDsId]);

  const runPipeline = async (nextSteps: any[], commit = false) => {
    if (!selectedDsId) return;
    const { data } = await api.post(`/datasets/${selectedDsId}/etl/execute`, { steps: nextSteps, commit });
    setPreviewRows(data.preview_rows || []);
    if (data.preview_rows?.[0]) setColumns(Object.keys(data.preview_rows[0]));
    setStatus(commit ? 'Pipeline committed! Original source data preserved.' : `Preview updated (${data.profile?.row_count} rows).`);
  };

  const addStep = (step: any) => {
    const next = [...steps, step];
    setSteps(next);
    setRedoStack([]);
    runPipeline(next, false);
  };

  const handleAddQuickStep = () => {
    let params: any = {};
    if (op === 'remove_duplicates') params = { subset: targetCol ? [targetCol] : [], keep: 'first' };
    else if (op === 'handle_nulls') params = { column: targetCol, strategy: 'fill_zero' };
    else if (op === 'remove_columns') params = { columns: [targetCol] };
    else if (op === 'rename_columns') params = { mapping: { [targetCol]: paramVal || `${targetCol}_renamed` } };
    else if (op === 'filter_rows') params = { column: targetCol, operator: 'contains', value: paramVal };
    else if (op === 'extract_date') params = { column: targetCol, part: 'year_month', target_column: `${targetCol}_month` };
    else if (op === 'extract_text') params = { column: targetCol, mode: 'title', target_column: targetCol };
    else if (op === 'sort_rows') params = { columns: [targetCol], descending: true };
    addStep({ op, params });
  };

  const undo = () => {
    if (!steps.length) return;
    const last = steps[steps.length - 1];
    const next = steps.slice(0, -1);
    setSteps(next);
    setRedoStack([last, ...redoStack]);
    runPipeline(next, false);
  };

  const redo = () => {
    if (!redoStack.length) return;
    const [first, ...rest] = redoStack;
    const next = [...steps, first];
    setSteps(next);
    setRedoStack(rest);
    runPipeline(next, false);
  };

  const askAiClean = async () => {
    if (!selectedDsId) return;
    const { data } = await api.post(`/datasets/${selectedDsId}/etl/ai-propose`, { instruction: aiInstr });
    setAiProposals(data.proposals || []);
  };

  const colDefs = previewRows[0]
    ? Object.keys(previewRows[0]).map((k) => ({ field: k, sortable: true, filter: true, resizable: true, minWidth: 110 }))
    : [];

  return (
    <div className="space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Data Preparation & ETL Studio</h1>
          <p className="text-xs text-slate-500">Reproducible Polars transformation pipeline. Original data is never overwritten.</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selectedDsId}
            onChange={(e) => setSelectedDsId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          <button onClick={undo} disabled={!steps.length} className="rounded-lg border border-slate-300 p-1.5 disabled:opacity-40 dark:border-slate-700" title="Undo">
            <Undo2 className="h-4 w-4" />
          </button>
          <button onClick={redo} disabled={!redoStack.length} className="rounded-lg border border-slate-300 p-1.5 disabled:opacity-40 dark:border-slate-700" title="Redo">
            <Redo2 className="h-4 w-4" />
          </button>
          <button onClick={() => runPipeline(steps, true)} className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white">
            <Save className="h-3.5 w-3.5" /> Commit Changes
          </button>
        </div>
      </div>

      {status && <div className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">{status}</div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold">Add Transformation Step</h2>
          <div className="space-y-2 text-xs">
            <select value={op} onChange={(e) => setOp(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
              <option value="remove_duplicates">Remove Duplicates</option>
              <option value="handle_nulls">Fill Nulls with 0</option>
              <option value="remove_columns">Remove Column</option>
              <option value="rename_columns">Rename Column</option>
              <option value="filter_rows">Filter Rows (Contains)</option>
              <option value="extract_date">Extract Year-Month from Date</option>
              <option value="extract_text">Normalize Text (Title Case)</option>
              <option value="sort_rows">Sort Descending</option>
            </select>
            <select value={targetCol} onChange={(e) => setTargetCol(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
              <option value="">-- Select Column (optional for dedup) --</option>
              {columns.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            {(op === 'rename_columns' || op === 'filter_rows') && (
              <input
                value={paramVal}
                onChange={(e) => setParamVal(e.target.value)}
                placeholder={op === 'rename_columns' ? 'New column name' : 'Filter text'}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
              />
            )}
            <button onClick={handleAddQuickStep} className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-1.5 font-semibold text-white dark:bg-blue-600">
              <Plus className="h-3.5 w-3.5" /> Apply Step
            </button>
          </div>

          <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5 text-purple-600" /> AI-Assisted Cleaning
            </h3>
            <div className="flex gap-1.5">
              <input
                value={aiInstr}
                onChange={(e) => setAiInstr(e.target.value)}
                placeholder="e.g. Remove duplicates & normalize branch"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <button onClick={askAiClean} className="rounded-lg bg-purple-600 px-2.5 py-1 text-xs font-semibold text-white">
                Propose
              </button>
            </div>
            <div className="mt-2 max-h-36 space-y-1.5 overflow-y-auto">
              {aiProposals.map((p, idx) => (
                <div key={idx} className="rounded border border-purple-200 bg-purple-50/50 p-2 text-[11px] dark:border-purple-900 dark:bg-purple-950/30">
                  <div className="font-semibold">{p.reason}</div>
                  <div className="text-slate-500">{p.impact}</div>
                  <button
                    onClick={() => addStep({ op: p.op, params: p.params })}
                    className="mt-1 text-purple-700 underline dark:text-purple-300"
                  >
                    Approve & Apply
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold">
              <span>Applied Steps ({steps.length})</span>
              <button onClick={() => runPipeline(steps, false)} className="flex items-center gap-1 text-blue-600">
                <Play className="h-3 w-3" /> Re-run
              </button>
            </div>
            <div className="max-h-40 space-y-1 overflow-y-auto text-[11px]">
              {steps.map((s, idx) => (
                <div key={idx} className="flex items-center justify-between rounded bg-slate-50 px-2 py-1 dark:bg-slate-800">
                  <span>{idx + 1}. {s.op}</span>
                  <button
                    onClick={() => {
                      const next = steps.filter((_, i) => i !== idx);
                      setSteps(next);
                      runPipeline(next, false);
                    }}
                    className="text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 text-sm font-semibold">Live Transformation Preview ({previewRows.length} rows shown)</div>
          <div className={`h-[520px] w-full ${theme === 'dark' ? 'ag-theme-quartz-dark' : 'ag-theme-quartz'}`}>
            <AgGridReact rowData={previewRows} columnDefs={colDefs} pagination paginationPageSize={25} />
          </div>
        </div>
      </div>
    </div>
  );
};
