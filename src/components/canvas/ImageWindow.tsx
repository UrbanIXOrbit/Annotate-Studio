'use client';

import React, { memo, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Maximize2, Minus, Plus } from 'lucide-react';
import { readFileBytes, readExternalFileBytes } from '@/lib/tauri-commands';
import { extensionOf } from '@/lib/utils';
import { activeWorkspace, useCanvas } from '@/store/canvas';

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
};

function ImageWindow({ path, resourceId, title }: { path: string; resourceId: string; title: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const isExternal = useCanvas((state) => activeWorkspace(state).resources.find((r) => r.id === resourceId)?.isExternal ?? false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    setUrl(null);
    setError(null);
    const readFile = isExternal ? readExternalFileBytes : readFileBytes;
    readFile(path)
      .then((bytes) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: MIME[extensionOf(path)] ?? 'application/octet-stream' }));
        setUrl(objectUrl);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, isExternal, reloadKey]);

  if (error) {
    return (
      <div className="cw-state cw-state-error">
        <AlertTriangle size={20} />
        <div>{error}</div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReloadKey((value) => value + 1)}>Retry</button>
      </div>
    );
  }
  if (!url) {
    return (
      <div className="cw-state">
        <Loader2 size={18} className="spin" />
      </div>
    );
  }
  return (
    <div
      className="image-window"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === '+' || event.key === '=') { event.preventDefault(); setZoom((value) => Math.min(8, value * 1.2)); }
        else if (event.key === '-') { event.preventDefault(); setZoom((value) => Math.max(0.1, value / 1.2)); }
        else if (event.key.toLowerCase() === 'f') { event.preventDefault(); setZoom(1); }
      }}
      title="Double-click to zoom · + / - / F when focused"
    >
      <div className="image-window-tools" data-no-drag>
        <button type="button" className="icon-btn icon-btn-sm" onClick={() => setZoom((value) => Math.max(0.1, value / 1.2))} title="Zoom out (-)" aria-label="Zoom out">
          <Minus size={13} />
        </button>
        <span className="image-window-zoom">{Math.round(zoom * 100)}%</span>
        <button type="button" className="icon-btn icon-btn-sm" onClick={() => setZoom((value) => Math.min(8, value * 1.2))} title="Zoom in (+)" aria-label="Zoom in">
          <Plus size={13} />
        </button>
        <button type="button" className="icon-btn icon-btn-sm" onClick={() => setZoom(1)} title="Fit to window (F)" aria-label="Fit to window">
          <Maximize2 size={13} />
        </button>
      </div>
      <div className="image-window-stage" onDoubleClick={() => setZoom((value) => (value === 1 ? 2 : 1))}>
        <img src={url} alt={title} draggable={false} style={{ transform: `scale(${zoom})` }} />
      </div>
    </div>
  );
}

export default memo(ImageWindow);
