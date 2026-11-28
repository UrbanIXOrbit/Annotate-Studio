/** Pure helpers for board links, previews and backlinks. */

export interface BoardRef {
  workspaceId: string;
  boardId: string;
}

export interface BoardData {
  id: string;
  name: string;
  resources: Array<{ id: string; x: number; y: number; width: number; height: number }>;
  connectors: Array<{ from: string; to: string }>;
}

/** Boards whose board-link windows point at the given target. */
export function boardBacklinks<T extends { id: string; resources: Array<{ type: string; boardId?: string; boardWorkspaceId?: string }> }>(
  workspaces: T[],
  target: BoardRef,
): string[] {
  const result = new Set<string>();
  for (const workspace of workspaces) {
    for (const resource of workspace.resources) {
      if (resource.type !== 'board' || resource.boardId !== target.boardId) continue;
      if ((resource.boardWorkspaceId ?? workspace.id) !== target.workspaceId) continue;
      result.add(workspace.id);
    }
  }
  return [...result];
}

/** Which boards does a workspace's canvas link to? */
export function linkedBoards<T extends { id: string; resources: Array<{ type: string; boardId?: string; boardWorkspaceId?: string }> }>(
  workspace: T,
  currentWorkspaceId: string,
): BoardRef[] {
  const result = new Map<string, BoardRef>();
  for (const resource of workspace.resources) {
    if (resource.type !== 'board' || !resource.boardId) continue;
    const ref = {
      workspaceId: resource.boardWorkspaceId ?? currentWorkspaceId,
      boardId: resource.boardId,
    };
    result.set(`${ref.workspaceId}:${ref.boardId}`, ref);
  }
  return [...result.values()];
}

export interface PreviewNode {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Normalised geometry for a small thumbnail of a board. */
export function boardPreview(board: BoardData | undefined, size = 120): { nodes: PreviewNode[]; lines: Array<{ x1: number; y1: number; x2: number; y2: number }> } {
  if (!board || board.resources.length === 0) return { nodes: [], lines: [] };
  const minX = Math.min(...board.resources.map((r) => r.x));
  const minY = Math.min(...board.resources.map((r) => r.y));
  const maxX = Math.max(...board.resources.map((r) => r.x + r.width));
  const maxY = Math.max(...board.resources.map((r) => r.y + r.height));
  const scale = Math.min(1, size / Math.max(1, maxX - minX, maxY - minY));
  const byId = new Map(board.resources.map((r) => [r.id, r]));
  const project = (x: number, y: number) => ({ x: (x - minX) * scale, y: (y - minY) * scale });
  return {
    nodes: board.resources.map((r) => {
      const point = project(r.x, r.y);
      return { x: point.x, y: point.y, width: Math.max(2, r.width * scale), height: Math.max(2, r.height * scale) };
    }),
    lines: board.connectors.flatMap((edge) => {
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      if (!from || !to) return [];
      const a = project(from.x + from.width / 2, from.y + from.height / 2);
      const b = project(to.x + to.width / 2, to.y + to.height / 2);
      return [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y }];
    }),
  };
}
