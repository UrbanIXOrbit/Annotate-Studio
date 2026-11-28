'use client';

import React, { useRef, useState } from 'react';
import { Archive, ArchiveRestore, Check, ChevronDown, Layers, MoreHorizontal, Plus, Settings2, ShieldCheck, Trash2 } from 'lucide-react';
import Popover from '@/components/ui/Popover';
import { openContextMenu } from '@/components/ui/ContextMenu';
import { WorkspaceIconView } from './WorkspaceIcon';
import WorkspaceDialog from './WorkspaceDialog';
import { useCanvas, type Workspace } from '@/store/canvas';
import { useWorkspaceScopes } from '@/store/workspace-scopes';
import { useLibrary } from '@/store/library';
import { confirmDialog, promptDialog } from '@/store/dialogs';
import { cn } from '@/lib/utils';
import { workspaceColor } from '@/lib/workspace-meta';

function Marker({ workspace, size = 13 }: { workspace: Workspace; size?: number }) {
  return (
    <span className="workspace-marker" style={{ background: workspaceColor(workspace) }} aria-hidden>
      <WorkspaceIconView id={workspace.icon} size={size} />
    </span>
  );
}

export default function WorkspaceSwitcher() {
  const workspaces = useCanvas((state) => state.workspaces);
  const activeId = useCanvas((state) => state.activeWorkspaceId);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Workspace | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0];
  const live = workspaces.filter((workspace) => !workspace.archived);
  const archived = workspaces.filter((workspace) => workspace.archived);

  const create = async (copyFiles = false) => {
    setOpen(false);
    const name = await promptDialog({ title: 'New workspace', placeholder: 'e.g. Organic Chemistry', confirmLabel: 'Create', validate: (value) => value.trim().length <= 80 ? null : 'Use 80 characters or fewer.' });
    if (!name) return;
    const sourceFiles = copyFiles ? useLibrary.getState().files.map((file) => file.path) : [];
    const idBefore = useCanvas.getState().activeWorkspaceId;
    useCanvas.getState().createWorkspace(name);
    const id = useCanvas.getState().activeWorkspaceId;
    if (copyFiles && id !== idBefore) {
      const scopes = useWorkspaceScopes.getState();
      const source = scopes.get(idBefore);
      scopes.set(id, {
        seeded: true,
        files: [...sourceFiles],
        // These are references to the user's originals, never copies. The
        // library needs this list to display and re-open external files.
        externalFiles: [...source.externalFiles],
        fileMeta: { ...source.fileMeta },
        collections: [...source.collections],
        recentFiles: { ...source.recentFiles },
        books: { ...source.books },
      });
    }
  };

  const rename = async (id: string, current: string) => {
    setOpen(false);
    const name = await promptDialog({ title: 'Rename workspace', initialValue: current, confirmLabel: 'Rename', validate: (value) => value.trim().length <= 80 ? null : 'Use 80 characters or fewer.' });
    if (name) useCanvas.getState().renameWorkspace(id, name);
  };

  const archive = async (id: string, name: string, count: number) => {
    setOpen(false);
    const ok = await confirmDialog({
      title: `Archive “${name}”?`,
      message:
        count > 0
          ? `Its ${count} window${count > 1 ? 's' : ''} and library references are kept. It leaves the switcher and cannot be opened until restored.`
          : 'This empty workspace will be hidden. You can restore it at any time.',
      confirmLabel: 'Archive workspace',
    });
    if (ok) useCanvas.getState().archiveWorkspace(id);
  };

  const restore = (id: string) => {
    useCanvas.getState().unarchiveWorkspace(id);
  };

  const remove = async (id: string, name: string, count: number) => {
    setOpen(false);
    const ok = await confirmDialog({
      title: `Permanently delete “${name}”?`,
      message:
        count > 0
          ? `Its ${count} window${count > 1 ? 's' : ''} and workspace settings will be removed. This cannot be undone. Your files stay on disk.`
          : 'This workspace and its settings will be removed. This cannot be undone.',
      confirmLabel: 'Delete permanently',
      danger: true,
    });
    if (ok) useCanvas.getState().deleteWorkspace(id);
  };

  const openHealth = () => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent('annotate:show-workspace-health'));
  };

  return (
    <>
      <button ref={anchorRef} type="button" className="toolbar-btn workspace-btn" onClick={() => setOpen((v) => !v)} title="Workspaces" aria-label="Workspaces">
        {active ? <Marker workspace={active} /> : <Layers size={14} />}
        <span className="workspace-name">{active?.name ?? 'Workspace'}</span>
        <ChevronDown size={13} />
      </button>
      <Popover anchorRef={anchorRef} open={open} onClose={() => setOpen(false)} width={300}>
        <div className="menu">
          <div className="menu-heading">Workspaces</div>
          <div className="workspace-list">
          {live.map((workspace) => {
            const isActive = workspace.id === activeId;
            return (
              <div key={workspace.id} className={cn('menu-row', isActive && 'menu-item-active')}>
                <button
                  type="button"
                  className="menu-item menu-row-main"
                  onClick={() => {
                    useCanvas.getState().switchWorkspace(workspace.id);
                    setOpen(false);
                  }}
                >
                  <span className="menu-item-icon">{isActive ? <Check size={13} /> : <Marker workspace={workspace} />}</span>
                  <span className="menu-item-label">
                    {workspace.name}
                    <small>
                      {workspace.description || `${workspace.resources.length} window${workspace.resources.length === 1 ? '' : 's'}`}
                    </small>
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  title="Workspace actions" aria-label="Workspace actions"
                  onClick={(event) => openContextMenu(event, [
                    {
                      label: 'Workspace settings…',
                      icon: <Settings2 size={13} />,
                      onSelect: () => { setOpen(false); setEditing(workspace); },
                    },
                    ...(live.length > 1 ? [{
                      label: 'Archive',
                      icon: <Archive size={13} />,
                      onSelect: () => void archive(workspace.id, workspace.name, workspace.resources.length),
                    }] : []),
                  ])}
                >
                  <MoreHorizontal size={14} />
                </button>
              </div>
            );
          })}
          </div>
          <div className="menu-separator" />
          <button type="button" className="menu-item" onClick={() => void create(false)}>
            <span className="menu-item-icon"><Plus size={13} /></span>
            <span className="menu-item-label">{live.length === 1 ? 'Create your first workspace' : 'New workspace'}</span>
          </button>
          <button type="button" className="menu-item" onClick={() => void create(true)} title="Create a workspace with copies of this workspace's library references" aria-label="Create a workspace with copies of this workspace's library references">
            <span className="menu-item-icon"><Layers size={13} /></span>
            <span className="menu-item-label">New workspace with current files</span>
          </button>
          <button type="button" className="menu-item" onClick={openHealth}>
            <span className="menu-item-icon"><ShieldCheck size={13} /></span>
            <span className="menu-item-label">Workspace health…</span>
          </button>
          {archived.length > 0 && (
            <>
              <div className="menu-separator" />
              <button type="button" className="menu-item" onClick={() => setShowArchived((value) => !value)}>
                <span className="menu-item-icon"><Archive size={13} /></span>
                <span className="menu-item-label">Archived ({archived.length})</span>
                <ChevronDown size={12} className={cn(!showArchived && 'rotated-left')} />
              </button>
              {showArchived && (
              <div className="workspace-list workspace-list-archived">
              {archived.map((workspace) => (
                <div key={workspace.id} className="menu-row">
                  <span className="menu-item menu-row-main archived-row">
                    <span className="menu-item-icon"><Marker workspace={workspace} /></span>
                    <span className="menu-item-label">{workspace.name}</span>
                  </span>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    title="Archived workspace actions" aria-label="Archived workspace actions"
                    onClick={(event) => openContextMenu(event, [
                      {
                        label: 'Restore workspace',
                        icon: <ArchiveRestore size={13} />,
                        onSelect: () => { setOpen(false); restore(workspace.id); },
                      },
                      {
                        label: 'Delete permanently',
                        icon: <Trash2 size={13} />,
                        danger: true,
                        onSelect: () => void remove(workspace.id, workspace.name, workspace.resources.length),
                      },
                    ])}
                  >
                    <MoreHorizontal size={14} />
                  </button>
                </div>
              ))}
              </div>
              )}
            </>
          )}
        </div>
      </Popover>
      {editing && <WorkspaceDialog workspace={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
