'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Crosshair, Expand, MapPinned, Pencil, Plus, X } from 'lucide-react';
import { promptDialog } from '@/store/dialogs';
import { useRegionsPanel } from '@/store/regions-panel';
import { categoryColor, FOLD_MODES, growToFit, regionColor, regionDisplayRect, regionMembers, type FoldMode, type Region } from '@/lib/regions';
import { useLiveRectVersion } from '@/lib/live-rects';
import { cn } from '@/lib/utils';
import { useShallow } from 'zustand/react/shallow';
import { useCanvas, ZOOM_MAX, ZOOM_MIN, activeWorkspace } from '@/store/canvas';

const UNCATEGORISED = 'Uncategorised';

/** Separate table of contents for mapped regions, grouped by user-named category. */
export default function RegionsPanel() {
  const open = useRegionsPanel((state) => state.open);
  const close = useRegionsPanel((state) => state.close);
  const { regions, resources } = useCanvas(useShallow((state) => {
    const workspace = activeWorkspace(state);
    return { regions: workspace.regions, resources: workspace.resources };
  }));
  const viewport = useCanvas((state) => state.viewport);
  const regionTool = useCanvas((state) => state.regionTool);
  const drawCategory = useCanvas((state) => state.regionDrawCategory);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  useLiveRectVersion();

  const grouped = useMemo(() => {
    const map = new Map<string, Region[]>();
    for (const region of regions) {
      const key = region.category || UNCATEGORISED;
      map.set(key, [...(map.get(key) ?? []), region]);
    }
    return [...map.entries()].sort(([a], [b]) =>
      a === UNCATEGORISED ? 1 : b === UNCATEGORISED ? -1 : a.localeCompare(b));
  }, [regions]);
  const categories = grouped.map(([name]) => name).filter((name) => name !== UNCATEGORISED);

  const boxes = useMemo(
    () => resources.map((resource) => ({
      id: resource.id, x: resource.x, y: resource.y, width: resource.width, height: resource.height,
    })),
    [resources],
  );

  if (!open) return null;

  const jump = (region: Region) => {
    const rect = regionDisplayRect(region);
    const zoom = Math.min(
      ZOOM_MAX,
      Math.max(ZOOM_MIN, Math.min((viewport.width - 96) / rect.width, (viewport.height - 96) / rect.height)),
    );
    useCanvas.getState().setView({
      x: viewport.width / 2 - (rect.x + rect.width / 2) * zoom,
      y: viewport.height / 2 - (rect.y + rect.height / 2) * zoom,
      zoom,
    });
    useCanvas.getState().selectMany(regionMembers(region, boxes));
  };

  const rename = async (region: Region) => {
    const title = await promptDialog({ title: 'Rename region', initialValue: region.title, confirmLabel: 'Rename' });
    if (title) useCanvas.getState().updateRegion(region.id, { title });
  };

  const setCategory = async (region: Region) => {
    const category = await promptDialog({
      title: 'Region category',
      initialValue: region.category ?? '',
      placeholder: 'e.g. Evidence (leave empty for none)',
      confirmLabel: 'Save',
    });
    if (category === null) return;
    const name = category.trim().slice(0, 60);
    useCanvas.getState().updateRegion(region.id, { category: name || undefined, color: name ? categoryColor(name) : undefined });
  };

  const renameCategory = async (name: string) => {
    const next = await promptDialog({ title: 'Rename category', initialValue: name, confirmLabel: 'Rename' });
    if (next) useCanvas.getState().renameRegionCategory(name, next);
  };

  const fitRegion = (region: Region) => {
    const grown = growToFit(region, boxes, regions);
    if (grown) useCanvas.getState().updateRegion(region.id, { rect: grown });
  };

  return (
    <aside className="regions-panel" data-canvas-ui aria-label="Mapped regions">
      <header className="regions-head">
        <strong>Mapped regions</strong>
        <button type="button" className="icon-btn icon-btn-sm" onClick={close} title="Close regions" aria-label="Close regions">
          <X size={14} />
        </button>
      </header>
      <p className="regions-hint">Draw a named area on the canvas; items belong to it by position.</p>
      <div className="regions-draw-row">
        <button
          type="button"
          className={cn('btn btn-secondary btn-sm regions-draw', regionTool && 'active')}
          onClick={() => useCanvas.getState().setRegionTool(!regionTool)}
          aria-pressed={regionTool}
        >
          <MapPinned size={13} /> {regionTool ? 'Drag on the canvas…' : 'Draw a region'}
        </button>
        <input
          className="regions-draw-type"
          list="region-categories"
          value={drawCategory}
          onChange={(event) => useCanvas.getState().setRegionDrawCategory(event.target.value)}
          placeholder="Category (optional)"
          aria-label="Category for the next region"
        />
        <datalist id="region-categories">
          {categories.map((name) => <option key={name} value={name} />)}
        </datalist>
      </div>
      <div className="regions-list">
        {grouped.map(([name, regions]) => {
          const isCollapsed = collapsed.has(name);
          const color = regionColor(regions[0]);
          return (
            <section key={name} className="regions-group">
              <div className="regions-group-head">
                <button
                  type="button"
                  className="regions-group-toggle"
                  onClick={() => setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(name)) next.delete(name);
                    else next.add(name);
                    return next;
                  })}
                  aria-expanded={!isCollapsed}
                >
                  {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  <span className="regions-group-dot" style={{ background: color }} />
                  <strong>{name}</strong>
                  <span className="regions-group-count">{regions.length}</span>
                </button>
                {name !== UNCATEGORISED && (
                  <button type="button" className="icon-btn icon-btn-sm" onClick={() => void renameCategory(name)} title="Rename category" aria-label={`Rename category ${name}`}>
                    <Pencil size={11} />
                  </button>
                )}
              </div>
              {!isCollapsed && regions.map((region) => (
                <div key={region.id} className="region-row">
                  <div className="region-row-main">
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm"
                      onClick={() => {
                        if (region.folded) useCanvas.getState().unfoldRegion(region.id);
                        else useCanvas.getState().foldRegion(region.id);
                      }}
                      title={region.folded ? 'Expand region' : 'Fold region'}
                      aria-label={region.folded ? `Expand ${region.title}` : `Fold ${region.title}`}
                    >
                      {region.folded ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                    </button>
                    <button type="button" className="region-jump" onClick={() => jump(region)} title={`Jump to ${region.title}`}>
                      <span className="region-row-title">{region.title}</span>
                      <span className="region-row-sub">{region.category || UNCATEGORISED}{region.folded ? ' · folded' : ''}</span>
                    </button>
                    <span className="region-row-count">{regionMembers(region, boxes).length}</span>
                  </div>
                  <div className="region-row-actions">
                    <select
                      className="region-mode"
                      value={region.foldMode}
                      onChange={(event) => useCanvas.getState().updateRegion(region.id, { foldMode: event.target.value as FoldMode })}
                      title="How this region folds: chip, smart reclaim or paper fold"
                      aria-label={`Fold mode for ${region.title}`}
                    >
                      {FOLD_MODES.map((mode) => <option key={mode} value={mode}>{mode === 'chip' ? 'Chip' : mode === 'reclaim' ? 'Reclaim' : 'Paper'}</option>)}
                    </select>
                    <button type="button" className="icon-btn icon-btn-sm" onClick={() => void setCategory(region)} title="Set category" aria-label={`Set category for ${region.title}`}>
                      <MapPinned size={12} />
                    </button>
                    <button
                      type="button"
                      className={cn('icon-btn icon-btn-sm', region.contain && 'active')}
                      onClick={() => useCanvas.getState().updateRegion(region.id, { contain: !region.contain })}
                      title={region.contain ? 'Contain items in this region' : 'Allow items to leave this region'}
                      aria-label={`Toggle containment for ${region.title}`}
                    >
                      <Crosshair size={12} />
                    </button>
                    <button
                      type="button"
                      className={cn('icon-btn icon-btn-sm', region.autoGrow && 'active')}
                      onClick={() => useCanvas.getState().updateRegion(region.id, { autoGrow: !region.autoGrow })}
                      title="Grow instead of clamping when an item reaches the edge"
                      aria-label={`Toggle auto-grow for ${region.title}`}
                    >
                      <Expand size={12} />
                    </button>
                    <button type="button" className="icon-btn icon-btn-sm" onClick={() => void rename(region)} title="Rename region" aria-label={`Rename ${region.title}`}>
                      <Pencil size={12} />
                    </button>
                    <button type="button" className="icon-btn icon-btn-sm" onClick={() => fitRegion(region)} title="Grow to fit its items" aria-label={`Grow ${region.title} to fit`}>
                      <Plus size={12} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm icon-btn-danger"
                      onClick={() => useCanvas.getState().removeRegion(region.id)}
                      title="Remove region (items stay)"
                      aria-label={`Remove region ${region.title}`}
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </section>
          );
        })}
        {regions.length === 0 && <p className="regions-empty muted">No regions yet. Draw one on the canvas.</p>}
      </div>
    </aside>
  );
}
