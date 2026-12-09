'use client';

import React, { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Crosshair, MapPinned, Play, Plus, Trash2 } from 'lucide-react';
import Popover from '@/components/ui/Popover';
import { promptDialog } from '@/store/dialogs';
import { uid } from '@/lib/utils';
import type { PresentationStop } from '@/lib/presentation';
import { useShallow } from 'zustand/react/shallow';
import { useCanvas, activeWorkspace } from '@/store/canvas';

/** Editor for the ordered stops of a board's guided tour. */
export default function PresentationPanel() {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const { presentationStops, regions } = useCanvas(useShallow((state) => {
    const workspace = activeWorkspace(state);
    return { presentationStops: workspace.presentationStops, regions: workspace.regions };
  }));
  const stops = presentationStops;
  const selectedIds = useCanvas((state) => state.selectedIds);
  const presenting = useCanvas((state) => state.presentation.open);
  const boardView = useCanvas((state) => state.boardView);

  const add = async (target: PresentationStop['target'], suggested: string) => {
    const title = await promptDialog({ title: 'Presentation stop', initialValue: suggested, confirmLabel: 'Add stop' });
    if (!title) return;
    useCanvas.getState().addPresentationStop({ id: uid(), title, target });
  };

  const addSelection = () => {
    if (selectedIds.length === 0) return;
    void add({ kind: 'items', ids: [...selectedIds] }, `Stop ${stops.length + 1}`);
  };
  const addRegion = (regionId: string, name: string) => {
    const region = regions.find((item) => item.id === regionId);
    if (!region) return;
    void add({ kind: 'rect', rect: region.rect }, name);
  };

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="toolbar-btn"
        onClick={() => setOpen((value) => !value)}
        title={boardView === 'table' ? 'Switch to Map view to present' : 'Guided tour stops'}
        aria-label="Guided tour stops"
        aria-expanded={open}
        disabled={boardView === 'table'}
      >
        <Play size={14} />
        <span className="toolbar-label">Present</span>
      </button>
      <Popover anchorRef={anchor} open={open} onClose={() => setOpen(false)} width={360}>
        <div className="presentation-panel">
          <header>
            <strong>Guided tour</strong>
          </header>
          <p className="presentation-hint">Add stops in order. The camera moves itself between them.</p>
          <div className="presentation-add">
            <button type="button" className="btn btn-secondary btn-sm" disabled={selectedIds.length === 0} onClick={addSelection}>
              <Plus size={12} /> Selection
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void add({ kind: 'board' }, 'Whole canvas')}>
              <Plus size={12} /> Whole canvas
            </button>
          </div>
          {regions.length > 0 && (
            <div className="presentation-regions">
              {regions.map((region) => (
                <button key={region.id} type="button" onClick={() => addRegion(region.id, region.title)}>
                  <MapPinned size={11} /> {region.title}
                </button>
              ))}
            </div>
          )}
          <div className="presentation-list">
            {stops.length === 0 && <p className="muted">No stops yet.</p>}
            {stops.map((stop, index) => {
              return (
                <div key={stop.id} className="presentation-row">
                  <span className="presentation-index">{index + 1}</span>
                  <div className="presentation-fields">
                    <input
                      className="input"
                      value={stop.title}
                      aria-label={`Stop ${index + 1} title`}
                      onChange={(event) => useCanvas.getState().updatePresentationStop(stop.id, { title: event.target.value })}
                    />
                    <textarea
                      className="input"
                      value={stop.note ?? ''}
                      placeholder="Speaker note…"
                      aria-label={`Stop ${index + 1} note`}
                      onChange={(event) => useCanvas.getState().updatePresentationStop(stop.id, { note: event.target.value })}
                    />
                    <span className="presentation-target">
                      {stop.target.kind === 'items'
                        ? `${stop.target.ids.length} item${stop.target.ids.length === 1 ? '' : 's'}`
                        : stop.target.kind === 'rect' ? 'Region area' : 'Whole canvas'}
                    </span>
                  </div>
                  <div className="presentation-row-actions">
                    <button type="button" className="icon-btn icon-btn-sm" disabled={index === 0} onClick={() => useCanvas.getState().movePresentationStop(stop.id, -1)} title="Move up" aria-label="Move stop up"><ArrowUp size={11} /></button>
                    <button type="button" className="icon-btn icon-btn-sm" disabled={index === stops.length - 1} onClick={() => useCanvas.getState().movePresentationStop(stop.id, 1)} title="Move down" aria-label="Move stop down"><ArrowDown size={11} /></button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm"
                      disabled={selectedIds.length === 0}
                      onClick={() => useCanvas.getState().updatePresentationStop(stop.id, { target: { kind: 'items', ids: [...selectedIds] } })}
                      title="Retarget this stop to the current selection"
                      aria-label={`Retarget stop ${index + 1} to the selection`}
                    >
                      <Crosshair size={11} />
                    </button>
                    <button type="button" className="icon-btn icon-btn-sm icon-btn-danger" onClick={() => useCanvas.getState().removePresentationStop(stop.id)} title="Remove stop" aria-label="Remove stop"><Trash2 size={11} /></button>
                  </div>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm presentation-start"
            disabled={stops.length === 0 || presenting}
            onClick={() => {
              useCanvas.getState().setPresentation({ open: true, index: 0 });
              setOpen(false);
            }}
          >
            <Play size={12} /> Start presentation
          </button>
        </div>
      </Popover>
    </>
  );
}
