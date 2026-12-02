/** Pure planners for the two ways a folded region can reclaim canvas space. */

import type { Region, RegionBox } from './regions.ts';

export interface FoldPlan {
  /** New positions for items that move, keyed by item id. */
  moves: Record<string, { x: number; y: number }>;
  axis?: 'x' | 'y';
}

export function boxesOverlap(a: RegionBox, b: RegionBox, margin = 4): boolean {
  return a.x < b.x + b.width + margin && a.x + a.width + margin > b.x
    && a.y < b.y + b.height + margin && a.y + a.height + margin > b.y;
}

function clearOf(box: RegionBox, occupied: readonly RegionBox[], regions: readonly Region[]): boolean {
  return !occupied.some((other) => boxesOverlap(box, other))
    && !regions.some((region) => {
      const r = region.rect;
      return box.x < r.x + r.width && box.x + box.width > r.x && box.y < r.y + r.height && box.y + box.height > r.y;
    });
}

/**
 * Paper fold: items on the trailing side slide toward the region by its
 * width (x fold) or height (y fold). Items whose destination is taken stay put.
 */
export function planPaperFold(
  region: Region,
  boxes: readonly RegionBox[],
  others: readonly RegionBox[],
  regions: readonly Region[],
  gap = 12,
): FoldPlan {
  const planForAxis = (axis: 'x' | 'y'): FoldPlan => {
    const shift = axis === 'x' ? region.rect.width + gap : region.rect.height + gap;
    const edge = axis === 'x' ? region.rect.x + region.rect.width : region.rect.y + region.rect.height;
    const trailing = others.filter((box) =>
      (axis === 'x' ? box.x + box.width / 2 > edge : box.y + box.height / 2 > edge));
    const stationary = others.filter((box) => !trailing.includes(box));
    const occupied = [...stationary, ...regions.filter((r) => r.id !== region.id).map((r) => ({
      id: r.id, ...r.rect,
    }))];
    const accepted: RegionBox[] = [];
    const moves: FoldPlan['moves'] = {};
    for (const box of [...trailing].sort((a, b) =>
      (axis === 'x' ? a.x - b.x : a.y - b.y))) {
      const target = axis === 'x' ? { ...box, x: box.x - shift } : { ...box, y: box.y - shift };
      if (!clearOf(target, [...occupied, ...accepted], [])) continue;
      accepted.push(target);
      moves[box.id] = { x: target.x, y: target.y };
    }
    return { moves, axis };
  };
  const horizontal = planForAxis('x');
  const vertical = planForAxis('y');
  return Object.keys(vertical.moves).length > Object.keys(horizontal.moves).length ? vertical : horizontal;
}

/**
 * Smart reclaim: pack nearby items into the vacated rectangle, leaving
 * everything else where it is. Items that do not fit stay put.
 */
export function planSmartReclaim(
  region: Region,
  others: readonly RegionBox[],
  regions: readonly Region[],
  padding = 24,
  gap = 12,
  limit = 12,
): FoldPlan {
  const { x, y, width, height } = region.rect;
  const candidates = others
    .filter((box) => box.width <= width - padding * 2 && box.height <= height - padding * 2)
    .sort((a, b) => {
      const distance = (box: RegionBox) => Math.hypot(
        box.x + box.width / 2 - (x + width / 2),
        box.y + box.height / 2 - (y + height / 2),
      );
      return distance(a) - distance(b);
    });
  const stationary = others.filter((box) => !candidates.includes(box));
  const occupied = [...stationary, ...regions.filter((r) => r.id !== region.id).map((r) => ({ id: r.id, ...r.rect }))];
  const accepted: RegionBox[] = [];
  const moves: FoldPlan['moves'] = {};
  let cursorX = x + padding;
  let cursorY = y + padding;
  let rowHeight = 0;
  for (const box of candidates) {
    if (Object.keys(moves).length >= limit) break;
    if (cursorX + box.width > x + width - padding) {
      cursorX = x + padding;
      cursorY += rowHeight + gap;
      rowHeight = 0;
    }
    if (cursorY + box.height > y + height - padding) break;
    const target: RegionBox = { ...box, x: Math.round(cursorX), y: Math.round(cursorY) };
    if (!clearOf(target, [...occupied, ...accepted], [])) {
      cursorX += box.width + gap;
      rowHeight = Math.max(rowHeight, box.height);
      continue;
    }
    accepted.push(target);
    moves[box.id] = { x: target.x, y: target.y };
    cursorX += box.width + gap;
    rowHeight = Math.max(rowHeight, box.height);
  }
  return { moves };
}
