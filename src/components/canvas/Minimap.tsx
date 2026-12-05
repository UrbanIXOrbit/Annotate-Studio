'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link2, Map as MapIcon, Maximize2, Ruler, Unlink2, X } from 'lucide-react';
import { ZOOM_MAX, ZOOM_MIN, hiddenResourceIds, useActiveWorkspace, useCanvas, visibleWorldRect, type Resource } from '@/store/canvas';
import { anchorPoint } from '@/lib/connectors';
import { collapsedRect, frameRect } from '@/lib/groups';
import { getLiveRect, useLiveRectVersion } from '@/lib/live-rects';
import { clamp, cn } from '@/lib/utils';
import { formatRulerLabel } from '@/lib/ruler-format';
import { axisInterval, crossAxisCenter, itemsNearAxis } from '@/lib/ruler-scope';
import { isFilterActive, matchesFilter } from '@/lib/canvas-filter';
import { useFocus } from '@/store/focus';
import { regionColor, regionDisplayRect } from '@/lib/regions';
import { stackChip } from '@/lib/stacks';

const WIDTH = 196;
const HEIGHT = 128;
const BIG_WIDTH = 520;
const BIG_HEIGHT = 340;
/** A window below this projected size is drawn at this size so it stays visible. */
const MIN_SIZE = 4;
/** How close to the map edge a held drag starts auto-panning, and how fast. */
const EDGE_MARGIN = 16;
const EDGE_SPEED = 520;
/** Map magnification: 1 = the whole content fits, up to 3x for busy canvases. */
const MAP_MAX_ZOOM = 3;



interface MinimapLayout {
  bounds: { x: number; y: number; width: number; height: number };
  scale: number;
  offsetX: number;
  offsetY: number;
}

interface MapTransform {
  /** Magnification of the map itself, 1 = fit. */
  z: number;
  /** Translation of the magnified map inside the surface, in surface px. */
  tx: number;
  ty: number;
}

const MAP_FIT: MapTransform = { z: 1, tx: 0, ty: 0 };

/** Keep the magnified map covering the surface (at fit, exactly the identity). */
function clampTransform(t: MapTransform, width: number, height: number): MapTransform {
  const z = clamp(t.z, 1, MAP_MAX_ZOOM);
  return {
    z,
    tx: clamp(t.tx, width * (1 - z), 0),
    ty: clamp(t.ty, height * (1 - z), 0),
  };
}

