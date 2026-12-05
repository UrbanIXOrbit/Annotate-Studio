/**
 * Whole-canvas SVG export. Pure geometry + string building, so the same
 * output can be saved as SVG or rasterised to PNG by the save action.
 */

import { anchorPoint, connectorColor, connectorGeometry, type Side } from './connectors.ts';

export interface ExportBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  z?: number;
}

export interface ExportResource extends ExportBox {
  title: string;
  type: string;
  color?: string;
  subtitle?: string;
}

export interface ExportConnector {
  from: string;
  to: string;
  fromSide: Side;
  toSide: Side;
  label?: string;
  arrow: boolean;
  kind?: string;
}

export interface ExportFrame extends ExportBox {
  title: string;
  color: string;
}

export interface CanvasSvgData {
  resources: readonly ExportResource[];
  connectors: readonly ExportConnector[];
  groups?: readonly ExportFrame[];
  regions?: readonly ExportFrame[];
  title?: string;
  padding?: number;
}

const TYPE_COLORS: Record<string, string> = {
  card: '#3B82F6', note: '#2563EB', pdf: '#DC2626', book: '#D97706',
  article: '#64748B', image: '#16A34A', audiobook: '#7C3AED', video: '#0891B2',
  recorder: '#DB2777', board: '#8B5CF6',
};

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  })[char] ?? char);
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

const round = (value: number) => Math.round(value * 100) / 100;

export interface CanvasBounds {
  minX: number;
  minY: number;
  width: number;
  height: number;
  empty: boolean;
}

/** Shared padded bounds for SVG/PNG/PDF exporters. */
export function canvasBounds(data: CanvasSvgData): CanvasBounds {
  const byId = new Map(data.resources.map((resource) => [resource.id, resource]));
  const padding = Math.max(24, data.padding ?? 48);
  const points = [
    ...data.resources.flatMap((box) => [{ x: box.x, y: box.y }, { x: box.x + box.width, y: box.y + box.height }]),
    ...(data.groups ?? []).flatMap((box) => [{ x: box.x, y: box.y }, { x: box.x + box.width, y: box.y + box.height }]),
    ...(data.regions ?? []).flatMap((box) => [{ x: box.x, y: box.y }, { x: box.x + box.width, y: box.y + box.height }]),
  ];
  for (const connector of data.connectors) {
    const from = byId.get(connector.from);
    const to = byId.get(connector.to);
    if (from && to) points.push(anchorPoint(from, connector.fromSide), anchorPoint(to, connector.toSide));
  }
  if (points.length === 0) return { minX: 0, minY: 0, width: 400, height: 240, empty: true };
  const minX = Math.min(...points.map((point) => point.x)) - padding;
  const minY = Math.min(...points.map((point) => point.y)) - padding;
  const maxX = Math.max(...points.map((point) => point.x)) + padding;
  const maxY = Math.max(...points.map((point) => point.y)) + padding;
  return { minX, minY, width: Math.max(1, round(maxX - minX)), height: Math.max(1, round(maxY - minY)), empty: false };
}

/** Build a standalone SVG for every visible item on the canvas. */
export function canvasSvg(data: CanvasSvgData): string {
  const resources = data.resources.map((resource) => ({ ...resource }));
  const byId = new Map(resources.map((resource) => [resource.id, resource]));
  const sideOf = (connector: ExportConnector) => connector.kind as Parameters<typeof connectorColor>[0];
  const { minX, minY, width, height, empty } = canvasBounds(data);
  if (empty) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240"><rect width="400" height="240" fill="#F7F8FA"/><text x="200" y="126" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#64748B">${escapeXml(data.title ?? 'Empty canvas')}</text></svg>`;
  }
  const shift = <T extends ExportBox>(box: T): T => ({ ...box, x: round(box.x - minX), y: round(box.y - minY) });
  const shifted = new Map(resources.map((resource) => [resource.id, shift(resource)]));

  const regions = (data.regions ?? []).map((region) => {
    const box = shift(region);
    return `<g><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="10" fill="${region.color}" fill-opacity="0.08" stroke="${region.color}" stroke-opacity="0.7" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${box.x + 8}" y="${box.y + 18}" font-family="sans-serif" font-size="12" font-weight="600" fill="${region.color}">${escapeXml(truncate(region.title, 48))}</text></g>`;
  });

  const groups = (data.groups ?? []).map((group) => {
    const box = shift(group);
    return `<g><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="12" fill="${group.color}" fill-opacity="0.06" stroke="${group.color}" stroke-opacity="0.65" stroke-width="1.5" stroke-dasharray="6 5"/><rect x="${box.x}" y="${box.y}" width="${box.width}" height="30" rx="12" fill="${group.color}" fill-opacity="0.12"/><text x="${box.x + 10}" y="${box.y + 20}" font-family="sans-serif" font-size="12" font-weight="600" fill="${group.color}">${escapeXml(truncate(group.title, 48))}</text></g>`;
  });

  const connectors = data.connectors.flatMap((connector) => {
    const from = shifted.get(connector.from);
    const to = shifted.get(connector.to);
    if (!from || !to) return [];
    const color = connectorColor(sideOf(connector));
    const geometry = connectorGeometry(
      anchorPoint(from, connector.fromSide), connector.fromSide,
      anchorPoint(to, connector.toSide), connector.toSide,
      10, connector.arrow,
    );
    const marker = geometry.arrow ? `<polygon points="${geometry.arrow}" fill="${color}"/>` : '';
    const label = connector.label
      ? `<rect x="${round(geometry.mid.x - 46)}" y="${round(geometry.mid.y - 11)}" width="92" height="20" rx="8" fill="#FFFFFF" stroke="#E2E8F0"/><text x="${round(geometry.mid.x)}" y="${round(geometry.mid.y + 4)}" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#475569">${escapeXml(truncate(connector.label, 22))}</text>`
      : '';
    return [`<g><path d="${geometry.d}" fill="none" stroke="${color}" stroke-width="2"/>${marker}${label}</g>`];
  });

  const nodes = [...shifted.values()]
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0))
    .map((box) => {
      const color = box.color || TYPE_COLORS[box.type] || '#64748B';
      const titleY = box.height < 70 ? box.y + 20 : box.y + 30;
      const subtitleY = box.height < 70 ? box.y + 38 : box.y + 50;
      return `<g><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="10" fill="#FFFFFF" stroke="${color}" stroke-width="2"/><rect x="${box.x}" y="${box.y}" width="${box.width}" height="5" rx="2" fill="${color}"/><text x="${box.x + 12}" y="${titleY}" font-family="sans-serif" font-size="14" font-weight="600" fill="#111827">${escapeXml(truncate(box.title, 42))}</text>${box.subtitle ? `<text x="${box.x + 12}" y="${subtitleY}" font-family="sans-serif" font-size="11" fill="#64748B">${escapeXml(truncate(box.subtitle, 46))}</text>` : ''}</g>`;
    });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#F7F8FA"/>${regions.join('')}${groups.join('')}${connectors.join('')}${nodes.join('')}</svg>`;
}

/** Rasterise an SVG string to PNG bytes, downscaling very large boards. */
export async function svgToPng(svg: string, maxDimension = 2400): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Could not rasterise the canvas SVG'));
    });
    image.src = url;
    await loaded;
    const scale = Math.min(1, maxDimension / Math.max(1, image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D is unavailable');
    context.fillStyle = '#F7F8FA';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Could not encode the PNG');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
