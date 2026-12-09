'use client';

import React, { useMemo } from 'react';
import { BookOpen, FileText, Film, Headphones, Image as ImageIcon, LayoutDashboard, MessageSquare, Mic, Newspaper, NotebookPen, StickyNote, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useCanvas, activeWorkspace } from '@/store/canvas';

const ICONS = {
  pdf: <FileText size={13} />,
  note: <NotebookPen size={13} />,
  image: <ImageIcon size={13} />,
  card: <StickyNote size={13} />,
  book: <BookOpen size={13} />,
  audiobook: <Headphones size={13} />,
  video: <Film size={13} />,
  article: <Newspaper size={13} />,
  recorder: <Mic size={13} />,
  board: <LayoutDashboard size={13} />,
  comment: <MessageSquare size={13} />,
};

export default function MinimizedDock() {
  const { resources } = useCanvas(useShallow((state) => {
    const workspace = activeWorkspace(state);
    return { resources: workspace.resources };
  }));
  const minimized = useMemo(() => resources.filter((r) => r.minimized), [resources]);
  if (minimized.length === 0) return null;
  return (
    <div className="minimized-dock" data-canvas-ui onPointerDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
      {minimized.map((resource) => (
        <div key={resource.id} className={`dock-chip dock-chip-${resource.type}`}>
          <button type="button" className="dock-chip-main" onClick={() => useCanvas.getState().focusResource(resource.id)} title={`Restore ${resource.title}`} aria-label={`Restore ${resource.title}`}>
            {ICONS[resource.type]}
            <span dir="auto">{resource.title}</span>
          </button>
          <button type="button" className="dock-chip-close" onClick={() => useCanvas.getState().closeResource(resource.id)} title={`Close ${resource.title}`} aria-label={`Close ${resource.title}`}>
            <X size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}
