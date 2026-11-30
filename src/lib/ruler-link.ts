/** Shared focus point for linked ruler axes. */
export interface RulerBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RulerFocus {
  x: number;
  y: number;
}

/** Snap the dragged axis to the nearest item and borrow that item's other coordinate. */
export function linkedFocus(boxes: RulerBox[], axis: 'x' | 'y', value: number, fallback: RulerFocus): RulerFocus {
  if (boxes.length === 0) return fallback;
  const center = (box: RulerBox) => (axis === 'x' ? box.x + box.width / 2 : box.y + box.height / 2);
  let nearest = boxes[0];
  let distance = Math.abs(center(nearest) - value);
  for (const box of boxes.slice(1)) {
    const next = Math.abs(center(box) - value);
    if (next < distance) {
      nearest = box;
      distance = next;
    }
  }
  return axis === 'x'
    ? { x: value, y: nearest.y + nearest.height / 2 }
    : { x: nearest.x + nearest.width / 2, y: value };
}
