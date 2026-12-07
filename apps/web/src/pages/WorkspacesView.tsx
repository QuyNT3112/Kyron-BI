import React, { useEffect, useState } from 'react';
import { FolderPlus, Copy, Archive, Trash2, CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAppStore } from '../store/appStore';

export const WorkspacesView: React.FC = () => {
  const { activeProjectId, setActiveProjectId, setProjects, setWorkspaces } = useAppStore();
  const [wsList, setWsList] = useState<any[]>([]);
  const [projList, setProjList] = useState<any[]>([]);
  const [newWsName, setNewWsName] = useState('');
  const [newProjName, setNewProjName] = useState('');
  const [selectedWsId, setSelectedWsId] = useState('');

  const load = async () => {
    const [w, p] = await Promise.all([api.get('/workspaces'), api.get('/projects')]);
    setWsList(w.data);
    setProjList(p.data);
    setWorkspaces(w.data);
    setProjects(p.data);
    if (!selectedWsId && w.data[0]) setSelectedWsId(w.data[0].id);
  };

  useEffect(() => {
    load();
  }, []);

  const createWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    await api.post('/workspaces', { name: newWsName, isShared: true });
    setNewWsName('');
    load();
  };

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim() || !selectedWsId) return;
    const { data } = await api.post('/projects', { name: newProjName, workspaceId: selectedWsId });
    setActiveProjectId(data.id);
    setNewProjName('');
    load();
  };

  const duplicateProject = async (id: string) => {
    await api.post(`/projects/${id}/duplicate`);
    load();
  };

  const archiveProject = async (id: string, isArchived: boolean) => {
    await api.patch(`/projects/${id}`, { isArchived: !isArchived });
    load();
  };

  const deleteProject = async (id: string) => {
    await api.delete(`/projects/${id}`);
    load();
  };

  return (
    <div className="space-y-6 p-6">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white">Workspaces & Projects</h1>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 text-sm font-semibold">Workspaces</h2>
          <form onSubmit={createWorkspace} className="mb-4 flex gap-2">
            <input
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="New workspace name..."
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <button type="submit" className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white">
              Create
            </button>
          </form>
          <div className="space-y-2">
            {wsList.map((w) => (
              <div
                key={w.id}
                onClick={() => setSelectedWsId(w.id)}
                className={`cursor-pointer rounded-lg border px-3 py-2 text-xs ${
                  selectedWsId === w.id ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/30' : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="font-semibold">{w.name}</div>
                <div className="text-[10px] text-slate-400">{w.isShared ? 'Shared Workspace' : 'Personal Workspace'}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <FolderPlus className="h-4 w-4 text-blue-600" /> Projects
          </h2>
          <form onSubmit={createProject} className="mb-4 flex gap-2">
            <input
              value={newProjName}
              onChange={(e) => setNewProjName(e.target.value)}
              placeholder="New project name..."
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <button type="submit" className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white">
              Add Project
            </button>
          </form>

          <div className="space-y-2">
            {projList.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
              >
                <button onClick={() => setActiveProjectId(p.id)} className="flex items-center gap-2 text-left">
                  <CheckCircle2 className={`h-4 w-4 ${activeProjectId === p.id ? 'text-blue-600' : 'text-slate-300'}`} />
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      {p.name} {p.isArchived && <span className="text-[10px] text-amber-500">(Archived)</span>}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1">
                  <button onClick={() => duplicateProject(p.id)} title="Duplicate" className="p-1 text-slate-400 hover:text-blue-600">
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button onClick={() => archiveProject(p.id, p.isArchived)} title="Archive" className="p-1 text-slate-400 hover:text-amber-600">
                    <Archive className="h-3.5 w-3.5" />
                  </button>
                  <button onClick={() => deleteProject(p.id)} title="Delete" className="p-1 text-slate-400 hover:text-rose-600">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
