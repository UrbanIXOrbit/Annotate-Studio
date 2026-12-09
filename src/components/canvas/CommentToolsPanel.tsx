'use client';

import React, { useRef, useState } from 'react';
import { Link2, MapPin, MessageSquare } from 'lucide-react';
import Popover from '@/components/ui/Popover';
import { cn } from '@/lib/utils';
import { activeWorkspace, useCanvas } from '@/store/canvas';

/** Just a trigger: place a comment on the canvas, optionally linked to an item. */
export default function CommentToolsPanel() {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const commentTool = useCanvas((state) => state.commentTool);
  const selectedId = useCanvas((state) => state.selectedId);
  const cards = resources.filter((resource) => resource.type !== 'comment');

  const place = (linkedTo?: string) => {
    const id = useCanvas.getState().addComment(linkedTo ? { linkedTo } : {});
    useCanvas.getState().setCommentTool(false);
    useCanvas.getState().select(id);
    if (linkedTo) useCanvas.getState().focusResource(id);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={cn('toolbar-btn', (open || commentTool) && 'toolbar-btn-active')}
        onClick={() => setOpen((value) => !value)}
        title="Add a comment on the canvas"
        aria-label="Add a comment on the canvas"
        aria-expanded={open}
      >
        <MessageSquare size={14} />
        <span className="toolbar-label">Comment</span>
      </button>
      <Popover anchorRef={anchor} open={open} onClose={() => setOpen(false)} width={300}>
        <div className="comment-tools">
          <strong>Add a comment</strong>
          <button type="button" className={cn('comment-tool-row', commentTool && 'active')} onClick={() => {
            useCanvas.getState().setCommentTool(true);
            setOpen(false);
          }}>
            <MapPin size={13} />
            <span><b>Place on canvas</b><small>Click anywhere to drop a movable comment</small></span>
          </button>
          <button type="button" className="comment-tool-row" disabled={!selectedId} onClick={() => place(selectedId ?? undefined)}>
            <Link2 size={13} />
            <span><b>Attach to selected item</b><small>{selectedId ? 'Follows the item when it moves' : 'Select an item first'}</small></span>
          </button>
          <div className="comment-tool-links">
            <small>Or link to an item:</small>
            {cards.slice(0, 12).map((resource) => (
              <button key={resource.id} type="button" onClick={() => place(resource.id)}>{resource.title}</button>
            ))}
          </div>
        </div>
      </Popover>
    </>
  );
}
