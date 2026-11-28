import { anchorPoint, connectorGeometry } from './connectors.ts';
import { childrenOf, rootsOf, type MapBox, type MapEdge } from './mindmap.ts';

export interface MindmapData {
  boxes: MapBox[];
  edges: MapEdge[];
  titles: Map<string, string>;
  colors: Map<string, string>;
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  })[char] ?? char);
}

export interface OutlineEntry {
  id: string;
  depth: number;
  title: string;
}

/** Depth-first list of nodes with their ids, so edits can be mapped back. */
export function outlineEntries(data: MindmapData): OutlineEntry[] {
  const { edges, titles, boxes } = data;
  const ids = new Set(boxes.map((box) => box.id));
  const result: OutlineEntry[] = [];
  const walk = (id: string, depth: number) => {
    result.push({ id, depth, title: titles.get(id) ?? 'Untitled' });
    for (const child of childrenOf(edges, id)) walk(child, depth + 1);
  };
  for (const root of rootsOf(edges, ids)) walk(root, 0);
  return result;
}

export function outlineFrom(data: MindmapData): string {
  const lines = outlineEntries(data).map((entry) => `${'  '.repeat(entry.depth)}- ${entry.title}`);
  return lines.length > 0 ? lines.join('\n') + '\n' : '';
}

export function opmlFrom(data: MindmapData): string {
  const { edges, titles } = data;
  const ids = new Set(titles.keys());
  const walk = (id: string): string => {
    const children = childrenOf(edges, id);
    const inner = children.length > 0 ? `\n${children.map((child) => `  ${walk(child)}`).join('\n')}\n` : '';
    return `<outline text="${escapeXml(titles.get(id) ?? 'Untitled')}">${inner}</outline>`;
  };
  const roots = rootsOf(edges, ids);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0"><head><title>Annotate Studio mind map</title></head><body>\n${roots.map((root) => `  ${walk(root)}`).join('\n')}\n</body></opml>\n`;
}

export function svgFrom(data: MindmapData): string {
  const { boxes, edges, titles, colors } = data;
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const minX = Math.min(...boxes.map((b) => b.x)) - 40;
  const minY = Math.min(...boxes.map((b) => b.y)) - 40;
  const maxX = Math.max(...boxes.map((b) => b.x + b.width)) + 40;
  const maxY = Math.max(...boxes.map((b) => b.y + b.height)) + 40;
  const shift = (point: { x: number; y: number }) => ({ x: point.x - minX, y: point.y - minY });
  const lines = edges.flatMap((edge) => {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) return [];
    const geometry = connectorGeometry(anchorPoint(from, edge.fromSide), edge.fromSide, anchorPoint(to, edge.toSide), edge.toSide);
    return [`<path d="${geometry.d}" fill="none" stroke="#94A3B8" stroke-width="2"/>`];
  });
  const nodes = boxes.map((box) => {
    const { x, y } = shift(box);
    return `<g><rect x="${x}" y="${y}" width="${box.width}" height="${box.height}" rx="10" fill="#FFFFFF" stroke="${colors.get(box.id)}" stroke-width="2"/><text x="${x + box.width / 2}" y="${y + box.height / 2 + 5}" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#111827">${escapeXml(titles.get(box.id) ?? '')}</text></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX - minX}" height="${maxY - minY}" viewBox="0 0 ${maxX - minX} ${maxY - minY}">${lines.join('')}${nodes.join('')}</svg>`;
}

