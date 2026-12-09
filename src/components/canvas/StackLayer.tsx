'use client';

import React from 'react';
import { Layers3 } from 'lucide-react';
import { stackChip } from '@/lib/stacks';
import { cn } from '@/lib/utils';
import { activeWorkspace, useCanvas } from '@/store/canvas';

/** Compact chips for collapsed stacks; a click fans the cards out or restacks them. */
export default function StackLayer() {
  const stacks = useCanvas((state) => activeWorkspace(state).stacks);
  if (stacks.length === 0) return null;
  return (
    <>
      {stacks.map((stack) => {
        const chip = stackChip(stack.anchor, stack.members.length);
        return (
          <div
            key={stack.id}
            className={cn('stack-chip', !stack.collapsed && 'stack-chip-open')}
            style={{
              transform: `translate(${stack.anchor.x}px, ${stack.collapsed ? stack.anchor.y : stack.anchor.y - 36}px)`,
              width: chip.width,
              height: chip.height,
            }}
            data-canvas-ui
            title={stack.collapsed ? 'Click to fan out the cards' : 'Click to restack the cards'}
          >
            <button
              type="button"
              className="stack-chip-button"
              onClick={(event) => {
                event.stopPropagation();
                useCanvas.getState().toggleStack(stack.id);
              }}
              aria-label={stack.collapsed ? `Fan out ${stack.members.length} stacked cards` : `Restack ${stack.members.length} cards`}
            >
              <Layers3 size={12} />
              {stack.members.length} cards
            </button>
          </div>
        );
      })}
    </>
  );
}
