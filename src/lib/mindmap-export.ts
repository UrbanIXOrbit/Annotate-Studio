'use client';

import { activeWorkspace, useCanvas } from '@/store/canvas';
import { saveExportedFile } from '@/lib/export-file';
import { toast } from '@/store/toast';

export { outlineFrom, opmlFrom, svgFrom, type MindmapData } from './mindmap-format.ts';
import { outlineFrom, opmlFrom, svgFrom, type MindmapData } from './mindmap-format.ts';

function collect(): MindmapData {
  const workspace = activeWorkspace(useCanvas.getState());
  const nodeIds = new Set(workspace.resources.filter((resource) => resource.mindmap).map((resource) => resource.id));
  return {
    boxes: workspace.resources
      .filter((resource) => nodeIds.has(resource.id))
      .map((resource) => ({ id: resource.id, x: resource.x, y: resource.y, width: resource.width, height: resource.height })),
    edges: workspace.connectors
      .filter((c) => nodeIds.has(c.from) && nodeIds.has(c.to))
      .map((c) => ({ from: c.from, to: c.to, fromSide: c.fromSide, toSide: c.toSide })),
    titles: new Map(workspace.resources.map((resource) => [resource.id, resource.title])),
    colors: new Map(workspace.resources.map((resource) => [resource.id, resource.color ?? '#3B82F6'])),
  };
}

export function buildOutline(): string { return outlineFrom(collect()); }
export function buildOpml(): string { return opmlFrom(collect()); }
export function buildSvg(): string { return svgFrom(collect()); }

export async function exportMindmap(format: 'md' | 'opml' | 'svg'): Promise<void> {
  const content = format === 'md' ? buildOutline() : format === 'opml' ? buildOpml() : buildSvg();
  const meta = format === 'md'
    ? { label: 'Markdown outline', extension: 'md', mime: 'text/markdown' }
    : format === 'opml'
      ? { label: 'OPML outline', extension: 'opml', mime: 'text/xml' }
      : { label: 'SVG diagram', extension: 'svg', mime: 'image/svg+xml' };
  const result = await saveExportedFile(new TextEncoder().encode(content), `mind-map.${meta.extension}`, meta);
  if (result.status === 'saved' || result.status === 'downloaded') toast.success('Mind map exported');
}