function MinimapExpanded() {
  const workspace = useActiveWorkspace();
  const viewport = useCanvas((state) => state.viewport);
  const selectedId = useCanvas((state) => state.selectedId);
  const selectedConnectorId = useCanvas((state) => state.selectedConnectorId);
  const activeBoardId = useCanvas((state) => state.activeBoardId);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const [surfaceEl, setSurfaceEl] = useState<HTMLDivElement | null>(null);
  const attachSurface = useCallback((element: HTMLDivElement | null) => {
    surfaceRef.current = element;
    setSurfaceEl(element);
  }, []);
  const [mapTransform, setMapTransform] = useState<MapTransform>(MAP_FIT);
  const [expanded, setExpanded] = useState(false);
  const [linkedAxes, setLinkedAxes] = useState(false);
  const [axisScope, setAxisScope] = useState<{ axis: 'x' | 'y'; value: number } | null>(null);
  const liveVersion = useLiveRectVersion();
  const [rulerHover, setRulerHover] = useState<{ left: number; title: string; sub: string } | null>(null);
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const scrubFrameRef = useRef(0);
  const scrubPointRef = useRef(0);
  const yScrubFrameRef = useRef(0);
  const yScrubPointRef = useRef(0);
  const axisYRef = useRef<HTMLDivElement | null>(null);
  const viewportDragRef = useRef(false);

  const width = expanded ? Math.min(BIG_WIDTH, Math.max(280, viewport.width - 60)) : WIDTH;
  const height = expanded ? Math.min(BIG_HEIGHT, Math.max(180, viewport.height - 120)) : HEIGHT;
  // Event handlers (and the edge-pan tick) read this instead of the render
  // closure, so they always act on the current magnification.
  const transformRef = useRef(mapTransform);
  transformRef.current = mapTransform;
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const edgeRef = useRef<{ x: number; y: number; dirX: number; dirY: number; last: number; raf: number } | null>(null);

  const visible = useMemo(() => {
    const tuckedAway = hiddenResourceIds(workspace);
    return workspace.resources.filter((r) => !r.minimized && !tuckedAway.has(r.id));
  }, [workspace]);
  const view = workspace.view;
  const viewRect = visibleWorldRect(view, viewport);
  // Ruler bounds/bands only need a settled view: recomputing them on every pan
  // frame was the expensive part of keeping the minimap open.
  const [settledView, setSettledView] = useState(view);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledView(view), 200);
    return () => window.clearTimeout(timer);
  }, [view]);
  const rulerViewRect = visibleWorldRect(settledView, viewport);
  const liveBox = (resource: Resource) => getLiveRect(resource.id) ?? resource;
  const boxes = useMemo(() => visible.map((resource) => ({ ...liveBox(resource), id: resource.id })), [visible, liveVersion]);
  const filter = useCanvas((state) => state.filter);
  const kindFilter = useCanvas((state) => state.connectorKindFilter);
  const focusedId = useFocus((state) => state.focusedId);
  const filterOn = isFilterActive(filter);
  const dimmedIds = useMemo(() => {
    if (!filterOn) return new Set<string>();
    return new Set(visible.filter((resource) => !resource.maximized && resource.id !== focusedId && !matchesFilter(resource, filter)).map((resource) => resource.id));
  }, [visible, filter, filterOn, focusedId]);
  // The rulers scope to whatever the soft filter shows; map geometry (frames,
  // viewport rectangle) still covers the whole board.
  const scopeBoxes = filterOn ? boxes.filter((box) => !dimmedIds.has(box.id ?? '')) : boxes;
  const scopedByY = linkedAxes && axisScope?.axis === 'y';
  const scopedByX = linkedAxes && axisScope?.axis === 'x';
  const toleranceX = Math.max(160, viewRect.width * 0.25);
  const toleranceY = Math.max(160, viewRect.height * 0.25);
  const xScopeBoxes = scopedByY ? itemsNearAxis(scopeBoxes, 'y', axisScope.value, toleranceY) : scopeBoxes;
  const yScopeBoxes = scopedByX ? itemsNearAxis(scopeBoxes, 'x', axisScope.value, toleranceX) : scopeBoxes;
  const resourceById = useMemo(() => new Map(visible.map((resource) => [resource.id, resource])), [visible]);

  /** Whether a window currently appears on screen — used to dim the rest on the map. */
  const overlapsView = (r: { x: number; y: number; width: number; height: number }) =>
    r.x < viewRect.x + viewRect.width && r.x + r.width > viewRect.x &&
    r.y < viewRect.y + viewRect.height && r.y + r.height > viewRect.y;

  // Bounds come from the content alone, so panning and zooming never rescale the
  // map; the viewport rectangle is simply clamped to the surface when the view
  // reaches past the content.
  const layout = useMemo((): MinimapLayout => {
    const boxes = visible.map(liveBox);
    const maxX = Math.max(...boxes.map((r) => r.x + r.width), ...workspace.regions.map((r) => r.rect.x + r.rect.width));
    const maxY = Math.max(...boxes.map((r) => r.y + r.height), ...workspace.regions.map((r) => r.rect.y + r.rect.height));
    const minX = Math.min(...boxes.map((r) => r.x), ...workspace.regions.map((r) => r.rect.x));
    const minY = Math.min(...boxes.map((r) => r.y), ...workspace.regions.map((r) => r.rect.y));
    const pad = 60;
    const bounds = { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
    const scale = Math.min(width / bounds.width, height / bounds.height);
    const offsetX = (width - bounds.width * scale) / 2;
    const offsetY = (height - bounds.height * scale) / 2;
    return { bounds, scale, offsetX, offsetY };
  }, [visible, width, height, liveVersion, workspace.regions]);

  const byId = useMemo(() => new Map(visible.map((r) => [r.id, liveBox(r)])), [visible, liveVersion]);

  /** Group frames, computed exactly like GroupLayer does (minimized members excluded). */
  const groupFrames = useMemo(() => {
    const rects = new Map(workspace.resources.filter((r) => !r.minimized).map((r) => [r.id, liveBox(r)]));
    return workspace.groups.flatMap((group) => {
      const boxes = group.members
        .map((id) => rects.get(id))
        .filter((r): r is Resource => !!r)
        .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }));
      const frame = frameRect(boxes);
      if (!frame) return [];
      return [{ id: group.id, color: group.color, rect: group.collapsed ? collapsedRect(frame) : frame }];
    });
  }, [workspace.resources, workspace.groups, liveVersion]);

  /** Connector lines between windows that are on the map. */
  const connectorLines = useMemo(
    () =>
      workspace.connectors.flatMap((connector) => {
        const from = byId.get(connector.from);
        const to = byId.get(connector.to);
        if (!from || !to) return [];
        const fromBox = { x: from.x, y: from.y, width: from.width, height: from.height };
        const toBox = { x: to.x, y: to.y, width: to.width, height: to.height };
        const faded = dimmedIds.has(connector.from) || dimmedIds.has(connector.to)
          || (kindFilter !== null && connector.kind !== kindFilter);
        return [{ id: connector.id, selected: connector.id === selectedConnectorId, kind: connector.kind, from: anchorPoint(fromBox, connector.fromSide), to: anchorPoint(toBox, connector.toSide), dimmed: faded }];
      }),
    [workspace.connectors, byId, selectedConnectorId, dimmedIds, kindFilter],
  );

  // A different workspace or board starts from the fitted map again.
  useEffect(() => {
    transformRef.current = MAP_FIT;
    setMapTransform(MAP_FIT);
  }, [workspace.id, activeBoardId]);

  const project = (r: { x: number; y: number; width: number; height: number }) => ({
    left: layout.offsetX + (r.x - layout.bounds.x) * layout.scale,
    top: layout.offsetY + (r.y - layout.bounds.y) * layout.scale,
    width: Math.max(MIN_SIZE, r.width * layout.scale),
    height: Math.max(MIN_SIZE, r.height * layout.scale),
  });

  const projectViewport = (r: { x: number; y: number; width: number; height: number }) => {
    const p = project(r);
    const w = Math.max(MIN_SIZE, Math.min(p.width, width));
    const h = Math.max(MIN_SIZE, Math.min(p.height, height));
    return {
      left: Math.max(0, Math.min(p.left, width - w)),
      top: Math.max(0, Math.min(p.top, height - h)),
      width: w,
      height: h,
    };
  };

  const projectPoint = (p: { x: number; y: number }) => ({
    x: layout.offsetX + (p.x - layout.bounds.x) * layout.scale,
    y: layout.offsetY + (p.y - layout.bounds.y) * layout.scale,
  });

  /** Centre the canvas view on the map point under the pointer. */
  const navigate = (clientX: number, clientY: number) => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const rect = surface.getBoundingClientRect();
    const t = transformRef.current;
    const mapX = (clientX - rect.left - t.tx) / t.z;
    const mapY = (clientY - rect.top - t.ty) / t.z;
    const worldX = layout.bounds.x + (mapX - layout.offsetX) / layout.scale;
    const worldY = layout.bounds.y + (mapY - layout.offsetY) / layout.scale;
    const { zoom } = view;
    useCanvas.getState().setView({ x: viewport.width / 2 - worldX * zoom, y: viewport.height / 2 - worldY * zoom, zoom });
  };

  // Holding a drag at (or past) the map edge keeps panning in that direction, so
  // the minimap reaches empty canvas regions far outside the content too.
  const stopEdgePan = () => {
    const edge = edgeRef.current;
    if (edge) cancelAnimationFrame(edge.raf);
    edgeRef.current = null;
  };

  useEffect(() => () => stopEdgePan(), []);

  // Wheel over the minimap zooms the *map itself*, anchored at the pointer —
  // the canvas never reacts to scrolling here. A native listener (React's wheel
  // listeners are passive, and this must not reach the canvas handler).
  useEffect(() => {
    if (!surfaceEl) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const current = transformRef.current;
      const rect = surfaceEl.getBoundingClientRect();
      const mapX = event.clientX - rect.left;
      const mapY = event.clientY - rect.top;
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 128 : 1;
      const factor = Math.exp(-event.deltaY * units * 0.0022);
      const z = clamp(current.z * factor, 1, MAP_MAX_ZOOM);
      if (z === current.z) return;
      const tx = mapX - (mapX - current.tx) * (z / current.z);
      const ty = mapY - (mapY - current.ty) * (z / current.z);
      const next = clampTransform({ z, tx, ty }, width, height);
      transformRef.current = next;
      setMapTransform(next);
    };
    surfaceEl.addEventListener('wheel', onWheel, { passive: false });
    return () => surfaceEl.removeEventListener('wheel', onWheel);
  }, [surfaceEl, width, height]);

  const updateEdgePan = (clientX: number, clientY: number, rect: DOMRect) => {
    const inside = clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
    const dirX = clientX < rect.left + EDGE_MARGIN ? -1 : clientX > rect.right - EDGE_MARGIN ? 1 : 0;
    const dirY = clientY < rect.top + EDGE_MARGIN ? -1 : clientY > rect.bottom - EDGE_MARGIN ? 1 : 0;
    if (!dirX && !dirY && inside) {
      stopEdgePan();
      return;
    }
    const edge = edgeRef.current;
    if (edge && edge.dirX === dirX && edge.dirY === dirY) return;
    stopEdgePan();
    const virtual = { x: clientX, y: clientY, dirX, dirY, last: performance.now(), raf: 0 };
    const tick = () => {
      const current = edgeRef.current;
      if (!current) return;
      const now = performance.now();
      current.x += (current.dirX * EDGE_SPEED * (now - current.last)) / 1000;
      current.y += (current.dirY * EDGE_SPEED * (now - current.last)) / 1000;
      current.last = now;
      navigate(current.x, current.y);
      current.raf = requestAnimationFrame(tick);
    };
    virtual.raf = requestAnimationFrame(tick);
    edgeRef.current = virtual;
  };

  /** Zoom so the resource fills the screen, centred like `focusResource` does. */
  const zoomToResource = (resource: Resource) => {
    const state = useCanvas.getState();
    const zoom = clamp(Math.min((viewport.width - 96) / resource.width, (viewport.height - 96) / resource.height), ZOOM_MIN, ZOOM_MAX);
    state.setView({
      x: viewport.width / 2 - (resource.x + resource.width / 2) * zoom,
      y: viewport.height / 2 - (resource.y + resource.height / 2) * zoom,
      zoom,
    });
  };

  /** Keyboard panning for the focused map: arrows move the view, Shift makes bigger steps. */
  const panByKey = (key: string, fast: boolean) => {
    const step = (fast ? 320 : 100) / view.zoom; // world units
    const dx = key === 'arrowright' ? -step : key === 'arrowleft' ? step : 0;
    const dy = key === 'arrowdown' ? -step : key === 'arrowup' ? step : 0;
    if (dx || dy) useCanvas.getState().setView({ x: view.x + dx, y: view.y + dy, zoom: view.zoom });
  };

  // The ruler axis covers both the items and the current view, so the visible
  // slice stays meaningful even when the canvas is panned far from the content.
  const rulerBounds = useMemo(() => {
    if (scopedByY) {
      const interval = axisInterval(xScopeBoxes, 'x', 60);
      if (interval) return { x: interval.start, width: interval.size };
    }
    if (filterOn && xScopeBoxes.length > 0) {
      const interval = axisInterval(xScopeBoxes, 'x', 60);
      if (interval) return { x: interval.start, width: interval.size };
    }
    const minX = Math.min(...boxes.map((box) => box.x), rulerViewRect.x) - 60;
    const maxX = Math.max(...boxes.map((box) => box.x + box.width), rulerViewRect.x + rulerViewRect.width) + 60;
    return { x: minX, width: Math.max(120, maxX - minX) };
  }, [boxes, filterOn, scopedByY, xScopeBoxes, rulerViewRect.x, rulerViewRect.width]);

  const ruler = useMemo(() => {
    const span = Math.max(1, rulerBounds.width);
    const rough = span / 8;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    let step = [1, 2, 5, 10].map((value) => value * magnitude).find((value) => value >= rough) ?? magnitude * 10;
    // Grow the division until the whole axis fits in a small, exact number of
    // marks — no truncation, so the printed scale always describes the ruler.
    let majorStart = Math.ceil(rulerBounds.x / step);
    let majorEnd = Math.floor((rulerBounds.x + span) / step);
    while (majorEnd - majorStart + 1 > 24 && Number.isFinite(step)) {
      step *= 2;
      majorStart = Math.ceil(rulerBounds.x / step);
      majorEnd = Math.floor((rulerBounds.x + span) / step);
    }
    const toLeft = (worldX: number) => ((worldX - rulerBounds.x) / span) * width;
    const majorPath: string[] = [];
    const minorPath: string[] = [];
    const majorLabels: Array<{ x: number; left: number }> = [];
    for (let index = majorStart; index <= majorEnd; index += 1) {
      const x = index * step;
      const left = toLeft(x);
      if (left < -2 || left > width + 2) continue;
      majorPath.push(`M${left.toFixed(1)} 30V20`);
      majorLabels.push({ x, left });
    }
    const minorStep = step / 5;
    const minorStart = Math.ceil(rulerBounds.x / minorStep);
    const minorEnd = Math.floor((rulerBounds.x + span) / minorStep);
    for (let index = minorStart; index <= minorEnd; index += 1) {
      if (index % 5 === 0) continue;
      const left = toLeft(index * minorStep);
      if (left < -2 || left > width + 2) continue;
      minorPath.push(`M${left.toFixed(1)} 30V25`);
    }
    const slotCounts = new Map<number, number>();
    const marks = xScopeBoxes.flatMap((box) => {
      const resource = resourceById.get(box.id ?? '');
      if (!resource) return [];
      const left = toLeft(box.x + box.width / 2);
      // Marks at the same x are stacked in vertical slots instead of hiding
      // each other, so every item stays visible and reachable.
      const slotKey = Math.round(left);
      const slot = slotCounts.get(slotKey) ?? 0;
      slotCounts.set(slotKey, slot + 1);
      return [{
        id: resource.id,
        left,
        width: Math.max(3, Math.min(22, (box.width / span) * width)),
        top: 3 + (slot % 3) * 7,
        color: resource.type === 'card' && resource.color ? resource.color : '#94a3b8',
        title: resource.title,
        sub: resource.source ? `Page ${resource.source.page} · ${resource.source.title}` : `${resource.type} on canvas`,
      }];
    });
    return {
      step,
      majorPath: majorPath.join(''),
      minorPath: minorPath.join(''),
      majorLabels,
      marks,
      bandLeft: clamp(toLeft(rulerViewRect.x), 0, width),
      bandWidth: clamp(toLeft(rulerViewRect.x + rulerViewRect.width) - toLeft(rulerViewRect.x), 2, width),
    };
  }, [rulerBounds, visible, width, liveVersion]);

  // Vertical counterpart of the x ruler: same world-space graduations, y axis.
  const rulerBoundsY = useMemo(() => {
    if (scopedByX) {
      const interval = axisInterval(yScopeBoxes, 'y', 60);
      if (interval) return { y: interval.start, height: interval.size };
    }
    if (filterOn && yScopeBoxes.length > 0) {
      const interval = axisInterval(yScopeBoxes, 'y', 60);
      if (interval) return { y: interval.start, height: interval.size };
    }
    const minY = Math.min(...boxes.map((box) => box.y), rulerViewRect.y) - 60;
    const maxY = Math.max(...boxes.map((box) => box.y + box.height), rulerViewRect.y + rulerViewRect.height) + 60;
    return { y: minY, height: Math.max(120, maxY - minY) };
  }, [boxes, filterOn, scopedByX, yScopeBoxes, rulerViewRect.y, rulerViewRect.height]);

  const yRuler = useMemo(() => {
    const span = Math.max(1, rulerBoundsY.height);
    const rough = span / 8;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    let step = [1, 2, 5, 10].map((value) => value * magnitude).find((value) => value >= rough) ?? magnitude * 10;
    let start = Math.ceil(rulerBoundsY.y / step);
    let end = Math.floor((rulerBoundsY.y + span) / step);
    while (end - start + 1 > 16 && Number.isFinite(step)) {
      step *= 2;
      start = Math.ceil(rulerBoundsY.y / step);
      end = Math.floor((rulerBoundsY.y + span) / step);
    }
    const toTop = (worldY: number) => ((worldY - rulerBoundsY.y) / span) * height;
    const majorPath: string[] = [];
    const minorPath: string[] = [];
    for (let index = start; index <= end; index += 1) {
      const top = toTop(index * step);
      if (top < -2 || top > height + 2) continue;
      majorPath.push(`M0 ${top.toFixed(1)}H6`);
    }
    const minorStep = step / 5;
    const minorStart = Math.ceil(rulerBoundsY.y / minorStep);
    const minorEnd = Math.floor((rulerBoundsY.y + span) / minorStep);
    for (let index = minorStart; index <= minorEnd; index += 1) {
      if (index % 5 === 0) continue;
      const top = toTop(index * minorStep);
      if (top < -2 || top > height + 2) continue;
      minorPath.push(`M0 ${top.toFixed(1)}H4`);
    }
    const slotCounts = new Map<number, number>();
    const marks = yScopeBoxes.flatMap((box) => {
      const resource = resourceById.get(box.id ?? '');
      if (!resource) return [];
      const top = toTop(box.y + box.height / 2);
      const slotKey = Math.round(top);
      const slot = slotCounts.get(slotKey) ?? 0;
      slotCounts.set(slotKey, slot + 1);
      return [{
        id: resource.id,
        top,
        left: 6 + (slot % 3) * 3,
        width: Math.max(3, Math.min(14, (box.height / span) * height)),
        color: resource.type === 'card' && resource.color ? resource.color : '#94a3b8',
        title: resource.title,
      }];
    });
    return {
      step,
      majorPath: majorPath.join(''),
      minorPath: minorPath.join(''),
      marks,
      bandTop: clamp(toTop(rulerViewRect.y), 0, height),
      bandHeight: clamp(toTop(rulerViewRect.y + rulerViewRect.height) - toTop(rulerViewRect.y), 2, height),
    };
  }, [rulerBoundsY, visible, height, liveVersion, rulerViewRect.y, rulerViewRect.height]);

  const applyFocus = (focusX: number, focusY: number) => {
    useCanvas.getState().setView({
      x: viewport.width / 2 - focusX * view.zoom,
      y: viewport.height / 2 - focusY * view.zoom,
      zoom: view.zoom,
    });
  };

  const scrubRuler = (clientX: number) => {
    const element = rulerRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const fraction = clamp((clientX - rect.left) / rect.width, 0, 1);
    const worldX = rulerBounds.x + fraction * rulerBounds.width;
    if (linkedAxes) {
      setAxisScope({ axis: 'x', value: worldX });
      const near = itemsNearAxis(boxes, 'x', worldX, toleranceX);
      const centerY = crossAxisCenter(near, 'y') ?? (viewport.height / 2 - view.y) / view.zoom;
      applyFocus(worldX, centerY);
      return;
    }
    setViewX(worldX);
  };

  // One view update per frame keeps scrubbing smooth instead of a jump per move.
  const scheduleScrub = (clientX: number) => {
    scrubPointRef.current = clientX;
    if (scrubFrameRef.current) return;
    scrubFrameRef.current = requestAnimationFrame(() => {
      scrubFrameRef.current = 0;
      scrubRuler(scrubPointRef.current);
    });
  };
  useEffect(() => () => {
    if (scrubFrameRef.current) cancelAnimationFrame(scrubFrameRef.current);
    if (yScrubFrameRef.current) cancelAnimationFrame(yScrubFrameRef.current);
  }, []);

  const setViewX = (worldX: number) => {
    useCanvas.getState().setView({
      x: viewport.width / 2 - worldX * view.zoom,
      y: view.y,
      zoom: view.zoom,
    });
  };

  const setViewY = (worldY: number) => {
    useCanvas.getState().setView({
      x: view.x,
      y: viewport.height / 2 - worldY * view.zoom,
      zoom: view.zoom,
    });
  };

  const scrubY = (clientY: number) => {
    const element = axisYRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const fraction = clamp((clientY - rect.top) / rect.height, 0, 1);
    const worldY = rulerBoundsY.y + fraction * rulerBoundsY.height;
    if (linkedAxes) {
      setAxisScope({ axis: 'y', value: worldY });
      const near = itemsNearAxis(boxes, 'y', worldY, toleranceY);
      const centerX = crossAxisCenter(near, 'x') ?? (viewport.width / 2 - view.x) / view.zoom;
      applyFocus(centerX, worldY);
      return;
    }
    setViewY(worldY);
  };

  const scheduleYScrub = (clientY: number) => {
    yScrubPointRef.current = clientY;
    if (yScrubFrameRef.current) return;
    yScrubFrameRef.current = requestAnimationFrame(() => {
      yScrubFrameRef.current = 0;
      scrubY(yScrubPointRef.current);
    });
  };

  const focusMark = (id: string) => {
    const canvas = useCanvas.getState();
    if (canvas.locked) return;
    const resource = visible.find((item) => item.id === id);
    if (!resource) return;
    const box = liveBox(resource);
    canvas.select(id);
    canvas.setView({
      x: viewport.width / 2 - (box.x + box.width / 2) * view.zoom,
      y: viewport.height / 2 - (box.y + box.height / 2) * view.zoom,
      zoom: view.zoom,
    });
  };

  if (visible.length === 0) return null;

  const t = clampTransform(mapTransform, width, height);

  return (
    <div className={cn('minimap', expanded && 'minimap-expanded')} data-canvas-ui onPointerDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
      <div className="minimap-tools" data-no-drag>
        <button
          type="button"
          onClick={() => { setLinkedAxes((value) => !value); setAxisScope(null); }}
          title={linkedAxes ? 'Axes linked — both rulers move together' : 'Axes independent — each ruler moves one axis'}
          aria-label={linkedAxes ? 'Axes linked' : 'Axes independent'}
          aria-pressed={linkedAxes}
        >
          {linkedAxes ? <Link2 size={13} /> : <Unlink2 size={13} />}
        </button>
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          title={expanded ? 'Shrink minimap' : 'Enlarge minimap'}
          aria-label={expanded ? 'Shrink minimap' : 'Enlarge minimap'}
        >
          <Maximize2 size={13} />
        </button>
      </div>
      <div className="minimap-map-row">
      {expanded && (
        <div
          ref={axisYRef}
          className="minimap-axis-y"
          style={{ height }}
          role="group"
          tabIndex={0}
          aria-label="Vertical canvas ruler. Drag to scrub, arrow keys to move."
          title={scopedByX ? `Scoped to x ${Math.round(axisScope?.value ?? 0)}` : 'All items'}
          onPointerDown={(event) => {
            if (event.button !== 0 || useCanvas.getState().locked) return;
            try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic or ended pointer */ }
            scrubY(event.clientY);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) scheduleYScrub(event.clientY);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              if (useCanvas.getState().locked) return;
              const delta = (event.key === 'ArrowDown' ? 1 : -1) * (yRuler.step / 2) / view.zoom;
              if (linkedAxes) {
                const centerY = (viewport.height / 2 - view.y) / view.zoom + delta;
                setAxisScope({ axis: 'y', value: centerY });
                const near = itemsNearAxis(boxes, 'y', centerY, toleranceY);
                applyFocus(crossAxisCenter(near, 'x') ?? (viewport.width / 2 - view.x) / view.zoom, centerY);
              } else {
                useCanvas.getState().panBy(0, -delta);
              }
            }
          }}
        >
          <svg className="minimap-axis-y-graduations" width={16} height={height} aria-hidden="true">
            <path className="minimap-ruler-minor-path" d={yRuler.minorPath} />
            <path className="minimap-ruler-major-path" d={yRuler.majorPath} />
          </svg>
          <span className="minimap-axis-y-band" style={{ top: yRuler.bandTop, height: yRuler.bandHeight }} />
          {yRuler.marks.map((mark) => (
            <button
              key={mark.id}
              type="button"
              className="minimap-axis-y-mark"
              style={{ top: mark.top - mark.width / 2, left: mark.left, width: mark.width, background: mark.color }}
              title={mark.title}
              aria-label={`${mark.title}, vertical position ${Math.round(rulerBoundsY.y + (mark.top / height) * rulerBoundsY.height)}`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => focusMark(mark.id)}
            />
          ))}
        </div>
      )}
      <div
        ref={attachSurface}
        className="minimap-surface"
        style={{ width, height }}
        tabIndex={0}
        role="region"
        aria-label="Minimap. Arrow keys pan the view, plus and minus zoom the map, Home fits it, and Enter focuses a window."
        onKeyDown={(event) => {
          const key = event.key.toLowerCase();
          if (key === 'home') {
            event.preventDefault();
            transformRef.current = MAP_FIT;
            setMapTransform(MAP_FIT);
            return;
          }
          if (key === '+' || key === '=') {
            event.preventDefault();
            setMapTransform((current) => clampTransform({ ...current, z: current.z * 1.2 }, width, height));
            return;
          }
          if (key === '-') {
            event.preventDefault();
            setMapTransform((current) => clampTransform({ ...current, z: current.z / 1.2 }, width, height));
            return;
          }
          if (!['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key)) return;
          event.preventDefault();
          event.stopPropagation();
          if (!useCanvas.getState().locked) panByKey(key, event.shiftKey);
        }}
        onDoubleClick={(event) => {
          if ((event.target as Element).closest('.minimap-window')) return;
          transformRef.current = MAP_FIT;
          setMapTransform(MAP_FIT);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || useCanvas.getState().locked) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          stopEdgePan();
          dragRef.current = { x: event.clientX, y: event.clientY, moved: false };
          // At fit zoom a press immediately centres the view on that point.
          if (t.z === 1) navigate(event.clientX, event.clientY);
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const drag = dragRef.current;
          if (!drag) return;
          if (Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) > 3) drag.moved = true;
          const current = transformRef.current;
          if (current.z > 1) {
            // Magnified: dragging pans the map itself, not the canvas.
            const next = clampTransform({ z: current.z, tx: current.tx + (event.clientX - drag.x), ty: current.ty + (event.clientY - drag.y) }, width, height);
            transformRef.current = next;
            setMapTransform(next);
          } else {
            navigate(event.clientX, event.clientY);
            updateEdgePan(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
          }
          drag.x = event.clientX;
          drag.y = event.clientY;
        }}
        onPointerUp={(event) => {
          const drag = dragRef.current;
          dragRef.current = null;
          stopEdgePan();
          // Magnified: a plain click (no drag) still centres the canvas view.
          if (drag && !drag.moved && t.z > 1) navigate(event.clientX, event.clientY);
        }}
        onLostPointerCapture={() => {
          dragRef.current = null;
          stopEdgePan();
        }}
      >
        <div className="minimap-content" style={{ transform: `translate(${t.tx}px, ${t.ty}px) scale(${t.z})` }}>
          <svg className="minimap-groups" width={width} height={height} aria-hidden="true">
            {groupFrames.map((frame) => {
              const box = projectViewport(frame.rect);
              return (
                <rect
                  key={frame.id}
                  className="minimap-group"
                  x={box.left}
                  y={box.top}
                  width={Math.max(MIN_SIZE, box.width)}
                  height={Math.max(MIN_SIZE, box.height)}
                  rx={2}
                  stroke={frame.color}
                  fill={frame.color}
                />
              );
            })}
            {workspace.stacks.filter((stack) => stack.collapsed).map((stack) => {
              const chip = stackChip(stack.anchor, stack.members.length);
              const box = projectViewport(chip);
              return <rect key={stack.id} className="minimap-stack" x={box.left} y={box.top} width={Math.max(MIN_SIZE, box.width)} height={Math.max(MIN_SIZE, box.height)} rx={3} />;
            })}
            {workspace.regions.map((region) => {
              const box = projectViewport(regionDisplayRect(region));
              return (
                <rect
                  key={region.id}
                  className="minimap-region"
                  x={box.left}
                  y={box.top}
                  width={Math.max(MIN_SIZE, box.width)}
                  height={Math.max(MIN_SIZE, box.height)}
                  rx={2}
                  stroke={regionColor(region)}
                  fill={regionColor(region)}
                />
              );
            })}
          </svg>
          {visible.map((resource) => {
            const box = liveBox(resource);
            const floored = box.width * layout.scale < MIN_SIZE || box.height * layout.scale < MIN_SIZE;
            const rect = project(box);
            const showLabel = expanded && rect.width > 48 && rect.height > 20;
            return (
              <div
                key={resource.id}
                className={cn(
                  'minimap-window',
                  `minimap-${resource.type}`,
                  !overlapsView(box) && 'minimap-out',
                  dimmedIds.has(resource.id) && 'minimap-filter-dim',
                  floored && 'minimap-tiny',
                  resource.id === selectedId && 'minimap-selected',
                )}
                style={{
                  ...rect,
                  ...(resource.type === 'card' && resource.color
                    ? { background: `color-mix(in srgb, ${resource.color} 55%, var(--bg-surface))` }
                    : {}),
                }}
                title={resource.title}
                role="button"
                tabIndex={0}
                aria-label={`Focus ${resource.title}`}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    useCanvas.getState().focusResource(resource.id);
                  }
                }}
                onPointerDown={(event) => {
                  if (event.button !== 0 || useCanvas.getState().locked) return;
                  event.stopPropagation();
                  useCanvas.getState().focusResource(resource.id);
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  zoomToResource(resource);
                }}
              >
                {showLabel && <span className="minimap-window-title">{resource.title}</span>}
              </div>
            );
          })}
          <svg className="minimap-links" width={width} height={height} aria-hidden="true">
            {connectorLines.map((line) => {
              const a = projectPoint(line.from);
              const b = projectPoint(line.to);
              return (
                <line
                  key={line.id}
                  className={cn('minimap-link', line.kind && `connector-kind-${line.kind}`, line.selected && 'minimap-link-selected', line.dimmed && 'minimap-filter-dim')}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                />
              );
            })}
          </svg>
          {linkedAxes && expanded && (() => {
            const center = projectPoint({
              x: (viewport.width / 2 - view.x) / view.zoom,
              y: (viewport.height / 2 - view.y) / view.zoom,
            });
            return <div className="minimap-crosshair" style={{ left: center.x, top: center.y }} aria-hidden="true" />;
          })()}
          <div
            className="minimap-viewport"
            style={projectViewport(viewRect)}
            onPointerDown={(event) => {
              if (event.button !== 0 || useCanvas.getState().locked) return;
              event.stopPropagation();
              try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic or ended pointer */ }
              viewportDragRef.current = true;
              navigate(event.clientX, event.clientY);
            }}
            onPointerMove={(event) => {
              if (!viewportDragRef.current) return;
              event.stopPropagation();
              navigate(event.clientX, event.clientY);
            }}
            onPointerUp={(event) => {
              viewportDragRef.current = false;
              event.stopPropagation();
            }}
          />
        </div>
      </div>
      </div>
      {!expanded && (
        <button
          type="button"
          className="minimap-ruler-hint"
          onClick={() => setExpanded(true)}
          title="Enlarge the minimap to show the canvas position ruler"
          aria-label="Show canvas position ruler"
        >
          <Ruler size={12} /> Position ruler
        </button>
      )}
      {expanded && (
        <div className="minimap-ruler" data-no-drag>
          <div
            ref={rulerRef}
            className="minimap-ruler-track"
            role="group"
            tabIndex={0}
            aria-label="Canvas position ruler. Drag to scrub, arrow keys to move."
            onPointerDown={(event) => {
              if (event.button !== 0 || useCanvas.getState().locked) return;
              try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic or ended pointer */ }
              scrubRuler(event.clientX);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) scheduleScrub(event.clientX);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                if (useCanvas.getState().locked) return;
                const delta = (event.key === 'ArrowRight' ? 1 : -1) * (ruler.step / 2) / view.zoom;
                if (linkedAxes) {
                  const centerX = (viewport.width / 2 - view.x) / view.zoom + delta;
                  setAxisScope({ axis: 'x', value: centerX });
                  const near = itemsNearAxis(boxes, 'x', centerX, toleranceX);
                  applyFocus(centerX, crossAxisCenter(near, 'y') ?? (viewport.height / 2 - view.y) / view.zoom);
                } else {
                  useCanvas.getState().panBy(-delta, 0);
                }
              }
            }}
          >
            <svg className="minimap-ruler-graduations" width={width} height={30} aria-hidden="true">
              <path className="minimap-ruler-minor-path" d={ruler.minorPath} />
              <path className="minimap-ruler-major-path" d={ruler.majorPath} />
              {ruler.majorLabels.map((major) => (
                <text key={`major-${major.x}`} x={major.left + 2} y={20}>{formatRulerLabel(major.x - rulerBounds.x)}</text>
              ))}
            </svg>
            <span className="minimap-ruler-band" style={{ left: ruler.bandLeft, width: ruler.bandWidth }} />
            {ruler.marks.map((mark) => (
              <button
                key={mark.id}
                type="button"
                className="minimap-ruler-mark"
                style={{ left: mark.left - mark.width / 2, top: mark.top, width: mark.width, background: mark.color }}
                title={mark.title}
                aria-label={`${mark.title}, canvas position ${Math.round(rulerBounds.x + (mark.left / width) * rulerBounds.width)}`}
                onClick={() => focusMark(mark.id)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    focusMark(mark.id);
                  }
                }}
                onPointerEnter={() => setRulerHover({ left: mark.left, title: mark.title, sub: mark.sub })}
                onPointerLeave={() => setRulerHover(null)}
                onFocus={() => setRulerHover({ left: mark.left, title: mark.title, sub: mark.sub })}
                onBlur={() => setRulerHover(null)}
              />
            ))}
          </div>
          <span className="minimap-ruler-scale">
            {Math.round(ruler.step)} units / division
            {scopedByY && <em> · scoped to y {Math.round(axisScope?.value ?? 0)}</em>}
          </span>
          <span className="sr-only" role="status" aria-live="polite">
            Canvas position {Math.round((rulerViewRect.x + rulerViewRect.width / 2) / ruler.step) * ruler.step}, {ruler.marks.length} item marks.
          </span>
          {rulerHover && (
            <div className="minimap-ruler-tooltip" style={{ left: clamp(rulerHover.left, 4, Math.max(4, width - 174)) }}>
              <strong>{rulerHover.title}</strong>
              <small>{rulerHover.sub}</small>
            </div>
          )}
        </div>
      )}
      <button type="button" className="minimap-close" onClick={() => useCanvas.getState().setMinimapCollapsed(true)} title="Hide minimap (M)" aria-label="Hide minimap">
        <X size={11} />
      </button>
    </div>
  );
}


/** Wrapper keeps the collapsed minimap cheap: no geometry/ruler work when hidden. */
export default function Minimap() {
  const collapsed = useCanvas((state) => state.minimapCollapsed);
  if (collapsed) {
    return (
      <button type="button" data-canvas-ui className="minimap-toggle" onClick={() => useCanvas.getState().setMinimapCollapsed(false)} title="Show minimap (M)" aria-label="Show minimap">
        <MapIcon size={14} />
      </button>
    );
  }
  return <MinimapExpanded />;
}
