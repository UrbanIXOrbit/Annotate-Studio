'use client';

import React from 'react';
import Dialog from '@/components/ui/Dialog';
import type { Layout } from '@/lib/arrange';
import { cn } from '@/lib/utils';
import { useCanvas } from '@/store/canvas';
import { useSmartArrange } from '@/store/smart-arrange';

const LAYOUTS: Array<{ id: Layout; label: string; hint: string }> = [
  { id: 'grid', label: 'Grid', hint: 'Balanced rows and columns' },
  { id: 'row', label: 'Row', hint: 'Side by side' },
  { id: 'column', label: 'Column', hint: 'One below another' },
  { id: 'flow', label: 'Flow', hint: 'Wrapped reading order' },
];

/** Choose how a connected cluster is arranged, and whether to create a group. */
export default function SmartArrangeDialog() {
  const { open, seedId, layout, withGroup, close, setLayout, setWithGroup } = useSmartArrange();
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Smart arrange linked cluster"
      width={420}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>Cancel</button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!seedId}
            onClick={() => {
              if (seedId) useCanvas.getState().arrangeCluster(seedId, layout, withGroup);
              close();
            }}
          >
            Arrange
          </button>
        </>
      }
    >
      <p className="muted">Only the items connected to this one will move. The layout is placed clear of other items.</p>
      <div className="smart-layout-options">
        {LAYOUTS.map((option) => (
          <button
            key={option.id}
            type="button"
            className={cn('smart-layout-option', layout === option.id && 'active')}
            onClick={() => setLayout(option.id)}
          >
            <strong>{option.label}</strong>
            <small>{option.hint}</small>
          </button>
        ))}
      </div>
      <label className="smart-layout-check">
        <input type="checkbox" checked={withGroup} onChange={(event) => setWithGroup(event.target.checked)} />
        Create a group for this cluster
      </label>
    </Dialog>
  );
}
