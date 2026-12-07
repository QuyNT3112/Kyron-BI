import React, { useCallback, useEffect, useState } from 'react';
import GridLayout, { WidthProvider } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import {
  Plus,
  Save,
  Maximize2,
  Minimize2,
  Star,
  FilterX,
  MessageSquare,
  Trash2,
  Landmark,
  Bookmark,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAppStore } from '../store/appStore';
import { EChartRenderer } from '../components/charts/EChartRenderer';

const ReactGridLayout = WidthProvider(GridLayout);

const CHART_TYPES = [
  { id: 'kpi', label: 'KPI Card' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'bar', label: 'Column / Bar' },
  { id: 'horizontal_bar', label: 'Horizontal Bar' },
  { id: 'stacked_bar', label: 'Stacked Bar' },
  { id: 'line', label: 'Line Chart' },
  { id: 'area', label: 'Area Chart' },
  { id: 'pie', label: 'Pie Chart' },
  { id: 'donut', label: 'Donut Chart' },
  { id: 'waterfall', label: 'Waterfall Chart' },
  { id: 'histogram', label: 'Histogram' },
  { id: 'boxplot', label: 'Box Plot' },
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'bubble', label: 'Bubble Chart' },
  { id: 'treemap', label: 'Treemap' },
  { id: 'funnel', label: 'Funnel' },
  { id: 'gauge', label: 'Gauge' },
  { id: 'scatter', label: 'Scatter Plot' },
  { id: 'table', label: 'Data Table (AG Grid)' },
  { id: 'matrix', label: 'Matrix / Pivot Table' },
];

