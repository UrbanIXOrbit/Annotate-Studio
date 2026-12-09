'use client';

import React from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { activeWorkspace, useCanvas } from '@/store/canvas';

/** Ghost chips for items the user hid, so they stay findable and restorable. */
export default function HiddenItemsLayer() {
  // Pan only changes view.x/y; subscribing to the whole workspace would
  // re-render every ghost on every pan frame.
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const hidden = resources.filter((resource) => resource.userHidden);
  if (hidden.length === 0) return null;

  return (
    <>
      {hidden.map((resource) => (
        <div
          key={resource.id}
          className="cw-hidden-ghost"
          style={{ transform: `translate(${resource.x}px, ${resource.y}px)`, zIndex: resource.pinned ? 900_000 : resource.z }}
          data-canvas-ui
          title={`Hidden: ${resource.title}`}
        >
          <EyeOff size={12} className="cw-hidden-ghost-eye" aria-hidden="true" />
          <span className="cw-hidden-ghost-title">{resource.title}</span>
          {resource.lockedByUser && <Lock size={10} />}
          <button
            type="button"
            className="cw-hidden-ghost-restore"
            onClick={(event) => {
              event.stopPropagation();
              useCanvas.getState().toggleItemFlag(resource.id, 'userHidden');
            }}
            title="Show this item again"
            aria-label={`Show ${resource.title} again`}
          >
            <Eye size={11} /> Show
          </button>
        </div>
      ))}
    </>
  );
}
