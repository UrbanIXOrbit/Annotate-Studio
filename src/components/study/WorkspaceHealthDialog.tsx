'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileWarning, Layers, RefreshCw } from 'lucide-react';
import Dialog from '@/components/ui/Dialog';
import { pathExists } from '@/lib/tauri-commands';
import { isExternalPath } from '@/lib/utils';
import { registerExternalResources } from '@/lib/workspace-actions';
import { useCanvas } from '@/store/canvas';
import { useWorkspaceScopes, workspaceFileReferences } from '@/store/workspace-scopes';
import { toast } from '@/store/toast';

export default function WorkspaceHealthDialog() {
  const [open, setOpen] = useState(false);
  const activeWorkspaceId = useCanvas((state) => state.activeWorkspaceId);
  const workspaces = useCanvas((state) => state.workspaces);
  const scopes = useWorkspaceScopes((state) => state.scopes);
  const workspace = workspaces.find((item) => item.id === activeWorkspaceId);
  const scope = scopes[activeWorkspaceId];
  const [missing, setMissing] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('annotate:show-workspace-health', show);
    return () => window.removeEventListener('annotate:show-workspace-health', show);
  }, []);

  const canvasPaths = useMemo(
    () => [...new Set(workspace?.resources.map((resource) => resource.filePath).filter((path): path is string => !!path) ?? [])],
    [workspace],
  );
  const externalPaths = useMemo(
    () => [...new Set([...(scope?.externalFiles ?? []), ...canvasPaths.filter(isExternalPath)])],
    [scope?.externalFiles, canvasPaths],
  );
  const unregistered = canvasPaths.filter((path) => !(scope?.files ?? []).includes(path));
  const shared = canvasPaths.filter((path) => {
    const scoped = workspaceFileReferences(scopes, path);
    const canvas = workspaces
      .filter((item) => item.resources.some((resource) => resource.filePath === path || resource.source?.filePath === path))
      .map((item) => item.id);
    return [...new Set([...scoped, ...canvas])].some((id) => id !== activeWorkspaceId);
  });

  const check = async () => {
    setChecking(true);
    try {
      const results = await Promise.all(externalPaths.map(async (path) => ({ path, exists: await pathExists(path).catch(() => false) })));
      setMissing(results.filter((entry) => !entry.exists).map((entry) => entry.path));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (open) void check();
    // The check is intentionally refreshed only when this dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeWorkspaceId]);

  const repair = async () => {
    try {
      await registerExternalResources();
      await check();
      toast.success('Workspace references repaired');
    } catch (error) {
      toast.error('Could not repair workspace references', error);
    }
  };

  const issueCount = missing.length + unregistered.length;
  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title={`Workspace health${workspace ? ` — ${workspace.name}` : ''}`}
      width={620}
      footer={<button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>Done</button>}
    >
      <p className="muted">Checks references only. It never moves, copies, or deletes your files.</p>
      {issueCount === 0 ? (
        <div className="cw-state" style={{ minHeight: 120 }}>
          <CheckCircle2 size={25} />
          <strong>No reference problems found</strong>
          <span className="muted">{shared.length > 0 ? `${shared.length} file${shared.length === 1 ? '' : 's'} are shared with another workspace.` : 'This workspace is self-contained.'}</span>
        </div>
      ) : (
        <div className="settings-card" style={{ marginTop: 12 }}>
          <div className="path-row"><strong><AlertTriangle size={15} /> {issueCount} item{issueCount === 1 ? '' : 's'} need attention</strong></div>
          {missing.length > 0 && <p className="muted"><FileWarning size={14} /> {missing.length} external file{missing.length === 1 ? '' : 's'} could not be found. Use “Find missing files” in Data & backup to relink them.</p>}
          {unregistered.length > 0 && <p className="muted"><Layers size={14} /> {unregistered.length} canvas file reference{unregistered.length === 1 ? '' : 's'} are not in this workspace library yet.</p>}
        </div>
      )}
      <div className="dialog-footer" style={{ margin: '16px -20px -20px' }}>
        <button type="button" className="btn btn-ghost" onClick={() => void check()} disabled={checking}>
          <RefreshCw size={14} className={checking ? 'spin' : undefined} /> Check again
        </button>
        {unregistered.length > 0 && <button type="button" className="btn btn-secondary" onClick={() => void repair()}>Register canvas files</button>}
      </div>
    </Dialog>
  );
}
