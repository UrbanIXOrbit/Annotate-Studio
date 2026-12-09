'use client';

import React, { useState } from 'react';
import { Link2, Plus, Trash2, Unlink } from 'lucide-react';
import { uid } from '@/lib/utils';
import { activeWorkspace, useCanvas } from '@/store/canvas';

/** A movable comment element holding a series of text blocks. */
export default function CommentWindow({ id }: { id: string }) {
  const resource = useCanvas((state) => activeWorkspace(state).resources.find((item) => item.id === id));
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  if (!resource) return null;
  const blocks = resource.commentBlocks ?? [];
  const linked = resource.linkedTo ? resources.find((item) => item.id === resource.linkedTo) : undefined;

  const save = (blockId: string, text: string) => {
    const next = blocks.map((block) => (block.id === blockId ? { ...block, text } : block));
    useCanvas.getState().updateResource(id, { commentBlocks: next }, true);
  };
  const addBlock = () => {
    useCanvas.getState().updateResource(id, {
      commentBlocks: [...blocks, { id: uid(), text: '', createdAt: Date.now() }],
    }, true);
  };
  const removeBlock = (blockId: string) => {
    useCanvas.getState().updateResource(id, {
      commentBlocks: blocks.filter((block) => block.id !== blockId),
    }, true);
  };

  return (
    <div className="comment-window" onPointerDown={(event) => event.stopPropagation()}>
      <div className="comment-window-head">
        {linked ? (
          <button
            type="button"
            className="comment-link"
            onClick={() => useCanvas.getState().focusResource(linked.id)}
            title={`Linked to ${linked.title}`}
          >
            <Link2 size={11} /> {linked.title}
          </button>
        ) : <span className="comment-link muted"><Unlink size={11} /> Free comment</span>}
        {resource.linkedTo && (
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            onClick={() => useCanvas.getState().updateResource(id, { linkedTo: undefined, linkOffset: undefined }, true)}
            title="Unlink from item"
            aria-label="Unlink comment"
          >
            <Unlink size={11} />
          </button>
        )}
      </div>
      <div className="comment-blocks">
        {blocks.map((block, index) => (
          <div key={block.id} className="comment-block">
            <span className="comment-block-index">{index + 1}</span>
            <textarea
              className="comment-block-text"
              value={drafts[block.id] ?? block.text}
              placeholder={index === 0 ? 'Write a comment…' : 'Continue the series…'}
              onChange={(event) => setDrafts((current) => ({ ...current, [block.id]: event.target.value }))}
              onBlur={(event) => {
                const text = event.target.value;
                if (text !== block.text) save(block.id, text);
                setDrafts((current) => {
                  const next = { ...current };
                  delete next[block.id];
                  return next;
                });
              }}
            />
            <button
              type="button"
              className="icon-btn icon-btn-sm icon-btn-danger"
              onClick={() => removeBlock(block.id)}
              title="Remove this block"
              aria-label="Remove comment block"
            >
              <Trash2 size={11} />
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="comment-add-block" onClick={addBlock}>
        <Plus size={12} /> Add another comment
      </button>
    </div>
  );
}
