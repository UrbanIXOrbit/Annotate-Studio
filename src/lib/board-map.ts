/** Pure model for the workspace board map: nodes are boards, edges are board links. */

import { linkedBoards, type BoardRef } from './board-links.ts';

export interface BoardMapNode extends BoardRef {
  id: string;
  name: string;
  workspaceName: string;
  items: number;
}

export interface BoardMapEdge {
  from: string;
  to: string;
}

export interface BoardMap {
  nodes: BoardMapNode[];
  edges: BoardMapEdge[];
  isolated: string[];
}

interface MapWorkspace {
  id: string;
  name: string;
  archived?: boolean;
  resources: Array<{ type: string; boardId?: string; boardWorkspaceId?: string }>;
}

interface MapBoard {
  id: string;
  name: string;
  resources: Array<{ type: string; boardId?: string; boardWorkspaceId?: string }>;
}

/** Build the graph from saved boards, using live resources for the active board. */
export function buildBoardMap(
  workspaces: readonly MapWorkspace[],
  boards: Record<string, readonly MapBoard[]>,
  active: { workspaceId: string; boardId: string; resources: MapWorkspace['resources'] },
): BoardMap {
  const nodes: BoardMapNode[] = [];
  const sourceOf = new Map<string, MapWorkspace['resources']>();
  for (const workspace of workspaces) {
    if (workspace.archived) continue;
    for (const board of boards[workspace.id] ?? []) {
      const id = `${workspace.id}:${board.id}`;
      const live = workspace.id === active.workspaceId && board.id === active.boardId;
      const resources = live ? active.resources : board.resources;
      nodes.push({
        id,
        workspaceId: workspace.id,
        boardId: board.id,
        name: board.name,
        workspaceName: workspace.name,
        items: resources.length,
      });
      sourceOf.set(id, resources);
    }
  }
  const known = new Set(nodes.map((node) => node.id));
  const seen = new Set<string>();
  const edges: BoardMapEdge[] = [];
  for (const [from, resources] of sourceOf) {
    for (const target of linkedBoards({ id: from.split(':')[0], resources }, from.split(':')[0])) {
      const to = `${target.workspaceId}:${target.boardId}`;
      if (!known.has(to) || from === to) continue;
      const key = `${from}>${to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ from, to });
    }
  }
  const linked = new Set(edges.flatMap((edge) => [edge.from, edge.to]));
  return { nodes, edges, isolated: nodes.filter((node) => !linked.has(node.id)).map((node) => node.id) };
}
