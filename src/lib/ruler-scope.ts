/** Cross-axis scoping helpers for the linked minimap rulers. */
export interface ScopeBox {
  id?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Items whose centre lies within `tolerance` of `value` on `axis`. */
export function itemsNearAxis(boxes: ScopeBox[], axis: 'x' | 'y', value: number, tolerance: number): ScopeBox[] {
  return boxes.filter((box) => {
    const center = axis === 'x' ? box.x + box.width / 2 : box.y + box.height / 2;
    return Math.abs(center - value) <= tolerance;
  });
}

/** Bounding interval of items on one axis, with optional padding. */
export function axisInterval(boxes: ScopeBox[], axis: 'x' | 'y', pad: number): { start: number; size: number } | null {
  if (boxes.length === 0) return null;
  const startValue = axis === 'x' ? 'x' : 'y';
  const sizeValue = axis === 'x' ? 'width' : 'height';
  const start = Math.min(...boxes.map((box) => box[startValue])) - pad;
  const end = Math.max(...boxes.map((box) => box[startValue] + box[sizeValue])) + pad;
  return { start, size: Math.max(120, end - start) };
}

/** Centre of an item set on the opposite axis. */
export function crossAxisCenter(boxes: ScopeBox[], axis: 'x' | 'y'): number | null {
  if (boxes.length === 0) return null;
  const start = axis === 'x' ? 'x' : 'y';
  const size = axis === 'x' ? 'width' : 'height';
  const min = Math.min(...boxes.map((box) => box[start]));
  const max = Math.max(...boxes.map((box) => box[start] + box[size]));
  return (min + max) / 2;
}