export const DashboardStudioView: React.FC = () => {
  const { activeProjectId, activeDashboardId, setActiveDashboardId, datasets } = useAppStore();
  const [dashboards, setDashboards] = useState<any[]>([]);
  const [currentDash, setCurrentDash] = useState<any>(null);
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [visualData, setVisualData] = useState<Record<string, { rows: any[]; loading: boolean; error?: string }>>({});
  const [crossFilters, setCrossFilters] = useState<Record<string, any>>({});
  const [fullScreen, setFullScreen] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<any[]>([]);
  const [newComment, setNewComment] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  // Add Visual form state
  const [newTitle, setNewTitle] = useState('Revenue by Dimension');
  const [newType, setNewType] = useState('bar');
  const [newDsId, setNewDsId] = useState(datasets[0]?.id || '');
  const [newDim, setNewDim] = useState('');
  const [newMet, setNewMet] = useState('');
  const [newAgg, setNewAgg] = useState('SUM');
  const [selectedVisualId, setSelectedVisualId] = useState<string | null>(null);
  const [bankingTemplates, setBankingTemplates] = useState<any[]>([]);
  const [selectedTplId, setSelectedTplId] = useState('bank_executive_performance');

  useEffect(() => {
    api.get('/datasets/banking/templates').then((r) => setBankingTemplates(r.data.templates || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (!newDsId && datasets[0]) setNewDsId(datasets[0].id);
  }, [datasets]);

  const loadDashboards = async () => {
    const { data } = await api.get('/dashboards', { params: activeProjectId ? { projectId: activeProjectId } : {} });
    setDashboards(data);
    if (activeDashboardId) {
      const found = data.find((d: any) => d.id === activeDashboardId);
      if (found) setCurrentDash(found);
      else if (data[0]) setCurrentDash(data[0]);
    } else if (data[0]) {
      setCurrentDash(data[0]);
      setActiveDashboardId(data[0].id);
    }
  };

  useEffect(() => {
    loadDashboards();
  }, [activeProjectId, activeDashboardId]);

  const activePage = currentDash?.specJson?.pages?.[activePageIdx] || { id: 'page_1', name: 'Overview', visuals: [], filters: [] };

  const executeVisualQuery = useCallback(
    async (visual: any, filtersMap: Record<string, any>) => {
      const dsId = visual.dataset_id || datasets[0]?.id;
      if (!dsId) return;
      const dsObj = datasets.find((d) => d.id === dsId || d.biDatasetId === dsId);
      const tableAlias = (dsObj?.name || visual.table_name || 'tbl').replace(/[^a-zA-Z0-9_]/g, '_');

      setVisualData((prev) => ({ ...prev, [visual.id]: { rows: prev[visual.id]?.rows || [], loading: true } }));

      const whereParts: string[] = [];
      for (const [col, val] of Object.entries(filtersMap)) {
        if (val !== undefined && val !== null && val !== '') {
          const safeCol = col.replace(/[^a-zA-Z0-9_]/g, '_');
          const safeVal = String(val).replace(/'/g, "''");
          whereParts.push(`"${safeCol}" = '${safeVal}'`);
        }
      }
      const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';

      let sql = '';
      const agg = visual.aggregation || 'SUM';
      const met = visual.metric;
      const dim = visual.dimension;
      const lim = visual.limit || 50;

      if (visual.type === 'kpi' && met) {
        sql = `SELECT ${agg}("${met}") AS metric_value FROM "${tableAlias}" ${whereSql}`;
      } else if (visual.type === 'table') {
        const cols = visual.columns?.length ? visual.columns.map((c: string) => `"${c}"`).join(', ') : '*';
        sql = `SELECT ${cols} FROM "${tableAlias}" ${whereSql} LIMIT ${lim}`;
      } else if (dim && met) {
        sql = `SELECT "${dim}", ${agg}("${met}") AS "${met}" FROM "${tableAlias}" ${whereSql} GROUP BY "${dim}" ORDER BY "${met}" DESC LIMIT ${lim}`;
      } else {
        sql = `SELECT * FROM "${tableAlias}" ${whereSql} LIMIT 25`;
      }

      try {
        const { data } = await api.post('/bi/query/sql', {
          sql,
          datasets: { [tableAlias]: dsId },
          projectId: activeProjectId,
        });
        setVisualData((prev) => ({ ...prev, [visual.id]: { rows: data.rows || [], loading: false } }));
      } catch (err: any) {
        setVisualData((prev) => ({
          ...prev,
          [visual.id]: { rows: [], loading: false, error: err?.response?.data?.detail || 'Query failed' },
        }));
      }
    },
    [datasets, activeProjectId],
  );

  useEffect(() => {
    if (!activePage?.visuals?.length) return;
    activePage.visuals.forEach((v: any) => executeVisualQuery(v, crossFilters));
  }, [currentDash?.id, activePageIdx, crossFilters, activePage?.visuals?.length]);

  const createNewDashboard = async () => {
    if (!activeProjectId) return;
    const { data } = await api.post('/dashboards', {
      title: `Dashboard ${dashboards.length + 1}`,
      projectId: activeProjectId,
      specJson: { pages: [{ id: 'page_1', name: 'Overview', visuals: [], filters: [] }] },
    });
    setActiveDashboardId(data.id);
    setCurrentDash(data);
    loadDashboards();
  };

  const loadBankingExecutiveTemplate = async (templateId = selectedTplId) => {
    if (!activeProjectId) return;
    await api.post('/datasets/banking/seed', { projectId: activeProjectId });
    const { data: tplRes } = await api.get('/datasets/banking/templates');
    const execTpl = (tplRes.templates || []).find((t: any) => t.id === templateId) || tplRes.templates[0];
    const { data: dash } = await api.post('/dashboards', {
      title: `${execTpl.name} (Synthetic)`,
      description: execTpl.description,
      projectId: activeProjectId,
      specJson: { pages: [{ id: 'page_1', name: execTpl.name, visuals: execTpl.visuals || [], filters: [] }] },
    });
    const { data: dsList } = await api.get('/datasets', { params: { projectId: activeProjectId } });
    useAppStore.getState().setDatasets(dsList);
    setActiveDashboardId(dash.id);
    setCurrentDash(dash);
    loadDashboards();
    setStatus(`Loaded '${execTpl.name}' template with synthetic banking data.`);
  };

  const saveCurrentDashboard = async (updatedDash = currentDash) => {
    if (!updatedDash) return;
    const { data } = await api.patch(`/dashboards/${updatedDash.id}`, {
      title: updatedDash.title,
      specJson: updatedDash.specJson,
      isFavorite: updatedDash.isFavorite,
      bookmarksJson: updatedDash.bookmarksJson,
    });
    setCurrentDash(data);
    setStatus(`Saved v${data.version} to PostgreSQL.`);
  };

  const addVisual = () => {
    if (!currentDash || !newDsId) return;
    const ds = datasets.find((d) => d.id === newDsId);
    const cols = ds?.schemaJson?.columns || [];
    const dimCol = newDim || cols.find((c: any) => c.role === 'dimension')?.name || cols[0]?.name;
    const metCol = newMet || cols.find((c: any) => c.role === 'measure')?.name || cols[1]?.name || cols[0]?.name;

    const visual = {
      id: `v_${Date.now()}`,
      type: newType,
      title: newTitle || `${metCol} by ${dimCol}`,
      dataset_id: newDsId,
      table_name: ds?.name,
      dimension: dimCol,
      metric: metCol,
      aggregation: newAgg,
      layout: { x: 0, y: Infinity, w: newType === 'kpi' ? 3 : 6, h: newType === 'kpi' ? 2 : 4 },
    };

    const nextSpec = { ...currentDash.specJson };
    nextSpec.pages[activePageIdx].visuals = [...nextSpec.pages[activePageIdx].visuals, visual];
    const updated = { ...currentDash, specJson: nextSpec };
    setCurrentDash(updated);
    executeVisualQuery(visual, crossFilters);
  };

  const removeVisual = (vid: string) => {
    if (!currentDash) return;
    const nextSpec = { ...currentDash.specJson };
    nextSpec.pages[activePageIdx].visuals = nextSpec.pages[activePageIdx].visuals.filter((v: any) => v.id !== vid);
    setCurrentDash({ ...currentDash, specJson: nextSpec });
  };

  const addPage = () => {
    if (!currentDash) return;
    const nextSpec = { ...currentDash.specJson };
    const idx = nextSpec.pages.length + 1;
    nextSpec.pages.push({ id: `page_${idx}`, name: `Page ${idx}`, visuals: [], filters: [] });
    setCurrentDash({ ...currentDash, specJson: nextSpec });
    setActivePageIdx(nextSpec.pages.length - 1);
  };

  const onLayoutChange = (layout: any[]) => {
    if (!currentDash) return;
    const nextSpec = { ...currentDash.specJson };
    nextSpec.pages[activePageIdx].visuals = nextSpec.pages[activePageIdx].visuals.map((v: any) => {
      const l = layout.find((item) => item.i === v.id);
      return l ? { ...v, layout: { x: l.x, y: l.y, w: l.w, h: l.h } } : v;
    });
    setCurrentDash({ ...currentDash, specJson: nextSpec });
  };

  const loadComments = async (dashId: string) => {
    const { data } = await api.get(`/dashboards/${dashId}/comments`);
    setComments(data);
  };

  const postComment = async () => {
    if (!currentDash || !newComment.trim()) return;
    await api.post(`/dashboards/${currentDash.id}/comments`, { content: newComment });
    setNewComment('');
    loadComments(currentDash.id);
  };

  const selectedDsCols = datasets.find((d) => d.id === newDsId)?.schemaJson?.columns || [];

  return (
    <div className={`flex h-full flex-col ${fullScreen ? 'fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950' : ''}`}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <select
            value={currentDash?.id || ''}
            onChange={(e) => setActiveDashboardId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
          >
            {dashboards.map((d) => (
              <option key={d.id} value={d.id}>{d.title}</option>
            ))}
          </select>
          <button onClick={createNewDashboard} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium dark:border-slate-700">
            + New
          </button>
          <select
            value={selectedTplId}
            onChange={(e) => setSelectedTplId(e.target.value)}
            className="rounded-lg border border-emerald-300 bg-white px-2 py-1.5 text-xs dark:border-emerald-800 dark:bg-slate-800"
          >
            {(bankingTemplates.length ? bankingTemplates : [{ id: 'bank_executive_performance', name: 'Bank Executive Performance' }]).map((t: any) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <button onClick={() => loadBankingExecutiveTemplate(selectedTplId)} className="flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Landmark className="h-3.5 w-3.5" /> Load Template
          </button>
        </div>

        <div className="flex items-center gap-2">
          {Object.keys(crossFilters).length > 0 && (
            <button onClick={() => setCrossFilters({})} className="flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1.5 text-xs font-semibold text-amber-800">
              <FilterX className="h-3.5 w-3.5" /> Reset Filters ({Object.keys(crossFilters).length})
            </button>
          )}
          {currentDash && (
            <>
              <button
                onClick={() => saveCurrentDashboard({ ...currentDash, isFavorite: !currentDash.isFavorite })}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Favorite"
              >
                <Star className={`h-4 w-4 ${currentDash.isFavorite ? 'fill-amber-400 text-amber-400' : ''}`} />
              </button>
              <button
                onClick={() => {
                  const bm = { name: `Bookmark ${(currentDash.bookmarksJson?.length || 0) + 1}`, filters: crossFilters };
                  saveCurrentDashboard({ ...currentDash, bookmarksJson: [...(currentDash.bookmarksJson || []), bm] });
                }}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Save Filter Bookmark"
              >
                <Bookmark className="h-4 w-4" />
              </button>
              <button
                onClick={() => {
                  setShowComments(!showComments);
                  if (!showComments) loadComments(currentDash.id);
                }}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Comments"
              >
                <MessageSquare className="h-4 w-4" />
              </button>
              <button
                onClick={() => setFullScreen(!fullScreen)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Presentation Mode"
              >
                {fullScreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button
                onClick={() => saveCurrentDashboard()}
                className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Save className="h-3.5 w-3.5" /> Save
              </button>
            </>
          )}
        </div>
      </div>

      {status && <div className="bg-blue-50 px-4 py-1.5 text-xs text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">{status}</div>}

      <div className="flex flex-1 overflow-hidden">
        {/* Visual Builder Panel (hidden in presentation mode) */}
        {!fullScreen && currentDash && (
          <div className="w-64 flex-shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Add Visual</h3>
            <div className="space-y-2.5 text-xs">
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Visual title"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800"
              />
              <select value={newType} onChange={(e) => setNewType(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
                {CHART_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
              <select value={newDsId} onChange={(e) => setNewDsId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
                <option value="">-- Dataset --</option>
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
              {newType !== 'kpi' && newType !== 'table' && (
                <select value={newDim} onChange={(e) => setNewDim(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
                  <option value="">-- Dimension --</option>
                  {selectedDsCols.map((c: any) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              )}
              {newType !== 'table' && (
                <>
                  <select value={newMet} onChange={(e) => setNewMet(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
                    <option value="">-- Metric --</option>
                    {selectedDsCols.map((c: any) => (
                      <option key={c.name} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                  <select value={newAgg} onChange={(e) => setNewAgg(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
                    <option value="SUM">SUM</option>
                    <option value="AVG">AVG</option>
                    <option value="COUNT">COUNT</option>
                    <option value="MAX">MAX</option>
                    <option value="MIN">MIN</option>
                  </select>
                </>
              )}
              <button onClick={addVisual} className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-2 font-semibold text-white dark:bg-blue-600">
                <Plus className="h-3.5 w-3.5" /> Add to Canvas
              </button>
            </div>

            {selectedVisualId && (() => {
              const sel = (activePage.visuals || []).find((x: any) => x.id === selectedVisualId);
              if (!sel) return null;
              const patchVisual = (patch: any) => {
                const nextSpec = { ...currentDash.specJson };
                nextSpec.pages[activePageIdx].visuals = nextSpec.pages[activePageIdx].visuals.map((v: any) =>
                  v.id === sel.id ? { ...v, ...patch } : v,
                );
                setCurrentDash({ ...currentDash, specJson: nextSpec });
              };
              return (
                <div className="mt-5 space-y-2 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
                  <div className="flex items-center justify-between font-bold uppercase tracking-wider text-slate-500">
                    <span>Properties</span>
                    <button onClick={() => setSelectedVisualId(null)} className="text-[10px] text-blue-600">Done</button>
                  </div>
                  <input
                    value={sel.title || ''}
                    onChange={(e) => patchVisual({ title: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <select
                    value={sel.type}
                    onChange={(e) => patchVisual({ type: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-800"
                  >
                    {CHART_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                  <div className="flex items-center justify-between">
                    <span>Primary Color</span>
                    <input
                      type="color"
                      value={sel.color || '#2563eb'}
                      onChange={(e) => patchVisual({ color: e.target.value })}
                      className="h-6 w-10 cursor-pointer rounded border-0 bg-transparent"
                    />
                  </div>
                  <input
                    type="number"
                    placeholder="Target / Reference line"
                    value={sel.referenceLine ?? ''}
                    onChange={(e) => patchVisual({ referenceLine: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={sel.showLegend !== false} onChange={(e) => patchVisual({ showLegend: e.target.checked })} />
                    Show Legend
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={!!sel.showLabels} onChange={(e) => patchVisual({ showLabels: e.target.checked })} />
                    Show Data Labels
                  </label>
                </div>
              );
            })()}
          </div>
        )}

        {/* Canvas */}
        <div className="flex flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
          <div className="flex-1 overflow-y-auto p-4">
            {!currentDash ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <p className="mb-3 text-sm text-slate-500">No dashboard selected. Create a new dashboard or load the Banking Template.</p>
                <button onClick={() => loadBankingExecutiveTemplate()} className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
                  Load Bank Executive Dashboard
                </button>
              </div>
            ) : (
              <ReactGridLayout
                className="layout"
                cols={12}
                rowHeight={65}
                isDraggable={!fullScreen}
                isResizable={!fullScreen}
                onLayoutChange={onLayoutChange}
                draggableHandle=".drag-handle"
              >
                {(activePage.visuals || []).map((v: any) => {
                  const dataState = visualData[v.id] || { rows: [], loading: false };
                  return (
                    <div
                      key={v.id}
                      data-grid={{ x: v.layout?.x ?? 0, y: v.layout?.y ?? 0, w: v.layout?.w ?? 6, h: v.layout?.h ?? 4 }}
                      className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div
                        onClick={() => setSelectedVisualId(v.id)}
                        className="drag-handle flex cursor-move items-center justify-between border-b border-slate-100 px-3 py-2 dark:border-slate-800"
                      >
                        <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">{v.title}</span>
                        {!fullScreen && (
                          <button onClick={() => removeVisual(v.id)} className="text-slate-400 hover:text-rose-500">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex-1 overflow-hidden p-2">
                        <EChartRenderer
                          visual={v}
                          rows={dataState.rows}
                          loading={dataState.loading}
                          error={dataState.error}
                          onCrossFilter={(dim, val) => setCrossFilters((prev) => ({ ...prev, [dim]: val }))}
                        />
                      </div>
                    </div>
                  );
                })}
              </ReactGridLayout>
            )}
          </div>

          {/* Multi-page tabs */}
          {currentDash && (
            <div className="flex items-center gap-1 border-t border-slate-200 bg-white px-4 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
              {(currentDash.specJson?.pages || []).map((p: any, idx: number) => (
                <button
                  key={p.id}
                  onClick={() => setActivePageIdx(idx)}
                  className={`rounded px-3 py-1 font-medium ${
                    idx === activePageIdx
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {p.name}
                </button>
              ))}
              {!fullScreen && (
                <button onClick={addPage} className="rounded px-2 py-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
                  + Page
                </button>
              )}
            </div>
          )}
        </div>

        {/* Comments Drawer */}
        {showComments && currentDash && (
          <div className="flex w-72 flex-col border-l border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-3 text-xs font-bold uppercase text-slate-500">Collaboration Comments</h3>
            <div className="flex-1 space-y-2 overflow-y-auto text-xs">
              {comments.map((c) => (
                <div key={c.id} className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">{c.userName}</div>
                  <div className="mt-0.5 text-slate-600 dark:text-slate-300">{c.content}</div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-1.5">
              <input
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Add annotation..."
                className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <button onClick={postComment} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white">
                Send
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
