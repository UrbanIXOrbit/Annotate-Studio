'use client';

import React, { useEffect } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { activeWorkspace, hiddenResourceIds, useCanvas } from '@/store/canvas';
import { getLiveRect } from '@/lib/live-rects';
import { boundsOfBoxes, interpolateView, setInterpolationViewport, viewForRect, type TourBox } from '@/lib/presentation';

/** Drives the camera through the board's stops and shows the speaker note. */
export default function PresentationOverlay() {
  const presenting = useCanvas((state) => state.presentation);
  const viewport = useCanvas((state) => state.viewport);
  const { presentationStops } = useCanvas(useShallow((state) => {
    const workspace = activeWorkspace(state);
    return { presentationStops: workspace.presentationStops };
  }));
  const stop = presentationStops[presenting.index];

  useEffect(() => {
    if (!presenting.open || !stop) return;
    const state = useCanvas.getState();
    const current = activeWorkspace(state);
    const hidden = hiddenResourceIds(current);
    const boxes = current.resources
      .filter((resource) => !resource.minimized && !hidden.has(resource.id))
      .map((resource) => {
        const box = getLiveRect(resource.id) ?? resource;
        return { id: resource.id, x: box.x, y: box.y, width: box.width, height: box.height };
      });
    let rect: TourBox | null = null;
    if (stop.target.kind === 'rect') rect = stop.target.rect;
    else if (stop.target.kind === 'items') rect = boundsOfBoxes(boxes.filter((box) => stop.target.kind === 'items' && stop.target.ids.includes(box.id)));
    else rect = boundsOfBoxes(boxes);
    if (!rect) return;

    const from = { ...current.view };
    const to = viewForRect(rect, viewport);
    setInterpolationViewport(viewport);
    const start = performance.now();
    const duration = 650;
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      useCanvas.getState().setView(interpolateView(from, to, progress));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [presenting.open, presenting.index, stop, viewport.width, viewport.height]);

  useEffect(() => {
    if (!presenting.open) return;
    const go = (delta: number) => {
      const count = activeWorkspace(useCanvas.getState()).presentationStops.length;
      const index = Math.min(Math.max(0, presenting.index + delta), Math.max(0, count - 1));
      useCanvas.getState().setPresentation({ open: true, index });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        event.stopPropagation();
        go(1);
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        event.stopPropagation();
        go(-1);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        useCanvas.getState().setPresentation({ open: false, index: 0 });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [presenting.open, presenting.index]);

  if (!presenting.open || !stop) return null;
  const total = presentationStops.length;
  return (
    <div className="presentation-overlay" data-canvas-ui>
      <div className="presentation-progress">{presenting.index + 1} / {total}</div>
      <strong className="presentation-title">{stop.title}</strong>
      {stop.note && <p className="presentation-note">{stop.note}</p>}
      <div className="presentation-controls">
        <button type="button" disabled={presenting.index === 0} onClick={() => useCanvas.getState().setPresentation({ open: true, index: presenting.index - 1 })} aria-label="Previous stop">
          <ArrowLeft size={14} /> Previous
        </button>
        <button type="button" disabled={presenting.index >= total - 1} onClick={() => useCanvas.getState().setPresentation({ open: true, index: presenting.index + 1 })} aria-label="Next stop">
          Next <ArrowRight size={14} />
        </button>
        <button type="button" onClick={() => useCanvas.getState().setPresentation({ open: false, index: 0 })} aria-label="Exit presentation">
          <X size={14} /> Exit
        </button>
      </div>
    </div>
  );
}
