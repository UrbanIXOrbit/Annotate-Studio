/** Named, typed rectangles mapped onto the infinite canvas. Pure model + geometry. */

export const FOLD_MODES = ['chip', 'reclaim', 'paper'] as const;
export type FoldMode = (typeof FOLD_MODES)[number];
export interface FoldSnapshot {
  mode: FoldMode;
  axis?: 'x' | 'y';
  /** Original positions of items moved when the region was folded. */
  moves: Record<string, { x: number; y: number }>;
  /** Items that belonged to the region before folding; packed items are not hidden. */
  members: string[];
}
export interface FoldSnapshot {
  mode: FoldMode;
  axis?: 'x' | 'y';
  /** Original positions of items moved when the region was folded. */
  moves: Record<string, { x: number; y: number }>;
  /** Items that belonged to the region before folding; packed items are not hidden. */
  members: string[];
}

/** Legacy fixed types are migrated to user-named categories on load. */
const LEGACY_TYPES: Record<string, { label: string; color: string }> = {
  concept: { label: 'Main idea', color: '#2563eb' },
  categories: { label: 'Types', color: '#7c3aed' },
  evidence: { label: 'Evidence', color: '#16a34a' },
  question: { label: 'Questions', color: '#d97706' },
  note: { label: 'Notes', color: '#64748b' },
};

const CATEGORY_COLORS = ['#2563eb', '#7c3aed', '#16a34a', '#d97706', '#dc2626', '#0891b2', '#db2777', '#ca8a04'];

/** Stable colour for a category name, so the same name always looks the same. */
export function categoryColor(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return CATEGORY_COLORS[hash % CATEGORY_COLORS.length];
}

