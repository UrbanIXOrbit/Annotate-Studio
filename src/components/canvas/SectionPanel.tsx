'use client';

import React, { useMemo } from 'react';
import { ChevronDown, ChevronRight, Crosshair, Pencil, Plus, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useCanvas, ZOOM_MAX, ZOOM_MIN, activeWorkspace } from '@/store/canvas';
import type { Group } from '@/lib/groups';
import { getLiveRect, useLiveRectVersion } from '@/lib/live-rects';
import { useSectionsPanel } from '@/store/sections-panel';
import { promptDialog } from '@/store/dialogs';
import { cn } from '@/lib/utils';

/** Table of contents for canvas sections: jump to a named rectangle or collapse it. */
export default function SectionPanel() {
  const open = useSectionsPanel((state) => state.open);
  const close = useSectionsPanel((state) => state.close);
  const { groups, resources } = useCanvas(useShallow((state) => {
    const workspace = activeWorkspace(state);
    return { groups: workspace.groups, resources: workspace.resources };
  }));
  useLiveRectVersion();
  const viewport = useCanvas((state) => state.viewport);
  const selectedIds = useCanvas((state) => state.selectedIds);

  const sections = useMemo(
    () => groups.filter((group) => group.section),
    [groups],
  );

  if (!open) return null;

  const jump = (section: Group) => {
    const boxes = section.members
      .map((id) => resources.find((resource) => resource.id === id))
      .filter((resource): resource is NonNullable<typeof resource> => !!resource && !resource.minimized)
      .map((resource) => getLiveRect(resource.id) ?? resource);
    if (boxes.length === 0) return;
    const x = Math.min(...boxes.map((box) => box.x));
    const y = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.width));
    const bottom = Math.max(...boxes.map((box) => box.y + box.height));
    const width = Math.max(1, right - x);
    const height = Math.max(1, bottom - y);
    const zoom = Math.min(
      ZOOM_MAX,
      Math.max(ZOOM_MIN, Math.min((viewport.width - 96) / width, (viewport.height - 96) / height)),
    );
    useCanvas.getState().setView({
      x: viewport.width / 2 - (x + width / 2) * zoom,
      y: viewport.height / 2 - (y + height / 2) * zoom,
      zoom,
    });
    useCanvas.getState().selectMany(section.members);
  };

  const rename = async (section: Group) => {
    const name = await promptDialog({ title: 'Rename section', initialValue: section.title, confirmLabel: 'Rename' });
    if (name) useCanvas.getState().renameGroup(section.id, name);
  };

  const createFromSelection = async () => {
    const ids = useCanvas.getState().selectedIds;
    if (ids.length === 0) return;
    const name = await promptDialog({ title: 'Name this section', placeholder: 'e.g. Chapter 1', confirmLabel: 'Create' });
    if (name) useCanvas.getState().createSection(ids, name);
  };

  return (
    <aside className="sections-panel" data-canvas-ui aria-label="Canvas sections">
      <header className="sections-head">
        <strong>Sections</strong>
        <button type="button" className="icon-btn icon-btn-sm" onClick={close} title="Close sections" aria-label="Close sections">
          <X size={14} />
        </button>
      </header>
      <p className="sections-hint">Name a group as a section to see it here. Click a section to jump to it.</p>
      {sections.length === 0 ? (
        <p className="sections-empty muted">No sections yet.</p>
      ) : (
        <div className="sections-list">
          {sections.map((section) => (
            <div key={section.id} className="section-row">
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                onClick={() => useCanvas.getState().toggleGroupCollapsed(section.id)}
                title={section.collapsed ? 'Expand section' : 'Collapse section'}
                aria-label={section.collapsed ? `Expand ${section.title}` : `Collapse ${section.title}`}
              >
                {section.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              </button>
              <button type="button" className="section-jump" onClick={() => jump(section)} title={`Jump to ${section.title}`}>
                <span className="section-dot" style={{ background: section.color }} />
                <span className="section-name">{section.title}</span>
                <span className="section-count">{section.members.length}</span>
              </button>
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => void rename(section)} title="Rename section" aria-label={`Rename ${section.title}`}>
                <Pencil size={13} />
              </button>
              <button
                type="button"
                className="icon-btn icon-btn-sm icon-btn-danger"
                onClick={() => useCanvas.getState().toggleGroupSection(section.id)}
                title="Remove from sections"
                aria-label={`Remove ${section.title} from sections`}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        className="btn btn-secondary btn-sm sections-create"
        disabled={selectedIds.length === 0}
        onClick={() => void createFromSelection()}
        title="Turn the selected windows into a named section"
      >
        <Plus size={13} /> Section from selection
      </button>
    </aside>
  );
}
