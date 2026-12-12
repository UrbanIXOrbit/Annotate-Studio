'use client';

import React, { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Check, ChevronDown, Download, FileText, History, Image, LayoutDashboard, Pencil, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import Popover from '@/components/ui/Popover';
import { activeWorkspace, useCanvas, type Board } from '@/store/canvas';
import { promptDialog, confirmDialog } from '@/store/dialogs';
import { toast } from '@/store/toast';
import { openContextMenu } from '@/components/ui/ContextMenu';
import { boardBacklinks, linkedBoards } from '@/lib/board-links';
import { exportCanvasImage } from '@/lib/canvas-image-export';
import type { BoardSnapshot, CanvasTemplate } from '@/lib/canvas-extras';

const NO_BOARDS: Board[] = [];
import { cn } from '@/lib/utils';

/** Switch between canvases inside the current workspace. */
export default function BoardSwitcher() {
  const activeBoardId = useCanvas((state) => state.activeBoardId);
  const boardHistory = useCanvas((state) => state.boardHistory);
  const activeWorkspaceId = useCanvas((state) => state.activeWorkspaceId);
  const boards = useCanvas((state) => state.boards[state.activeWorkspaceId] ?? NO_BOARDS);
  const workspaceName = useCanvas((state) => activeWorkspace(state).name);
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const active = boards.find((board) => board.id === activeBoardId);
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  // Connections data is only shown in the popover, so compute it only while
  // open (reading other workspaces via getState) instead of rescanning every
  // workspace's resources on every render of the closed button.
  const backlinks = useMemo(
    () => (open ? boardBacklinks(useCanvas.getState().workspaces, { workspaceId: activeWorkspaceId, boardId: activeBoardId }) : []),
    [open, activeWorkspaceId, activeBoardId, resources],
  );
  const outgoing = useMemo(
    () => (open ? linkedBoards({ id: activeWorkspaceId, resources }, activeWorkspaceId) : []),
    [open, activeWorkspaceId, resources],
  );

  const linkOptions = useMemo(() => {
    if (!open) return [];
    const state = useCanvas.getState();
    const options: Array<{ label: string; workspaceId: string; boardId: string }> = [];
    for (const workspace of state.workspaces) {
      if (workspace.archived) continue;
      for (const board of state.boards[workspace.id] ?? []) {
        if (workspace.id === activeWorkspaceId && board.id === activeBoardId) continue;
        options.push({
          label: workspace.id === activeWorkspaceId ? board.name : `${workspace.name} / ${board.name}`,
          workspaceId: workspace.id,
          boardId: board.id,
        });
      }
    }
    return options;
  }, [open, activeWorkspaceId, activeBoardId, resources]);

  const create = async () => {
    setOpen(false);
    const name = await promptDialog({ title: 'New canvas', placeholder: 'e.g. Reading map', confirmLabel: 'Create' });
    if (name) useCanvas.getState().createBoard(name);
  };

  const rename = async (id: string, current: string) => {
    setOpen(false);
    const name = await promptDialog({ title: 'Rename canvas', initialValue: current, confirmLabel: 'Rename' });
    if (name) useCanvas.getState().renameBoard(id, name);
  };

  const remove = async (id: string, name: string) => {
    setOpen(false);
    const ok = await confirmDialog({
      title: `Delete “${name}”?`,
      message: 'The windows and connections on this canvas will be removed. Other canvases are unaffected.',
      confirmLabel: 'Delete canvas',
      danger: true,
    });
    if (ok) useCanvas.getState().deleteBoard(id);
  };

  // Only rendered inside the popover menus; reading them while open avoids
  // re-rendering the closed toolbar button whenever they change.
  const snapshots = open ? useCanvas.getState().snapshots : [];
  const templates = open ? useCanvas.getState().templates : [];
  const trash = open ? useCanvas.getState().trash : [];

  const saveSnapshot = async () => {
    setOpen(false);
    const name = await promptDialog({ title: 'Save canvas snapshot', placeholder: 'e.g. Before reorganisation', confirmLabel: 'Save' });
    if (name) useCanvas.getState().saveSnapshot(name);
  };

  const saveTemplate = async () => {
    setOpen(false);
    const name = await promptDialog({ title: 'Save canvas as template', placeholder: 'e.g. Reading map', confirmLabel: 'Save' });
    if (!name) return;
    const state = useCanvas.getState();
    const workspace = activeWorkspace(state);
    const template: CanvasTemplate = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: 'board',
      name,
      resources: workspace.resources,
      connectors: workspace.connectors,
      groups: workspace.groups,
      regions: workspace.regions,
      presentationStops: workspace.presentationStops,
      stacks: workspace.stacks,
      commentThreads: workspace.commentThreads,
    };
    state.saveTemplate(template);
  };

  const newFromTemplate = (template: CanvasTemplate) => {
    const state = useCanvas.getState();
    if (template.kind !== 'board') return;
    const name = `${template.name} copy`;
    const id = state.createBoard(name);
    const list = state.boards[state.activeWorkspaceId] ?? [];
    const board = list.find((item) => item.id === id);
    if (!board) return;
    state.replaceBoardContent(id, template.resources as never, template.connectors as never, template.groups as never, template.regions as never, template.presentationStops as never, template.stacks as never, template.commentThreads as never);
    setOpen(false);
  };

  const exportBoard = async () => {
    setOpen(false);
    const state = useCanvas.getState();
    const workspace = activeWorkspace(state);
    const board = (state.boards[state.activeWorkspaceId] ?? []).find((item) => item.id === state.activeBoardId);
    if (!board) return;
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');
      const path = await save({ defaultPath: `${board.name.replace(/[^a-z0-9-_ ]/gi, '') || 'canvas'}.json` });
      if (!path) return;
      await writeTextFile(path, JSON.stringify({ version: 1, ...board }, null, 2));
    } catch (reason) {
      toast.error('Could not export canvas', reason);
    }
  };

  const importBoard = async () => {
    setOpen(false);
    try {
      const { open: pick } = await import('@tauri-apps/plugin-dialog');
      const { readTextFile } = await import('@tauri-apps/plugin-fs');
      const path = await pick({ multiple: false, filters: [{ name: 'Canvas JSON', extensions: ['json'] }] });
      if (!path) return;
      const data = JSON.parse(await readTextFile(path)) as Record<string, unknown>;
      const name = typeof data.name === 'string' ? data.name : 'Imported canvas';
      const id = useCanvas.getState().createBoard(name);
      useCanvas.getState().replaceBoardContent(
        id,
        (Array.isArray(data.resources) ? data.resources : []) as never,
        (Array.isArray(data.connectors) ? data.connectors : []) as never,
        (Array.isArray(data.groups) ? data.groups : []) as never,
        (Array.isArray(data.regions) ? data.regions : []) as never,
        (Array.isArray(data.presentationStops) ? data.presentationStops : []) as never,
        (Array.isArray(data.stacks) ? data.stacks : []) as never,
        (Array.isArray(data.commentThreads) ? data.commentThreads : []) as never,
      );
    } catch (reason) {
      toast.error('Could not import canvas', reason);
    }
  };

  const addLink = (workspaceId: string, boardId: string, title: string) => {
    setOpen(false);
    useCanvas.getState().openResource(
      { type: 'board', title, boardId, boardWorkspaceId: workspaceId },
      { focusExisting: false },
    );
    useCanvas.getState().recordActivity('Placed a canvas link', []);
  };

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className="toolbar-btn board-switcher"
        onClick={() => setOpen((value) => !value)}
        title={`Canvases in ${workspaceName}`}
        aria-label="Canvases"
      >
        <LayoutDashboard size={14} />
        <span className="toolbar-label board-name">{active?.name ?? 'Canvas'}</span>
        <ChevronDown size={12} />
      </button>
      <Popover anchorRef={anchorRef} open={open} onClose={() => setOpen(false)} width={280}>
        <div className="menu">
          <div className="menu-heading">
            Canvases
            {boardHistory.length > 0 && (
              <button type="button" className="board-back" onClick={() => { useCanvas.getState().goBackBoard(); setOpen(false); }} title="Back to previous canvas" aria-label="Back to previous canvas">
                <ArrowLeft size={12} /> Back
              </button>
            )}
          </div>
          {boards.map((board) => (
            <div key={board.id} className={cn('menu-row', board.id === activeBoardId && 'menu-item-active')}>
              <button
                type="button"
                className="menu-item menu-row-main"
                onClick={() => { useCanvas.getState().switchBoard(board.id); setOpen(false); }}
              >
                <span className="menu-item-icon">{board.id === activeBoardId ? <Check size={13} /> : <LayoutDashboard size={13} />}</span>
                <span className="menu-item-label">{board.name}</span>
              </button>
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => useCanvas.getState().moveBoard(board.id, -1)} title="Move up" aria-label="Move canvas up">
                <ArrowUp size={12} />
              </button>
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => useCanvas.getState().moveBoard(board.id, 1)} title="Move down" aria-label="Move canvas down">
                <ArrowDown size={12} />
              </button>
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => void rename(board.id, board.name)} title="Rename canvas" aria-label="Rename canvas">
                <Pencil size={12} />
              </button>
              {boards.length > 1 && (
                <button type="button" className="icon-btn icon-btn-sm icon-btn-danger" onClick={() => void remove(board.id, board.name)} title="Delete canvas" aria-label="Delete canvas">
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          ))}
          <div className="menu-separator" />
          <button type="button" className="menu-item" onClick={() => void create()}>
            <span className="menu-item-icon"><Plus size={13} /></span>
            <span className="menu-item-label">New canvas</span>
          </button>
          <div className="menu-separator" />
          <button type="button" className="menu-item" onClick={() => void saveSnapshot()}>
            <span className="menu-item-icon"><History size={13} /></span>
            <span className="menu-item-label">Save snapshot…</span>
          </button>
          <button
            type="button"
            className="menu-item"
            disabled={snapshots.filter((item) => item.workspaceId === activeWorkspaceId).length === 0}
            onClick={(event) => {
              const entries = snapshots.filter((item) => item.workspaceId === activeWorkspaceId);
              openContextMenu(event, entries.map((item: BoardSnapshot) => ({
                label: `${item.name} · ${new Date(item.at).toLocaleString()}`,
                icon: <RotateCcw size={13} />,
                onSelect: () => useCanvas.getState().restoreSnapshot(item.id),
              })));
            }}
          >
            <span className="menu-item-icon"><RotateCcw size={13} /></span>
            <span className="menu-item-label">Restore snapshot…</span>
          </button>
          <button type="button" className="menu-item" onClick={() => void saveTemplate()}>
            <span className="menu-item-icon"><LayoutDashboard size={13} /></span>
            <span className="menu-item-label">Save as template…</span>
          </button>
          <button
            type="button"
            className="menu-item"
            disabled={!templates.some((item) => item.kind === 'board')}
            onClick={(event) => openContextMenu(event, templates.filter((item) => item.kind === 'board').map((item) => ({
              label: item.name,
              icon: <LayoutDashboard size={13} />,
              onSelect: () => newFromTemplate(item),
            })))}
          >
            <span className="menu-item-icon"><Plus size={13} /></span>
            <span className="menu-item-label">New from template…</span>
          </button>
          <button
            type="button"
            className="menu-item"
            disabled={trash.length === 0}
            onClick={(event) => openContextMenu(event, trash.map((item) => ({
              label: `Restore ${item.kind}: ${item.name}`,
              icon: <RotateCcw size={13} />,
              onSelect: () => useCanvas.getState().restoreTrash(item.id),
            })))}
          >
            <span className="menu-item-icon"><RotateCcw size={13} /></span>
            <span className="menu-item-label">Restore deleted…</span>
          </button>
          <button type="button" className="menu-item" onClick={() => { setOpen(false); void exportCanvasImage('pdf'); }}>
            <span className="menu-item-icon"><FileText size={13} /></span>
            <span className="menu-item-label">Export canvas (PDF)</span>
          </button>
          <button type="button" className="menu-item" onClick={() => { setOpen(false); void exportCanvasImage('png'); }}>
            <span className="menu-item-icon"><Image size={13} /></span>
            <span className="menu-item-label">Export canvas (PNG image)</span>
          </button>
          <button type="button" className="menu-item" onClick={() => { setOpen(false); void exportCanvasImage('svg'); }}>
            <span className="menu-item-icon"><Image size={13} /></span>
            <span className="menu-item-label">Export canvas (SVG image)</span>
          </button>
          <button type="button" className="menu-item" onClick={() => void exportBoard()}>
            <span className="menu-item-icon"><Download size={13} /></span>
            <span className="menu-item-label">Export canvas (JSON)</span>
          </button>
          <button type="button" className="menu-item" onClick={() => void importBoard()}>
            <span className="menu-item-icon"><Upload size={13} /></span>
            <span className="menu-item-label">Import canvas (JSON)</span>
          </button>
          <button
            type="button"
            className="menu-item"
            disabled={linkOptions.length === 0}
            onClick={(event) => openContextMenu(event, linkOptions.map((option) => ({
              label: option.label,
              icon: <LayoutDashboard size={13} />,
              onSelect: () => addLink(option.workspaceId, option.boardId, option.label),
            })))}
          >
            <span className="menu-item-icon"><LayoutDashboard size={13} /></span>
            <span className="menu-item-label">Place canvas link…</span>
          </button>
          {(backlinks.length > 0 || outgoing.length > 0) && (
            <>
              <div className="menu-separator" />
              <div className="menu-heading">Connections</div>
              {backlinks.length > 0 && (
                <div className="menu-note">Linked from {backlinks.length} workspace{backlinks.length === 1 ? '' : 's'}</div>
              )}
              {outgoing.map((ref) => (
                <button
                  key={`${ref.workspaceId}:${ref.boardId}`}
                  type="button"
                  className="menu-item"
                  onClick={() => { useCanvas.getState().switchBoard(ref.boardId, ref.workspaceId); setOpen(false); }}
                >
                  <span className="menu-item-icon"><ArrowUpRight size={13} /></span>
                  <span className="menu-item-label">Go to linked canvas</span>
                </button>
              ))}
            </>
          )}
        </div>
      </Popover>
    </>
  );
}
