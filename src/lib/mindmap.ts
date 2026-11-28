/**
 * Pure helpers for mind maps built from the app's existing cards and
 * connectors. No store access, no side effects — easy to reason about and test.
 */

export type MapSide = 'n' | 'e' | 's' | 'w';

export interface MapBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MapEdge {
  from: string;
  to: string;
  fromSide: MapSide;
  toSide: MapSide;
}

export type MapDirection = 'right' | 'down' | 'radial';

const GAP = 40;
const OPPOSITE: Record<MapSide, MapSide> = { n: 's', s: 'n', e: 'w', w: 'e' };

/** Pick sensible attachment sides from the two boxes' centres. */
export function autoSides(from: MapBox, to: MapBox): { fromSide: MapSide; toSide: MapSide } {
  const dx = to.x + to.width / 2 - (from.x + from.width / 2);
  const dy = to.y + to.height / 2 - (from.y + from.height / 2);
  const fromSide: MapSide = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'e' : 'w') : (dy >= 0 ? 's' : 'n');
  return { fromSide, toSide: OPPOSITE[fromSide] };
}

export function parentOf(edges: MapEdge[], id: string): string | null {
  const edge = edges.find((item) => item.to === id);
  return edge?.from ?? null;
}

export function childrenOf(edges: MapEdge[], id: string): string[] {
  return edges.filter((item) => item.from === id).map((item) => item.to);
}

/** All descendants of a node, in breadth-first order. */
export function descendants(edges: MapEdge[], id: string): string[] {
  const result: string[] = [];
  const queue = childrenOf(edges, id);
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (result.includes(current)) continue;
    result.push(current);
    queue.push(...childrenOf(edges, current));
  }
  return result;
}

/** The root nodes of every tree in the given set of edges. */
export function rootsOf(edges: MapEdge[], ids: Set<string>): string[] {
  return [...ids].filter((id) => !edges.some((edge) => edge.to === id && ids.has(edge.from)));
}

export interface MindmapLayout {
  id: string;
  x: number;
  y: number;
}

/**
 * Tidy tree layout: each depth gets a column (or row), siblings are spaced
 * evenly, and parents are centred over their children.
 */
export function layoutTree(
  boxes: MapBox[],
  edges: MapEdge[],
  rootIds: string[],
  direction: MapDirection,
): MindmapLayout[] {
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const nodeWidth = Math.max(160, ...boxes.map((box) => box.width));
  const nodeHeight = Math.max(60, ...boxes.map((box) => box.height));
  const result = new Map<string, MindmapLayout>();
  let row = 0;

  const visit = (id: string, depth: number): number => {
    const box = byId.get(id);
    if (!box) return row;
    const kids = childrenOf(edges, id).filter((child) => byId.has(child));
    let y = row;
    if (kids.length > 0) {
      const childRows = kids.map((child) => visit(child, depth + 1));
      y = (childRows[0] + childRows[childRows.length - 1]) / 2;
    } else {
      row += 1;
    }
    const lane = direction === 'right' ? depth * (nodeWidth + GAP * 2) : depth * (nodeHeight + GAP * 2);
    const cross = y * (direction === 'right' ? nodeHeight + GAP : nodeWidth + GAP);
    result.set(id, {
      id,
      x: direction === 'right' ? lane : cross,
      y: direction === 'right' ? cross : lane,
    });
    return y;
  };

  for (const root of rootIds) visit(root, 0);
  return [...result.values()];
}

/** Radial layout: each depth becomes a ring around the root. */
export function layoutRadial(boxes: MapBox[], edges: MapEdge[], rootId: string): MindmapLayout[] {
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const root = byId.get(rootId);
  if (!root) return [];
  const levels: string[][] = [[rootId]];
  const seen = new Set([rootId]);
  let current = [rootId];
  while (current.length > 0) {
    const next: string[] = [];
    for (const id of current) {
      for (const child of childrenOf(edges, id)) {
        if (!seen.has(child) && byId.has(child)) {
          seen.add(child);
          next.push(child);
        }
      }
    }
    if (next.length > 0) levels.push(next);
    current = next;
  }
  const radiusStep = Math.max(220, ...boxes.map((box) => Math.max(box.width, box.height))) + GAP * 2;
  const center = { x: root.x + root.width / 2, y: root.y + root.height / 2 };
  const result: MindmapLayout[] = [];
  levels.forEach((level, depth) => {
    if (depth === 0) {
      result.push({ id: rootId, x: center.x - root.width / 2, y: center.y - root.height / 2 });
      return;
    }
    const radius = radiusStep * depth;
    level.forEach((id, index) => {
      const box = byId.get(id)!;
      const angle = (index / level.length) * Math.PI * 2 - Math.PI / 2;
      result.push({
        id,
        x: center.x + Math.cos(angle) * radius - box.width / 2,
        y: center.y + Math.sin(angle) * radius - box.height / 2,
      });
    });
  });
  return result;
}

/** Position a new child relative to its parent for a natural growth direction. */
export function childPosition(parent: MapBox, siblingCount: number): { x: number; y: number } {
  return {
    x: parent.x + parent.width + GAP * 3,
    y: parent.y + siblingCount * (parent.height + GAP),
  };
}
