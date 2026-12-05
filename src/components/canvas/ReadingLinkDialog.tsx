'use client';

import React from 'react';
import { BookOpen, FileText, Link2, Unlink2 } from 'lucide-react';
import Dialog from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import { activeWorkspace, useCanvas } from '@/store/canvas';
import { useReadingLink } from '@/store/reading-link';
import { useReadingLinkDialog } from '@/store/reading-link-dialog';

/** Choose which other reader should follow this one's scroll position. */
export default function ReadingLinkDialog() {
  const { open, sourceId, close } = useReadingLinkDialog();
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const source = resources.find((resource) => resource.id === sourceId);
  const partnerId = sourceId ? useReadingLink.getState().partner(sourceId) : null;
  const paused = useReadingLink((state) => state.isPaused(sourceId ?? ''));
  const readers = resources.filter((resource) =>
    (resource.type === 'pdf' || resource.type === 'book') && resource.id !== sourceId && !resource.minimized);

  return (
    <Dialog open={open} onClose={close} title="Link scroll" width={420}
      footer={<button type="button" className="btn btn-ghost" onClick={close}>Close</button>}>
      <p className="muted">Choose another PDF or book on this canvas. Both windows will move to the same reading position as you scroll.</p>
      {paused && <p className="reading-link-paused">Link paused at the end — scroll either window to resume.</p>}
      {partnerId && (
        <div className="reading-link-current">
          <Link2 size={13} />
          <span>Linked with <strong>{resources.find((resource) => resource.id === partnerId)?.title ?? 'another reader'}</strong></span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
            useReadingLink.getState().unlink(sourceId!);
            close();
          }}>
            <Unlink2 size={12} /> Unlink
          </button>
        </div>
      )}
      <div className="reading-link-list">
        {readers.length === 0 && <p className="muted">No other PDF or book windows are open on this canvas.</p>}
        {readers.map((resource) => (
          <button
            key={resource.id}
            type="button"
            className={cn('reading-link-row', partnerId === resource.id && 'active')}
            onClick={() => {
              if (sourceId) useReadingLink.getState().link(sourceId, resource.id);
              close();
            }}
          >
            {resource.type === 'pdf' ? <FileText size={14} /> : <BookOpen size={14} />}
            <span className="reading-link-title">{resource.title}</span>
            <span className="reading-link-type">{resource.type === 'pdf' ? 'PDF' : 'Book'}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
