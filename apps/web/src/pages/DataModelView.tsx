import React, { useEffect, useRef, useState } from 'react';
import { GitBranch, Sparkles, Calendar, Plus, Play, Shield, Trash2, Link2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAppStore } from '../store/appStore';

export const DataModelView: React.FC = () => {
  const { activeProjectId, datasets, setDatasets } = useAppStore();
  const [model, setModel] = useState<any>(null);
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [measureName, setMeasureName] = useState('');
  const [measureExpr, setMeasureExpr] = useState('');
  const [queryResult, setQueryResult] = useState<any>(null);
  const [status, setStatus] = useState<string | null>(null);

  // ER Canvas positions & drag state
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const dragRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [pendingLink, setPendingLink] = useState<{ datasetId: string; column: string } | null>(null);
  const [relCardinality, setRelCardinality] = useState('one_to_many');

  // RLS / CLS state
  const [rlsRole, setRlsRole] = useState('viewer');
  const [rlsCol, setRlsCol] = useState('');
  const [rlsVal, setRlsVal] = useState('');
  const [clsCols, setClsCols] = useState('');

  const load = async () => {
    if (!activeProjectId) return;
    const [mRes, dRes] = await Promise.all([
      api.get('/bi/semantic-models', { params: { projectId: activeProjectId } }),
      api.get('/datasets', { params: { projectId: activeProjectId } }),
    ]);
    setModel(mRes.data);
    setDatasets(dRes.data);
    setPositions((prev) => {
      const next = { ...prev };
      dRes.data.forEach((d: any, idx: number) => {
        if (!next[d.id]) {
          next[d.id] = { x: 24 + (idx % 3) * 260, y: 24 + Math.floor(idx / 3) * 240 };
        }
      });
      return next;
    });
  };

  useEffect(() => {
    load();
  }, [activeProjectId]);

  const saveModel = async (updated: any) => {
    const { data } = await api.put(`/bi/semantic-models/${model.id}`, updated);
    setModel(data);
    setStatus('Semantic model saved.');
  };

  const handleSuggestRelationships = async () => {
    if (!activeProjectId) return;
    const { data } = await api.post('/bi/modeling/suggest-relationships', { projectId: activeProjectId });
    setSuggestions(data.suggestions || []);
  };

  const handleGenerateDateTable = async () => {
    if (!activeProjectId) return;
    await api.post('/bi/modeling/date-table', { projectId: activeProjectId });
    setStatus('Generated dim_date dimension table.');
    load();
  };

  const addMeasure = () => {
    if (!measureName.trim() || !measureExpr.trim() || !model) return;
    const nextMeasures = [...(model.measuresJson || []), { name: measureName, expression: measureExpr, format: 'number' }];
    const tables = datasets.map((d) => ({ dataset_id: d.id, alias: d.name.replace(/[^a-zA-Z0-9_]/g, '_') }));
    saveModel({ ...model, tablesJson: tables, measuresJson: nextMeasures });
    setMeasureName('');
    setMeasureExpr('');
  };

  const acceptSuggestion = (s: any) => {
    if (!model) return;
    const nextRels = [...(model.relationshipsJson || []), s];
    const tables = datasets.map((d) => ({ dataset_id: d.id, alias: d.name.replace(/[^a-zA-Z0-9_]/g, '_') }));
    saveModel({ ...model, tablesJson: tables, relationshipsJson: nextRels });
    setSuggestions(suggestions.filter((x) => x !== s));
  };

  const handleColumnClick = (datasetId: string, column: string) => {
    if (!pendingLink) {
      setPendingLink({ datasetId, column });
      setStatus(`Select target column in another table to link with '${column}'...`);
      return;
    }
    if (pendingLink.datasetId === datasetId) {
      setPendingLink(null);
      setStatus(null);
      return;
    }
    const newRel = {
      from_dataset_id: pendingLink.datasetId,
      from_column: pendingLink.column,
      to_dataset_id: datasetId,
      to_column: column,
      cardinality: relCardinality,
      filter_direction: 'single',
    };
    const nextRels = [...(model.relationshipsJson || []), newRel];
    const tables = datasets.map((d) => ({ dataset_id: d.id, alias: d.name.replace(/[^a-zA-Z0-9_]/g, '_') }));
    saveModel({ ...model, tablesJson: tables, relationshipsJson: nextRels });
    setPendingLink(null);
  };

  const removeRelationship = (idx: number) => {
    if (!model) return;
    const nextRels = (model.relationshipsJson || []).filter((_: any, i: number) => i !== idx);
    saveModel({ ...model, relationshipsJson: nextRels });
  };

  const addRlsPolicy = () => {
    if (!model) return;
    const policy: any = { role: rlsRole };
    if (rlsCol.trim() && rlsVal.trim()) {
      policy.filter = { column: rlsCol.trim(), operator: '=', value: rlsVal.trim() };
    }
    if (clsCols.trim()) {
      policy.restrictedColumns = clsCols.split(',').map((s) => s.trim()).filter(Boolean);
    }
    const nextPolicies = [...(model.rlsPoliciesJson || []), policy];
    saveModel({ ...model, rlsPoliciesJson: nextPolicies });
    setRlsCol('');
    setRlsVal('');
    setClsCols('');
  };

  const testMeasure = async (mName: string) => {
    if (!model) return;
    try {
      const { data } = await api.post(`/bi/semantic-models/${model.id}/query`, {
        selectedMeasures: [mName],
        dimensions: [],
      });
      setQueryResult(data);
    } catch (e: any) {
      setStatus(e?.response?.data?.detail || 'Query failed');
    }
  };

  const onMouseMoveCanvas = (e: React.MouseEvent) => {
    if (!dragRef.current) return;
    const { id, startX, startY, origX, origY } = dragRef.current;
    setPositions((prev) => ({
      ...prev,
      [id]: { x: Math.max(8, origX + (e.clientX - startX)), y: Math.max(8, origY + (e.clientY - startY)) },
    }));
  };

  const onMouseUpCanvas = () => {
    dragRef.current = null;
  };

  const dsByIdOrBiId = (id: string) => datasets.find((d) => d.id === id || d.biDatasetId === id);

  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Data Model & Semantic Layer</h1>
          <p className="text-xs text-slate-500">Drag tables on the ER canvas, click two columns across tables to link relationships, and define measures & RLS.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={relCardinality}
            onChange={(e) => setRelCardinality(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="one_to_many">1 : N (One-to-Many)</option>
            <option value="one_to_one">1 : 1 (One-to-One)</option>
            <option value="many_to_many">N : M (Many-to-Many)</option>
          </select>
          <button onClick={handleGenerateDateTable} className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800">
            <Calendar className="h-3.5 w-3.5 text-blue-600" /> Generate Date Table
          </button>
          <button onClick={handleSuggestRelationships} className="flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white">
            <Sparkles className="h-3.5 w-3.5" /> Auto-Suggest Relationships
          </button>
        </div>
      </div>

      {status && <div className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">{status}</div>}

      {/* Interactive ER Diagram Canvas */}
      <div
        onMouseMove={onMouseMoveCanvas}
        onMouseUp={onMouseUpCanvas}
        className="relative h-[420px] w-full overflow-auto rounded-xl border border-slate-200 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-950"
      >
        <svg className="pointer-events-none absolute inset-0 h-full w-full min-w-[900px]">
          {(model?.relationshipsJson || []).map((r: any, idx: number) => {
            const fromDs = dsByIdOrBiId(r.from_dataset_id);
            const toDs = dsByIdOrBiId(r.to_dataset_id);
            if (!fromDs || !toDs) return null;
            const p1 = positions[fromDs.id] || { x: 20, y: 20 };
            const p2 = positions[toDs.id] || { x: 300, y: 20 };
            const x1 = p1.x + 210;
            const y1 = p1.y + 44;
            const x2 = p2.x;
            const y2 = p2.y + 44;
            const cx = (x1 + x2) / 2;
            const label = r.cardinality === 'one_to_one' ? '1:1' : r.cardinality === 'many_to_many' ? 'N:M' : '1:N';
            return (
              <g key={idx}>
                <path d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`} fill="none" stroke="#2563eb" strokeWidth={2} />
                <rect x={cx - 16} y={(y1 + y2) / 2 - 10} width={32} height={18} rx={4} fill="#2563eb" />
                <text x={cx} y={(y1 + y2) / 2 + 3} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="bold">
                  {label}
                </text>
              </g>
            );
          })}
        </svg>

        {datasets.map((d) => {
          const pos = positions[d.id] || { x: 24, y: 24 };
          return (
            <div
              key={d.id}
              style={{ left: pos.x, top: pos.y, width: 215 }}
              className="absolute rounded-lg border border-slate-300 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <div
                onMouseDown={(e) => {
                  dragRef.current = { id: d.id, startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
                }}
                className="cursor-move rounded-t-lg border-b border-slate-200 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white dark:border-slate-700"
              >
                {d.name}
              </div>
              <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto text-[11px] dark:divide-slate-800">
                {(d.schemaJson?.columns || []).map((c: any) => {
                  const isSelected = pendingLink?.datasetId === d.id && pendingLink?.column === c.name;
                  return (
                    <button
                      key={c.name}
                      onClick={() => handleColumnClick(d.id, c.name)}
                      className={`flex w-full items-center justify-between px-2.5 py-1 text-left hover:bg-blue-50 dark:hover:bg-blue-950/40 ${
                        isSelected ? 'bg-blue-100 font-semibold text-blue-700 dark:bg-blue-900/50 dark:text-blue-200' : ''
                      }`}
                    >
                      <span className="truncate">{c.name}</span>
                      <span className="ml-1 text-[9px] text-slate-400">{c.role === 'measure' ? '#' : 'A'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Relationships List & Suggestions */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
            <GitBranch className="h-4 w-4 text-blue-600" /> Relationships ({model?.relationshipsJson?.length || 0})
          </h2>
          {suggestions.length > 0 && (
            <div className="mb-3 space-y-2">
              <div className="text-[11px] font-semibold text-purple-600">Suggested Relationships:</div>
              {suggestions.map((s, idx) => (
                <div key={idx} className="rounded-lg border border-purple-200 bg-purple-50/40 p-2 text-[11px] dark:border-purple-900 dark:bg-purple-950/30">
                  <div>{s.from_column} ↔ {s.to_column} ({s.cardinality}, conf {s.confidence})</div>
                  <button onClick={() => acceptSuggestion(s)} className="mt-1 font-semibold text-purple-700 underline">
                    Accept
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="space-y-1.5 text-xs">
            {(model?.relationshipsJson || []).map((r: any, idx: number) => (
              <div key={idx} className="flex items-center justify-between rounded border border-slate-100 px-2.5 py-1.5 dark:border-slate-800">
                <span className="flex items-center gap-1.5">
                  <Link2 className="h-3.5 w-3.5 text-blue-500" />
                  {r.from_column} → {r.to_column} <span className="text-slate-400">({r.cardinality})</span>
                </span>
                <button onClick={() => removeRelationship(idx)} className="text-slate-400 hover:text-rose-500">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Semantic Measures */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 text-sm font-semibold">Semantic Measures</h2>
          <div className="mb-3 space-y-2 text-xs">
            <input
              value={measureName}
              onChange={(e) => setMeasureName(e.target.value)}
              placeholder="Measure name (e.g. Total Loan Balance)"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              value={measureExpr}
              onChange={(e) => setMeasureExpr(e.target.value)}
              placeholder="SQL expression (e.g. SUM(loan_balance))"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            />
            <button onClick={addMeasure} className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 py-1.5 font-semibold text-white">
              <Plus className="h-3.5 w-3.5" /> Add Measure
            </button>
          </div>
          <div className="space-y-1.5 text-xs">
            {(model?.measuresJson || []).map((m: any, idx: number) => (
              <div key={idx} className="flex items-center justify-between rounded border border-slate-100 px-2.5 py-1.5 dark:border-slate-800">
                <div>
                  <div className="font-semibold">{m.name}</div>
                  <div className="font-mono text-[10px] text-slate-400">{m.expression}</div>
                </div>
                <button onClick={() => testMeasure(m.name)} className="text-blue-600 hover:underline">
                  <Play className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          {queryResult && (
            <div className="mt-3 rounded bg-slate-50 p-2 text-xs dark:bg-slate-800">
              <div className="font-semibold">Result ({queryResult.execution_time_ms} ms):</div>
              <pre className="mt-1 overflow-x-auto text-[11px]">{JSON.stringify(queryResult.rows, null, 2)}</pre>
            </div>
          )}
        </div>

        {/* Row-Level & Column-Level Security */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
            <Shield className="h-4 w-4 text-emerald-600" /> Row & Column Security (RLS / CLS)
          </h2>
          <div className="mb-3 space-y-2 text-xs">
            <select
              value={rlsRole}
              onChange={(e) => setRlsRole(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="viewer">Role: viewer</option>
              <option value="analyst">Role: analyst</option>
              <option value="admin">Role: admin</option>
            </select>
            <div className="flex gap-1.5">
              <input
                value={rlsCol}
                onChange={(e) => setRlsCol(e.target.value)}
                placeholder="RLS Column (e.g. region)"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                value={rlsVal}
                onChange={(e) => setRlsVal(e.target.value)}
                placeholder="Value (e.g. North)"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <input
              value={clsCols}
              onChange={(e) => setClsCols(e.target.value)}
              placeholder="Hide columns (comma-separated, e.g. credit_score)"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
            />
            <button onClick={addRlsPolicy} className="w-full rounded-lg bg-emerald-600 py-1.5 font-semibold text-white">
              Add Security Policy
            </button>
          </div>
          <div className="space-y-1.5 text-[11px]">
            {(model?.rlsPoliciesJson || []).map((p: any, idx: number) => (
              <div key={idx} className="flex items-center justify-between rounded border border-slate-100 px-2.5 py-1.5 dark:border-slate-800">
                <div>
                  <span className="font-semibold uppercase text-emerald-700 dark:text-emerald-400">{p.role}</span>
                  {p.filter && <span> · {p.filter.column} = {p.filter.value}</span>}
                  {p.restrictedColumns?.length > 0 && <span> · Hide: {p.restrictedColumns.join(', ')}</span>}
                </div>
                <button
                  onClick={() => saveModel({ ...model, rlsPoliciesJson: model.rlsPoliciesJson.filter((_: any, i: number) => i !== idx) })}
                  className="text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
