'use client';

import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Expand, MapPinned, X } from 'lucide-react';
import { getLiveRect, useLiveRectVersion } from '@/lib/live-rects';
import { regionColor, regionDisplayRect, regionMembers, type Region, type RegionBox } from '@/lib/regions';
import { capturePointer, cn } from '@/lib/utils';
import { useShallow } from 'zustand/react/shallow';
import { useCanvas, activeWorkspace } from '@/store/canvas';

const CORNERS = ['nw', 'ne', 'sw', 'se'] as const;
type Corner = (typeof CORNERS)[number];

function RegionFrame({ region, boxes }: { region: Region; boxes: RegionBox[] }) {
  // Zoom is read when a resize drag moves, not subscribed per region frame:
  // every region used to re-render on any workspace change just for this.
  const [draft, setDraft] = useState<Region['rect'] | null>(null);
  const drag = useRef<{ corner: Corner; x: number; y: number; rect: Region['rect'] } | null>(null);
  const color = regionColor(region);
  const category = region.category;

  const members = regionMembers({ ...region, rect: draft ?? region.rect }, boxes);
  const display = region.folded ? regionDisplayRect(region) : (draft ?? region.rect);
  const axis = region.foldSnapshot?.axis ?? (region.rect.width >= region.rect.height ? 'x' : 'y');

  const startResize = (event: React.PointerEvent, corner: Corner) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    capturePointer(event.currentTarget, event.pointerId);
    drag.current = { corner, x: event.clientX, y: event.clientY, rect: region.rect };
    setDraft(region.rect);
  };
  const onResize = (event: React.PointerEvent) => {
    const current = drag.current;
    if (!current) return;
    const zoom = activeWorkspace(useCanvas.getState()).view.zoom;
    const dx = (event.clientX - current.x) / zoom;
    const dy = (event.clientY - current.y) / zoom;
    const { x, y, width, height } = current.rect;
    const next = { ...current.rect };
    if (current.corner.includes('w')) { next.x = x + dx; next.width = width - dx; }
    if (current.corner.includes('e')) { next.width = width + dx; }
    if (current.corner.includes('n')) { next.y = y + dy; next.height = height - dy; }
    if (current.corner.includes('s')) { next.height = height + dy; }
    setDraft({
      ...next,
      width: Math.max(80, next.width),
      height: Math.max(80, next.height),
    });
  };
  const endResize = () => {
    if (drag.current && draft) useCanvas.getState().updateRegion(region.id, { rect: draft });
    drag.current = null;
    setDraft(null);
  };

  const rect = draft ?? region.rect;
  return (
    <div
      className={cn('region-frame', region.folded && 'region-folded', region.folded && region.foldMode === 'paper' && `region-paper region-paper-${axis}`)}
      style={{
        transform: `translate(${display.x}px, ${display.y}px)`,
        width: display.width,
        height: display.height,
        ['--region-color' as string]: color,
      }}
      data-canvas-ui
      title={`${region.title}${category ? ` · ${category}` : ''} · ${members.length} item${members.length === 1 ? '' : 's'}`}
    >
      <div className="region-header" onDoubleClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          className="region-fold"
          onClick={(event) => {
            event.stopPropagation();
            if (region.folded) useCanvas.getState().unfoldRegion(region.id);
            else useCanvas.getState().foldRegion(region.id);
          }}
          title={region.folded ? 'Expand region' : 'Fold region'}
          aria-label={region.folded ? `Expand ${region.title}` : `Fold ${region.title}`}
        >
          {region.folded ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
        </button>
        <span className="region-type-dot" />
        <span className="region-title">{region.title}</span>
        {category && !region.title.toLowerCase().includes(category.toLowerCase()) && <span className="region-type">{category}</span>}
        <span className="region-count">{members.length}</span>
        <button
          type="button"
          className="region-select"
          onClick={(event) => {
            event.stopPropagation();
            const inside = boxes
              .filter((box) => members.includes(box.id))
              .map((box) => ({ ...(getLiveRect(box.id) ?? box), id: box.id }));
            useCanvas.getState().selectMany(inside.map((item) => item.id));
          }}
          title="Select the items in this region"
          aria-label={`Select items in ${region.title}`}
        >
          <MapPinned size={12} />
        </button>
        <button
          type="button"
          className="region-close"
          onClick={(event) => {
            event.stopPropagation();
            useCanvas.getState().removeRegion(region.id);
          }}
          title="Remove region (items stay)"
          aria-label={`Remove region ${region.title}`}
        >
          <X size={12} />
        </button>
      </div>
      {region.folded && region.foldMode === 'paper' && (
        <div className="region-cutout" style={{ width: region.rect.width, height: region.rect.height }} aria-hidden="true" />
      )}
      {region.note && !region.folded && <div className="region-note">{region.note}</div>}
      {!region.folded && region.foldMode !== 'paper' && CORNERS.map((corner) => (
        <div
          key={corner}
          className={`region-handle region-handle-${corner}`}
          onPointerDown={(event) => startResize(event, corner)}
          onPointerMove={onResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

/** Named rectangles mapped onto the canvas, drawn under windows and connectors. */
export default function RegionLayer() {
  const { regions, resources } = useCanvas(useShallow((state) => {
    const workspace = activeWorkspace(state);
    return { regions: workspace.regions, resources: workspace.resources };
  }));
  const liveVersion = useLiveRectVersion();
  const boxes = useMemo<RegionBox[]>(() => resources.map((resource) => ({
    id: resource.id,
    ...(getLiveRect(resource.id) ?? resource),
  })), [resources, liveVersion]);
  if (regions.length === 0) return null;
  return <>{regions.map((region) => <RegionFrame key={region.id} region={region} boxes={boxes} />)}</>;
}
