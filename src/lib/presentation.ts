/** Pure view math and data shape for the guided board tour. */

export interface TourBox { x: number; y: number; width: number; height: number }
export interface TourView { x: number; y: number; zoom: number }

export type PresentationTarget =
  | { kind: 'items'; ids: string[] }
  | { kind: 'rect'; rect: TourBox }
  | { kind: 'board' };

export interface PresentationStop {
  id: string;
  title: string;
  note?: string;
  target: PresentationTarget;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Same fit math as fitToContent, but pure so the tour can animate to the target. */
export function viewForRect(
  rect: TourBox,
  viewport: { width: number; height: number },
  padding = 48,
  maxZoom = 1,
  minZoom = 0.1,
): TourView {
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  const zoom = clamp(
    Math.min((Math.max(200, viewport.width) - padding * 2) / width, (viewport.height - padding * 2) / height, maxZoom),
    minZoom,
    Math.max(minZoom, maxZoom),
  );
  return {
    x: viewport.width / 2 - (rect.x + width / 2) * zoom,
    y: viewport.height / 2 - (rect.y + height / 2) * zoom,
    zoom,
  };
}

/** Ease between two views, interpolating the centre and log zoom for natural motion. */
export function interpolateView(from: TourView, to: TourView, t: number): TourView {
  if (t <= 0) return { ...from };
  if (t >= 1) return { ...to };
  const progress = clamp(t, 0, 1);
  const eased = progress < 0.5 ? 2 * progress * progress : 1 - ((-2 * progress + 2) ** 2) / 2;
  const fromCenter = { x: -from.x / from.zoom, y: -from.y / from.zoom };
  const toCenter = { x: -to.x / to.zoom, y: -to.y / to.zoom };
  const center = {
    x: fromCenter.x + (toCenter.x - fromCenter.x) * eased,
    y: fromCenter.y + (toCenter.y - fromCenter.y) * eased,
  };
  const zoom = Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * eased);
  return { x: viewportCenterX(center.x, zoom), y: viewportCenterY(center.y, zoom), zoom };
}

// The caller supplies the viewport through these setters before animating.
let targetViewport = { width: 1200, height: 800 };
export function setInterpolationViewport(viewport: { width: number; height: number }): void {
  targetViewport = viewport;
}
const viewportCenterX = (x: number, zoom: number) => targetViewport.width / 2 - x * zoom;
const viewportCenterY = (y: number, zoom: number) => targetViewport.height / 2 - y * zoom;

export function boundsOfBoxes(boxes: readonly TourBox[]): TourBox | null {
  if (boxes.length === 0) return null;
  const minX = Math.min(...boxes.map((box) => box.x));
  const minY = Math.min(...boxes.map((box) => box.y));
  return {
    x: minX, y: minY,
    width: Math.max(1, Math.max(...boxes.map((box) => box.x + box.width)) - minX),
    height: Math.max(1, Math.max(...boxes.map((box) => box.y + box.height)) - minY),
  };
}

/** Validate persisted stops; malformed targets are dropped. */
export function migratePresentationStops(raw: unknown, makeId: () => string): PresentationStop[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const stops: PresentationStop[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const data = entry as Record<string, unknown>;
    const target = data.target && typeof data.target === 'object' ? data.target as Record<string, unknown> : null;
    if (!target) continue;
    let parsed: PresentationTarget | null = null;
    if (target.kind === 'board') parsed = { kind: 'board' };
    else if (target.kind === 'items' && Array.isArray(target.ids)) {
      const ids = target.ids.filter((id): id is string => typeof id === 'string');
      if (ids.length > 0) parsed = { kind: 'items', ids };
    } else if (target.kind === 'rect' && target.rect && typeof target.rect === 'object') {
      const rect = target.rect as Record<string, unknown>;
      const { x, y, width, height } = rect;
      if ([x, y, width, height].every((value) => typeof value === 'number' && Number.isFinite(value))) {
        parsed = { kind: 'rect', rect: { x: x as number, y: y as number, width: width as number, height: height as number } };
      }
    }
    if (!parsed) continue;
    const id = typeof data.id === 'string' && data.id && !seen.has(data.id) ? data.id : makeId();
    seen.add(id);
    stops.push({
      id,
      title: typeof data.title === 'string' && data.title.trim() ? data.title.trim().slice(0, 80) : `Stop ${stops.length + 1}`,
      note: typeof data.note === 'string' && data.note.trim() ? data.note.trim().slice(0, 1000) : undefined,
      target: parsed,
    });
  }
  return stops;
}
