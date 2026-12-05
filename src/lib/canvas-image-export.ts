'use client';

/** Export the current board as a standalone SVG or PNG, using the shared save wrapper. */

import { activeWorkspace, hiddenResourceIds, useCanvas } from '@/store/canvas';
import { getLiveRect } from '@/lib/live-rects';
import { collapsedRect, frameRect } from '@/lib/groups';
import { regionColor, regionDisplayRect } from '@/lib/regions';
import { exportFileStem } from '@/lib/annotations';
import { loadFont, saveExportedFile } from '@/lib/export-file';
import { canvasPdf } from '@/lib/canvas-pdf';
import { toast } from '@/store/toast';
import { canvasSvg, svgToPng, type CanvasSvgData } from '@/lib/canvas-export';

/** Everything currently visible on the canvas, as export data. */
export function collectCanvasSvgData(): CanvasSvgData {
  const workspace = activeWorkspace(useCanvas.getState());
  const hidden = hiddenResourceIds(workspace);
  const resources = workspace.resources
    .filter((resource) => !resource.minimized && !hidden.has(resource.id))
    .map((resource) => {
      const box = getLiveRect(resource.id) ?? resource;
      const page = resource.source?.page ? ` · p. ${resource.source.page}` : '';
      return {
        id: resource.id,
        type: resource.type,
        title: resource.title,
        color: resource.color,
        subtitle: resource.type === 'comment'
          ? (resource.commentBlocks ?? []).map((block) => block.text).filter(Boolean).join(' / ').slice(0, 120)
          : resource.source ? `${resource.source.title}${page}` : undefined,
        x: box.x, y: box.y, width: box.width, height: box.height, z: resource.z,
      };
    });
  const byId = new Map(resources.map((resource) => [resource.id, resource]));
  const connectors = workspace.connectors
    .filter((connector) => byId.has(connector.from) && byId.has(connector.to))
    .map((connector) => ({
      from: connector.from,
      to: connector.to,
      fromSide: connector.fromSide,
      toSide: connector.toSide,
      label: connector.label,
      arrow: connector.arrow,
      kind: connector.kind,
    }));
  const groups = workspace.groups.flatMap((group) => {
    const boxes = group.members.map((id) => byId.get(id)).filter((box): box is NonNullable<typeof box> => !!box);
    const frame = frameRect(boxes);
    if (!frame) return [];
    const rect = group.collapsed ? collapsedRect(frame) : frame;
    return [{ id: group.id, title: group.title, color: group.color, x: rect.x, y: rect.y, width: rect.width, height: rect.height }];
  });
  const regions = workspace.regions.map((region) => {
    const rect = regionDisplayRect(region);
    return {
      id: region.id,
      title: region.category ? `${region.title} · ${region.category}` : region.title,
      color: regionColor(region),
      x: rect.x, y: rect.y, width: rect.width, height: rect.height,
    };
  });
  return { resources, connectors, groups, regions, title: workspace.name };
}

export function buildCanvasSvg(): string {
  return canvasSvg(collectCanvasSvgData());
}

/** Save the current board as SVG or PNG through the shared file dialog. */
export async function exportCanvasImage(format: 'svg' | 'png' | 'pdf'): Promise<void> {
  const meta = format === 'svg'
    ? { label: 'SVG image', extension: 'svg', mime: 'image/svg+xml' }
    : format === 'png'
      ? { label: 'PNG image', extension: 'png', mime: 'image/png' }
      : { label: 'PDF document', extension: 'pdf', mime: 'application/pdf' };
  let bytes: Uint8Array;
  let replacedChars = 0;
  if (format === 'pdf') {
    const built = await canvasPdf(collectCanvasSvgData(), loadFont);
    bytes = built.bytes;
    replacedChars = built.replacedChars;
  } else {
    const svg = buildCanvasSvg();
    bytes = format === 'svg' ? new TextEncoder().encode(svg) : await svgToPng(svg);
  }
  const name = `${exportFileStem(activeWorkspace(useCanvas.getState()).name)}.${meta.extension}`;
  const result = await saveExportedFile(bytes, name, meta, replacedChars);
  if (result.status === 'saved' || result.status === 'downloaded') {
    toast.success(`Canvas exported as ${format.toUpperCase()}`);
  }
}
