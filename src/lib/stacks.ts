/** Sticky-note stacks: pure model, migration and fan-out geometry. */

import { clearOfOthers } from './placement.ts';

export interface StackBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CardStack {
  id: string;
  members: string[];
  collapsed: boolean;
  anchor: { x: number; y: number };
  /** Positions kept when the stack is fanned out, so restacking is exact. */
  saved: Record<string, { x: number; y: number }>;
}

export function migrateStacks(raw: unknown, makeId: () => string): CardStack[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const stacks: CardStack[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const data = entry as Record<string, unknown>;
    const members = Array.isArray(data.members) ? data.members.filter((id): id is string => typeof id === 'string') : [];
    if (members.length < 2) continue;
    const anchor = data.anchor && typeof data.anchor === 'object' ? data.anchor as Record<string, unknown> : {};
    const x = Number(anchor.x);
    const y = Number(anchor.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const id = typeof data.id === 'string' && data.id && !seen.has(data.id) ? data.id : makeId();
    seen.add(id);
    const saved: CardStack['saved'] = {};
    if (data.saved && typeof data.saved === 'object') {
      for (const [memberId, value] of Object.entries(data.saved as Record<string, unknown>)) {
        if (!value || typeof value !== 'object') continue;
        const point = value as Record<string, unknown>;
        if (typeof point.x === 'number' && typeof point.y === 'number' && Number.isFinite(point.x) && Number.isFinite(point.y)) {
          saved[memberId] = { x: point.x, y: point.y };
        }
      }
    }
    stacks.push({ id, members: [...new Set(members)], collapsed: data.collapsed !== false, anchor: { x, y }, saved });
  }
  return stacks;
}

export function overlaps(a: StackBox, b: StackBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** Cards in `ids` that overlap another card, grouped into stack candidates. */
export function overlapClusters(boxes: readonly StackBox[], ids: readonly string[]): string[][] {
  const wanted = new Set(ids);
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    return root;
  };
  for (const box of boxes) if (wanted.has(box.id) || boxes.some((other) => wanted.has(other.id) && overlaps(other, box))) parent.set(box.id, box.id);
  for (const id of ids) {
    const moved = byId.get(id);
    if (!moved) continue;
    for (const other of boxes) {
      if (other.id === id || !parent.has(other.id)) continue;
      if (overlaps(moved, other)) {
        const a = find(id);
        const b = find(other.id);
        if (a !== b) parent.set(a, b);
      }
    }
  }
  const groups = new Map<string, string[]>();
  for (const id of parent.keys()) {
    const root = find(id);
    groups.set(root, [...(groups.get(root) ?? []), id]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

/** Grid of fan positions around a stack anchor, pushed clear of other items. */
export function fanPositions(members: readonly StackBox[], anchor: { x: number; y: number }, others: readonly StackBox[], columns = 3, gap = 24): Record<string, { x: number; y: number }> {
  if (members.length === 0) return {};
  const width = Math.max(...members.map((box) => box.width));
  const height = Math.max(...members.map((box) => box.height));
  const spots: Record<string, { x: number; y: number }> = {};
  members.forEach((box, index) => {
    spots[box.id] = {
      x: Math.round(anchor.x + (index % columns) * (width + gap)),
      y: Math.round(anchor.y + Math.floor(index / columns) * (height + gap)),
    };
  });
  return clearOfOthers(spots, [...members], [...others]);
}

export function stackChip(anchor: { x: number; y: number }, count: number): { x: number; y: number; width: number; height: number } {
  return { x: anchor.x, y: anchor.y, width: Math.max(150, Math.min(240, 70 + String(count).length * 12)), height: 32 };
}
