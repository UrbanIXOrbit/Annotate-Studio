/**
 * Pure helpers for intent-based canvas layout. Only the connector graph is
 * needed here — no store or UI imports — so clustering is unit-testable.
 */

export type LayoutEdge = { from: string; to: string };

/**
 * Connected components of the undirected connector graph over `ids`.
 * Edges with an end outside `ids` are ignored. Components keep first-seen
 * order and are sorted largest first, then by their earliest member index,
 * so the layout is stable across renders.
 */
export function connectedClusters(ids: readonly string[], edges: readonly LayoutEdge[]): string[][] {
  const wanted = new Set(ids);
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let current = id;
    while (parent.get(current) !== root) {
      const next = parent.get(current)!;
      parent.set(current, root);
      current = next;
    }
    return root;
  };
  for (const id of ids) parent.set(id, id);

  for (const edge of edges) {
    if (!wanted.has(edge.from) || !wanted.has(edge.to) || edge.from === edge.to) continue;
    const a = find(edge.from);
    const b = find(edge.to);
    if (a !== b) parent.set(a, b);
  }

  const order = new Map(ids.map((id, index) => [id, index]));
  const buckets = new Map<string, string[]>();
  for (const id of ids) {
    const root = find(id);
    buckets.set(root, [...(buckets.get(root) ?? []), id]);
  }
  return [...buckets.values()].sort((a, b) =>
    b.length - a.length || Math.min(...a.map((id) => order.get(id)!)) - Math.min(...b.map((id) => order.get(id)!)),
  );
}

/** Column positions for clusters, matching the existing group-by-property layout. */
export function clusterPositions(
  clusters: readonly (readonly string[])[],
  origin: { x: number; y: number },
  columnWidth = 380,
  rowHeight = 240,
  inset = 80,
): Record<string, { x: number; y: number }> {
  const positions: Record<string, { x: number; y: number }> = {};
  clusters.forEach((cluster, column) => cluster.forEach((id, row) => {
    positions[id] = {
      x: Math.round(origin.x + inset + column * columnWidth),
      y: Math.round(origin.y + inset + row * rowHeight),
    };
  }));
  return positions;
}
