'use client';

import React, { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Check, ChevronDown, LayoutDashboard, Pencil, Plus, Trash2 } from 'lucide-react';
import Popover from '@/components/ui/Popover';
import { activeWorkspace, useCanvas, type Board } from '@/store/canvas';
import { promptDialog, confirmDialog } from '@/store/dialogs';
import { openContextMenu } from '@/components/ui/ContextMenu';
import { boardBacklinks, linkedBoards } from '@/lib/board-links';

const NO_BOARDS: Board[] = [];
import { cn } from '@/lib/utils';

/** Switch between canvases inside the current workspace. */
export default function BoardSwitcher() {
  const allBoards = useCanvas((state) => state.boards);
  const activeBoardId = useCanvas((state) => state.activeBoardId);
  const boardHistory = useCanvas((state) => state.boardHistory);
  const workspaces = useCanvas((state) => state.workspaces);
  const activeWorkspaceId = useCanvas((state) => state.activeWorkspaceId);
  const boards = useMemo(() => allBoards[activeWorkspaceId] ?? NO_BOARDS, [allBoards, activeWorkspaceId]);
  const workspaceName = useCanvas((state) => activeWorkspace(state).name);
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const active = boards.find((board) => board.id === activeBoardId);
  const backlinks = boardBacklinks(workspaces, { workspaceId: activeWorkspaceId, boardId: activeBoardId });
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const outgoing = useMemo(
    () => linkedBoards({ id: activeWorkspaceId, resources }, activeWorkspaceId),
    [activeWorkspaceId, resources],
  );

  const linkOptions = useMemo(() => {
    const options: Array<{ label: string; workspaceId: string; boardId: string }> = [];
    for (const workspace of workspaces) {
      if (workspace.archived) continue;
      for (const board of allBoards[workspace.id] ?? []) {
        if (workspace.id === activeWorkspaceId && board.id === activeBoardId) continue;
        options.push({
          label: workspace.id === activeWorkspaceId ? board.name : `${workspace.name} / ${board.name}`,
          workspaceId: workspace.id,
          boardId: board.id,
        });
      }
    }
    return options;
  }, [workspaces, allBoards, activeWorkspaceId, activeBoardId]);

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
