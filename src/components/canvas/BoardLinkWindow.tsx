'use client';

import React, { memo, useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { activeWorkspace, useCanvas, type Board } from '@/store/canvas';
import { boardBacklinks, boardPreview } from '@/lib/board-links';

const NO_BOARDS: Board[] = [];

/** A link to another canvas, with a preview and backlinks. */
function BoardLinkWindow({ id }: { id: string }) {
  const boardLink = useCanvas((state) => activeWorkspace(state).resources.find((resource) => resource.id === id));
  const currentWorkspaceId = useCanvas((state) => state.activeWorkspaceId);
  const activeBoardId = useCanvas((state) => state.activeBoardId);
  const targetWorkspaceId = boardLink?.boardWorkspaceId ?? currentWorkspaceId;
  const targetId = boardLink?.boardId ?? '';
  const boards = useCanvas((state) => state.boards[targetWorkspaceId] ?? NO_BOARDS);
  const target = boards.find((board) => board.id === targetId);

  const preview = useMemo(() => boardPreview(target, 130), [target]);
  // Only the backlink *count* and the target workspace's name are displayed,
  // so subscribe to those primitives instead of every workspace object —
  // otherwise any pan/zoom anywhere re-renders every board-link window.
  const backlinkCount = useCanvas((state) =>
    boardBacklinks(state.workspaces, { workspaceId: targetWorkspaceId, boardId: targetId }).length,
  );
  const workspaceName = useCanvas(
    (state) => state.workspaces.find((workspace) => workspace.id === targetWorkspaceId)?.name ?? targetWorkspaceId,
  );

  if (!boardLink) return null;

  return (
    <div className="board-link-body">
      {target && preview.nodes.length > 0 && (
        <svg className="board-link-preview" viewBox="0 0 130 130" width="130" height="130" aria-hidden>
          {preview.lines.map((line, index) => (
            <line key={index} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} stroke="var(--border-strong)" strokeWidth="1" />
          ))}
          {preview.nodes.map((node, index) => (
            <rect key={index} x={node.x} y={node.y} width={node.width} height={node.height} rx="2" fill="var(--primary-soft)" stroke="var(--primary)" strokeWidth="0.7" />
          ))}
        </svg>
      )}
      <div className="board-link-icon"><ArrowUpRight size={20} /></div>
      <strong>{target?.name ?? 'Canvas no longer exists'}</strong>
      <span className="muted">{workspaceName}{target ? ` · ${target.resources.length} item${target.resources.length === 1 ? '' : 's'}` : ''}</span>
      {backlinkCount > 0 && (
        <span className="muted">Linked from {backlinkCount} workspace{backlinkCount === 1 ? '' : 's'}</span>
      )}
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={!target || (targetWorkspaceId === currentWorkspaceId && activeBoardId === targetId)}
        onClick={() => target && useCanvas.getState().switchBoard(targetId, targetWorkspaceId)}
      >
        {targetWorkspaceId === currentWorkspaceId && activeBoardId === targetId ? 'Current canvas' : 'Open canvas'}
      </button>
    </div>
  );
}

export default memo(BoardLinkWindow);