export interface Region {
  id: string;
  title: string;
  /** Optional user-named category; empty means uncategorised. */
  category?: string;
  /** Overrides the category colour for this region. */
  color?: string;
  note?: string;
  rect: { x: number; y: number; width: number; height: number };
  /** Manual drags stay inside the rectangle. */
  contain: boolean;
  /** Growing a region instead of clamping when a card reaches the edge. */
  autoGrow: boolean;
  /** Folded regions hide their contents, like a collapsed group. */
  folded: boolean;
  /** How a fold treats the freed area. */
  foldMode: FoldMode;
  /** Positions saved so expanding restores the board exactly. */
  foldSnapshot?: FoldSnapshot;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

export function regionColor(region: { category?: string; color?: string }): string {
  if (region.color && /^#[0-9a-fA-F]{6}$/.test(region.color)) return region.color;
  return region.category ? categoryColor(region.category) : CATEGORY_COLORS[0];
}

/** Validate persisted regions; malformed rectangles are dropped. */
export function migrateRegions(raw: unknown, makeId: () => string): Region[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  const result: Region[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const data = entry as Record<string, unknown>;
    const rect = data.rect && typeof data.rect === 'object' ? data.rect as Record<string, unknown> : {};
    const x = Number(rect.x);
    const y = Number(rect.y);
    const width = Number(rect.width);
    const height = Number(rect.height);
    if (![x, y, width, height].every((value) => Number.isFinite(value)) || width < 40 || height < 40) continue;
    const id = typeof data.id === 'string' && data.id && !ids.has(data.id) ? data.id : makeId();
    ids.add(id);
    const legacy = typeof data.type === 'string' ? LEGACY_TYPES[data.type] : undefined;
    const category = typeof data.category === 'string' && data.category.trim()
      ? data.category.trim().slice(0, 60)
      : legacy?.label;
    const color = typeof data.color === 'string' && HEX.test(data.color) ? data.color : legacy?.color;
    result.push({
      id,
      title: typeof data.title === 'string' && data.title.trim() ? data.title.trim().slice(0, 80) : 'Untitled region',
      ...(category ? { category } : {}),
      ...(color ? { color } : {}),
      note: typeof data.note === 'string' && data.note.trim() ? data.note.trim().slice(0, 500) : undefined,
      rect: { x, y, width, height },
      contain: data.contain !== false,
      autoGrow: data.autoGrow === true,
      folded: data.folded === true,
      foldMode: FOLD_MODES.includes(data.foldMode as FoldMode) ? data.foldMode as FoldMode : 'chip',
      ...(data.foldSnapshot && typeof data.foldSnapshot === 'object'
        ? {
            foldSnapshot: {
              mode: FOLD_MODES.includes((data.foldSnapshot as FoldSnapshot).mode) ? (data.foldSnapshot as FoldSnapshot).mode : 'chip',
              axis: (data.foldSnapshot as FoldSnapshot).axis === 'y' ? 'y' : (data.foldSnapshot as FoldSnapshot).axis === 'x' ? 'x' : undefined,
              moves: (data.foldSnapshot as FoldSnapshot).moves && typeof (data.foldSnapshot as FoldSnapshot).moves === 'object'
                ? (data.foldSnapshot as FoldSnapshot).moves : {},
              members: Array.isArray((data.foldSnapshot as FoldSnapshot).members)
                ? (data.foldSnapshot as FoldSnapshot).members.filter((id): id is string => typeof id === 'string') : [],
            },
          }
        : {}),
    });
  }
  return result;
}

export interface RegionBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function centerOfBox(box: RegionBox): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export function boxInside(box: RegionBox, rect: Region['rect'], margin = 0): boolean {
  const center = centerOfBox(box);
  return center.x >= rect.x - margin && center.x <= rect.x + rect.width + margin
    && center.y >= rect.y - margin && center.y <= rect.y + rect.height + margin;
}

/** Regions containing the item, smallest first. The first entry is the primary region. */
export function regionsForBox(regions: readonly Region[], box: RegionBox): Region[] {
  return regions
    .filter((region) => !region.folded && boxInside(box, region.rect))
    .sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height);
}

export function itemsInRegion(region: Region, boxes: readonly RegionBox[]): string[] {
  return boxes.filter((box) => boxInside(box, region.rect)).map((box) => box.id);
}

/**
 * Membership shown while folded. Items pulled into the freed area by reclaim
 * or paper fold are not children — only the IDs captured at fold time are.
 */
export function regionMembers(region: Region, boxes: readonly RegionBox[]): string[] {
  if (!region.folded || !region.foldSnapshot) return itemsInRegion(region, boxes);
  const moved = new Set(Object.keys(region.foldSnapshot.moves));
  const members = new Set(region.foldSnapshot.members);
  return boxes.filter((box) => members.has(box.id) && !moved.has(box.id)).map((box) => box.id);
}

function overlaps(a: Region['rect'], b: Region['rect']): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export interface ResolvedMove {
  position: { x: number; y: number };
  /** A grown region when autoGrow won; otherwise null. */
  grown?: { id: string; rect: Region['rect'] };
}

/**
 * Apply containment for a manual move. Items outside a containing region are
 * untouched; a containing region clamps the move, or grows to include it when
 * autoGrow is on and the grown rectangle would not overlap a neighbour.
 */
export function resolveMove(regions: readonly Region[], box: RegionBox, target: { x: number; y: number }, padding = 12): ResolvedMove {
  const primary = regionsForBox(regions, box)[0];
  if (!primary || (!primary.contain && !primary.autoGrow)) return { position: target };
  const rect = primary.rect;
  const inside = (x: number, y: number) =>
    x >= rect.x + padding && x + box.width <= rect.x + rect.width - padding
    && y >= rect.y + padding && y + box.height <= rect.y + rect.height - padding;
  if (inside(target.x, target.y)) return { position: target };

  if (primary.autoGrow) {
    const grown = {
      x: Math.min(rect.x, target.x - padding),
      y: Math.min(rect.y, target.y - padding),
      width: Math.max(rect.x + rect.width, target.x + box.width + padding) - Math.min(rect.x, target.x - padding),
      height: Math.max(rect.y + rect.height, target.y + box.height + padding) - Math.min(rect.y, target.y - padding),
    };
    const clashes = regions.some((other) => other.id !== primary.id && overlaps(grown, other.rect));
    if (!clashes) return { position: target, grown: { id: primary.id, rect: grown } };
  }
  if (!primary.contain) return { position: target };

  const maxX = rect.x + rect.width - box.width - padding;
  const maxY = rect.y + rect.height - box.height - padding;
  return {
    position: {
      x: maxX < rect.x + padding ? rect.x + (rect.width - box.width) / 2 : Math.min(Math.max(target.x, rect.x + padding), maxX),
      y: maxY < rect.y + padding ? rect.y + (rect.height - box.height) / 2 : Math.min(Math.max(target.y, rect.y + padding), maxY),
    },
  };
}

/** Expand a region to enclose its current items, with padding and no neighbour overlap. */
export function growToFit(region: Region, boxes: readonly RegionBox[], regions: readonly Region[], padding = 24): Region['rect'] | null {
  const members = itemsInRegion(region, boxes);
  if (members.length === 0) return region.rect;
  const chosen = boxes.filter((box) => members.includes(box.id));
  const grown = {
    x: Math.min(...chosen.map((box) => box.x)) - padding,
    y: Math.min(...chosen.map((box) => box.y)) - padding,
    width: Math.max(...chosen.map((box) => box.x + box.width)) - Math.min(...chosen.map((box) => box.x)) + padding * 2,
    height: Math.max(...chosen.map((box) => box.y + box.height)) - Math.min(...chosen.map((box) => box.y)) + padding * 2,
  };
  if (regions.some((other) => other.id !== region.id && overlaps(grown, other.rect))) return null;
  return grown;
}


/** The rectangle a folded region occupies on screen and on the minimap. */
export function regionDisplayRect(region: Region): Region['rect'] {
  if (!region.folded) return region.rect;
  if (region.foldMode === 'paper') {
    const axis = region.foldSnapshot?.axis ?? (region.rect.width >= region.rect.height ? 'x' : 'y');
    return axis === 'x'
      ? { x: region.rect.x, y: region.rect.y, width: 14, height: region.rect.height }
      : { x: region.rect.x, y: region.rect.y, width: region.rect.width, height: 14 };
  }
  return { x: region.rect.x, y: region.rect.y, width: Math.min(260, Math.max(140, region.rect.width)), height: 30 };
}
