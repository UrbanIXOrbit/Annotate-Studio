'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Copy, FilePlus2, Film, Headphones, ImagePlus, LayoutGrid, Lock, Mic, Newspaper, NotebookPen, Sparkles, StickyNote, Unlock, Upload } from 'lucide-react';
import CanvasWindow from './CanvasWindow';
import HiddenItemsLayer from './HiddenItemsLayer';
import RegionLayer from './RegionLayer';
import StackLayer from './StackLayer';
import ConnectorLayer from './ConnectorLayer';
import GroupLayer from './GroupLayer';
import AlignmentGuides from './AlignmentGuides';
import ArrangePreview from './ArrangePreview';
import SelectionToolbar from './SelectionToolbar';
import CardsNoteHost from './CardsNoteHost';
import Minimap from './Minimap';
import MinimizedDock from './MinimizedDock';
import { openContextMenu } from '@/components/ui/ContextMenu';
import { promptDialog } from '@/store/dialogs';
import { useRegionsPanel } from '@/store/regions-panel';
import { activeWorkspace, hiddenResourceIds, renderableResourceIds, screenToWorld, softHiddenIds, useCanvas, type CanvasStore } from '@/store/canvas';
import { useApp } from '@/store/app';
import { toast } from '@/store/toast';
import { useConnectUi } from '@/store/connect';
import { webviewZoomFactor } from '@/store/settings';
import { isTauri } from '@/lib/tauri-commands';
import { addWebArticle, createNewNote, filePathsFromDataTransfer, importBrowserFiles, importPaths, pickAndImport } from '@/lib/workspace-actions';
import { canvasPointer, trackCanvasPointer } from '@/lib/canvas-pointer';
import { LAYOUT } from '@/lib/layout';
import { capturePointer, cn, isEditableTarget, isModalOpen } from '@/lib/utils';
import { dispatchWindowKey, isContentWindow, setContentWindow } from '@/lib/window-keys';
import { alignIds, closeSelectedCards, distributeIds, groupSelection, nudgeSelection, tidyWorkspace, ungroupSelection } from '@/lib/group-actions';

function gridStep(zoom: number): number {
  let step = LAYOUT.gap * zoom;
  while (step < 12) step *= 4;
  return step;
}

function wheelDelta(event: WheelEvent, pageSize: number): { dx: number; dy: number } {
  const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pageSize : 1;
  return { dx: event.deltaX * factor, dy: event.deltaY * factor };
}

function isBackground(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-window-id], [data-canvas-ui], button, a, input, textarea')) return false;
  return target.closest('[data-canvas-surface]') !== null;
}

function isFrozen(state: CanvasStore): boolean {
  return state.locked || activeWorkspace(state).resources.some((r) => r.maximized && !r.minimized);
}

function dropPointToClient(position: { x: number; y: number }): { x: number; y: number } {
  const physical = /Windows/i.test(navigator.userAgent);
  const divisor = physical ? window.devicePixelRatio || 1 : webviewZoomFactor();
  return { x: position.x / divisor, y: position.y / divisor };
}

export default function CanvasViewport() {
  const containerRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const movingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const spaceRef = useRef(false);
  const panPointer = useRef<number | null>(null);
  const locked = useCanvas((state) => state.locked);
  const hydrated = useCanvas((state) => state.hydrated);
  const viewport = useCanvas((state) => state.viewport);
  const view = useCanvas((state) => activeWorkspace(state).view);
  // Do not subscribe the canvas shell to every resource object. It only needs
  // these two display facts; each CanvasWindow reads its own resource by ID.
  const [visibleCount, maximized] = useCanvas(
    useShallow((state) => {
      const resources = activeWorkspace(state).resources;
      return [resources.filter((resource) => !resource.minimized).length, resources.some((resource) => resource.maximized)] as const;
    }),
  );
  const [panning, setPanning] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [dropActive, setDropActive] = useState(false);

  const markMoving = useCallback(() => {
    const world = worldRef.current;
    if (!world) return;
    world.classList.add('is-moving');
    if (movingTimer.current) clearTimeout(movingTimer.current);
    movingTimer.current = setTimeout(() => world.classList.remove('is-moving'), 180);
  }, []);

  const clientToWorld = useCallback((clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const current = activeWorkspace(useCanvas.getState()).view;
    if (!rect) return { x: 0, y: 0 };
    return screenToWorld(current, { x: clientX - rect.left, y: clientY - rect.top });
  }, []);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      useCanvas.getState().setViewport({ width: Math.round(rect.width), height: Math.round(rect.height) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      const state = useCanvas.getState();
      if (state.presentation.open) return;
      const current = activeWorkspace(state);
      const frozen = isFrozen(state);
      const { dx, dy } = wheelDelta(event, element.clientHeight);
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        if (frozen) return;
        const rect = element.getBoundingClientRect();
        const factor = Math.min(2, Math.max(0.5, Math.exp(-dy * 0.0018)));
        state.zoomAt(current.view.zoom * factor, { x: event.clientX - rect.left, y: event.clientY - rect.top });
        markMoving();
        return;
      }
      if (!isBackground(event.target) || frozen) return;
      event.preventDefault();
      const horizontal = event.shiftKey && dx === 0;
      // Keep wheel panning at a constant screen speed regardless of zoom: after
      // "fit all" the zoom can be 0.1, where raw world deltas barely move.
      const factor = 1 / Math.max(0.1, current.view.zoom);
      state.panBy(
        -(horizontal ? dy : dx) * factor,
        -(horizontal ? 0 : dy) * factor,
      );
      markMoving();
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [markMoving]);

  /** Remember where the pointer last was over the canvas surface, so creation
   * paths can drop new items at the pointer ("insert at pointer"). Window-level
   * listener: moves over windows inside the surface count, moves over overlays
   * (toolbar, chat dock) do not update the remembered spot. */
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-canvas-surface]')) return;
      const surface = containerRef.current;
      if (!surface) return;
      trackCanvasPointer(event.clientX, event.clientY, surface.getBoundingClientRect());
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  const startPan = useCallback(
    (event: React.PointerEvent) => {
      const state = useCanvas.getState();
      if (panPointer.current !== null || isFrozen(state)) return false;
      const element = containerRef.current;
      if (!element) return false;
      event.preventDefault();
      const pointerId = event.pointerId;
      panPointer.current = pointerId;
      capturePointer(element, pointerId);
      const start = { x: event.clientX, y: event.clientY };
      const origin = activeWorkspace(state).view;
      let frame = 0;
      let latest = start;
      setPanning(true);
      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        latest = { x: e.clientX, y: e.clientY };
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          useCanvas.getState().setView({ x: origin.x + latest.x - start.x, y: origin.y + latest.y - start.y, zoom: origin.zoom });
          markMoving();
        });
      };
      const onEnd = (e?: Event) => {
        if (e && 'pointerId' in e && (e as PointerEvent).pointerId !== pointerId) return;
        if (frame) cancelAnimationFrame(frame);
        useCanvas.getState().setView({ x: origin.x + latest.x - start.x, y: origin.y + latest.y - start.y, zoom: origin.zoom });
        element.removeEventListener('pointermove', onMove);
        element.removeEventListener('pointerup', onEnd);
        element.removeEventListener('pointercancel', onEnd);
        element.removeEventListener('lostpointercapture', onEnd);
        window.removeEventListener('blur', onEnd);
        panPointer.current = null;
        setPanning(false);
      };
      element.addEventListener('pointermove', onMove);
      element.addEventListener('pointerup', onEnd);
      element.addEventListener('pointercancel', onEnd);
      element.addEventListener('lostpointercapture', onEnd);
      window.addEventListener('blur', onEnd);
      return true;
    },
    [markMoving],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (useApp.getState().currentView !== 'canvas' || event.defaultPrevented || isModalOpen()) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.dialog-overlay, .popover, .context-menu')) return;
      const state = useCanvas.getState();
      if (state.presentation.open) return;
      const focusedWindow = target?.closest('[data-window-id]')?.getAttribute('data-window-id') ?? null;
      const windowId = focusedWindow ?? state.selectedId;
      if (dispatchWindowKey(windowId, event, focusedWindow !== null || isContentWindow(windowId))) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (isEditableTarget(event.target)) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && key === 'd') {
        event.preventDefault();
        if (state.selectedIds.length > 0) state.duplicateResources(state.selectedIds);
        return;
      }
      const current = activeWorkspace(state);
      const frozen = isFrozen(state);
      let handled = true;
      const onControl = !!target?.closest('button, a[href], [role="button"], [role="menuitem"], input, select, textarea');
      if (event.code === 'Space' && !mod && !onControl) {
        if (!event.repeat) {
          spaceRef.current = true;
          setSpaceHeld(true);
        }
      } else if (event.code === 'Space' && onControl) {
        handled = false;
      } else if (mod && key === 'z' && !event.shiftKey) state.undo();
      else if (mod && (key === 'y' || (key === 'z' && event.shiftKey))) state.redo();
      else if (mod && (key === '=' || key === '+')) {
        if (!frozen) state.zoomAt(current.view.zoom * 1.2);
      } else if (mod && key === '-') {
        if (!frozen) state.zoomAt(current.view.zoom / 1.2);
      } else if (mod && key === '0') {
        if (!frozen) state.resetZoom();
      } else if (event.shiftKey && !mod && event.code === 'Digit1' && !frozen) state.fitToContent();
      else if (event.shiftKey && !mod && event.code === 'Digit2' && !frozen && state.selectedId) state.fitToContent([state.selectedId]);
      else if (key === 'escape') {
        if (current.resources.some((r) => r.maximized)) state.exitMaximize();
        else if (state.selectedConnectorId) state.selectConnector(null);
        else if (state.selectedId) state.select(null);
        else handled = false;
      } else if ((key === 'delete' || key === 'backspace') && !mod && state.selectedConnectorId) {
        state.removeConnector(state.selectedConnectorId);
      } else if (mod && !event.altKey && key === 'a') {
        state.selectAllCards();
      } else if (mod && !event.altKey && key === 'g') {
        if (event.shiftKey) ungroupSelection();
        else groupSelection();
      } else if (mod && !event.altKey && key === 'l') {
        tidyWorkspace();
      } else if (event.altKey && !mod && !event.shiftKey && state.selectedIds.length >= 2 && ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key)) {
        // Alt + arrows — align the selection's edges; Alt + Shift + arrows — spread it out evenly
        alignIds(state.selectedIds, key === 'arrowleft' ? 'left' : key === 'arrowright' ? 'right' : key === 'arrowup' ? 'top' : 'bottom');
      } else if (event.altKey && event.shiftKey && !mod && state.selectedIds.length >= 3 && ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key)) {
        distributeIds(state.selectedIds, key === 'arrowleft' || key === 'arrowright' ? 'x' : 'y');
      } else if (key === 'm' && !mod && !event.altKey && !event.shiftKey) {
        // M — show or hide the minimap (only reached when no PDF window consumes the key)
        state.setMinimapCollapsed(!state.minimapCollapsed);
      } else if (event.key === '/' && !mod && !event.altKey && !onControl) {
        // / — open the canvas filter (never while typing in a field)
        state.setFilterOpen(true);
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.canvas-filter-input')?.focus());
      } else if ((key === 'delete' || key === 'backspace') && !mod && state.selectedIds.length > 0) {
        closeSelectedCards();
      } else if (!mod && !event.altKey && state.selectedIds.length > 0 && ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key)) {
        const step = event.shiftKey ? 40 : 8;
        nudgeSelection(key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0, key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0);
      } else if (mod && event.altKey && key === 'n') void createNewNote();
      else handled = false;
      if (handled) event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space' && spaceRef.current) {
        spaceRef.current = false;
        setSpaceHeld(false);
      }
    };
    const onBlur = () => {
      spaceRef.current = false;
      setSpaceHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (useApp.getState().currentView !== 'canvas' || isEditableTarget(event.target)) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-window-id], .dialog-overlay, .popover')) return;
      const pointer = canvasPointer();
      const pasteAt = pointer ? clientToWorld(pointer.x, pointer.y) : undefined;
      const images = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'));
      const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-');
      if (images.length > 0) {
        event.preventDefault();
        const renamed = images.map(
          (file, index) => new File([file], `Pasted image ${stamp}${index ? ` ${index + 1}` : ''}.${file.type.split('/')[1] || 'png'}`, { type: file.type }),
        );
        void importBrowserFiles(renamed, pasteAt);
        return;
      }
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (text.trim()) {
        event.preventDefault();
        const firstLine = text.trim().split('\n')[0].replace(/^#+\s*/, '').trim();
        void createNewNote({
          title: firstLine.slice(0, 48) || 'Pasted note',
          content: text,
          at: pasteAt,
        });
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void import('@tauri-apps/api/webview').then(({ getCurrentWebview }) =>
      getCurrentWebview()
        .onDragDropEvent((event) => {
          const view = useApp.getState().currentView;
          if (view !== 'canvas' && view !== 'library') return;
          const payload = event.payload;
          if (payload.type === 'enter' || payload.type === 'over') setDropActive(true);
          else if (payload.type === 'leave') setDropActive(false);
          else if (payload.type === 'drop') {
            setDropActive(false);
            if (payload.paths.length === 0) return;
            const point = dropPointToClient(payload.position);
            const world = clientToWorld(point.x, point.y);
            void importPaths(payload.paths, view === 'canvas' ? world : undefined);
          }
        })
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        }),
    );
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [clientToWorld]);

  const onPointerDownCapture = (event: React.PointerEvent) => {
    if (!spaceRef.current || event.button !== 0) return;
    if (startPan(event)) event.stopPropagation();
  };

  /** Shift + drag on empty canvas draws a rectangle and selects every window it touches. */
  const startMarquee = (event: React.PointerEvent) => {
    const element = containerRef.current;
    if (!element) return;
    event.preventDefault();
    const bounds = element.getBoundingClientRect();
    const origin = { x: event.clientX, y: event.clientY };
    const keep = useCanvas.getState().selectedIds;
    let moved = false;
    const hits = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      const w1 = clientToWorld(Math.min(a.x, b.x), Math.min(a.y, b.y));
      const w2 = clientToWorld(Math.max(a.x, b.x), Math.max(a.y, b.y));
      const state = useCanvas.getState();
      const workspace = activeWorkspace(state);
      const hidden = hiddenResourceIds(workspace);
      const dimmed = softHiddenIds(state);
      return workspace.resources
        .filter((r) => !r.minimized && !r.maximized && !hidden.has(r.id) && !dimmed.has(r.id) && r.x < w2.x && r.x + r.width > w1.x && r.y < w2.y && r.y + r.height > w1.y)
        .map((r) => r.id);
    };
    const onMove = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < 4) return;
      moved = true;
      setMarquee({ x0: origin.x - bounds.left, y0: origin.y - bounds.top, x1: e.clientX - bounds.left, y1: e.clientY - bounds.top });
      useCanvas.getState().selectMany([...keep, ...hits(origin, { x: e.clientX, y: e.clientY })]);
    };
    const end = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('blur', end);
      setMarquee(null);
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('blur', end);
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (useCanvas.getState().presentation.open) return;
    if (event.button === 1) {
      startPan(event);
      return;
    }
    if (event.button !== 0) return;
    if (commentTool && !locked) {
      event.preventDefault();
      event.stopPropagation();
      const resourceId = (event.target as Element).closest('[data-window-id]')?.getAttribute('data-window-id');
      const point = clientToWorld(event.clientX, event.clientY);
      const id = resourceId ? useCanvas.getState().addComment({ linkedTo: resourceId }) : useCanvas.getState().addComment({ at: point });
      useCanvas.getState().setCommentTool(false);
      useCanvas.getState().select(id);
      requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-window-id] .comment-block-text')?.focus());
      return;
    }
    if (!isBackground(event.target)) return;
    if (regionTool && !locked) {
      event.preventDefault();
      regionStart.current = clientToWorld(event.clientX, event.clientY);
      return;
    }
    if (event.shiftKey && !locked) {
      startMarquee(event);
      return;
    }
    setContentWindow(null);
    useCanvas.getState().select(null);
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
    startPan(event);
  };

  const onDoubleClick = (event: React.MouseEvent) => {
    if (useCanvas.getState().presentation.open || !isBackground(event.target) || locked) return;
    const point = clientToWorld(event.clientX, event.clientY);
    void createNewNote({ at: { x: point.x - 24, y: point.y - 18 } });
  };

  const onContextMenu = (event: React.MouseEvent) => {
    if (!isBackground(event.target)) return;
    const world = clientToWorld(event.clientX, event.clientY);
    const state = useCanvas.getState();
    const byId = new Map(activeWorkspace(state).resources.map((r) => [r.id, r]));
    const selectedCards = state.selectedIds.filter((id) => byId.get(id)?.type === 'card');
    openContextMenu(event, [
      { label: 'New note here', icon: <NotebookPen size={13} />, shortcut: 'Double-click', onSelect: () => void createNewNote({ at: world }) },
      {
        label: 'Duplicate selection',
        icon: <Copy size={13} />,
        shortcut: 'Ctrl+D',
        disabled: state.selectedIds.length === 0,
        onSelect: () => state.duplicateResources(state.selectedIds),
      },
      {
        label: 'New card here',
        icon: <StickyNote size={13} />,
        onSelect: () => {
          const id = state.addCard({ title: 'Card', content: '', center: world });
          useCanvas.getState().select(id);
        },
      },
      { label: 'Open external PDF…', icon: <FilePlus2 size={13} />, onSelect: () => void pickAndImport('pdf', world) },
      { label: 'Open external image…', icon: <ImagePlus size={13} />, onSelect: () => void pickAndImport('image', world) },
      { label: 'Open external audiobook…', icon: <Headphones size={13} />, onSelect: () => void pickAndImport('audiobook', world) },
      { label: 'Record audio…', icon: <Mic size={13} />, onSelect: () => state.openResource({ type: 'recorder', title: 'New recording' }, { at: world }) },
      { label: 'Open external video…', icon: <Film size={13} />, onSelect: () => void pickAndImport('video', world) },
      { label: 'Add web article…', icon: <Newspaper size={13} />, onSelect: () => void addWebArticle(world) },
      'separator',
      { label: 'Select all cards', shortcut: 'Ctrl+A', onSelect: () => state.selectAllCards() },
      { label: 'Tidy workspace', icon: <Sparkles size={13} />, shortcut: 'Ctrl+Shift+L', onSelect: () => tidyWorkspace() },
      ...(selectedCards.length > 0
        ? [
            {
              label: `Group ${selectedCards.length} selected card${selectedCards.length === 1 ? '' : 's'} by book`,
              onSelect: () => {
                const made = state.groupBy('book', selectedCards);
                toast.info(made > 0 ? `Made ${made} group${made === 1 ? '' : 's'}, one per book` : 'No two selected cards share a book yet');
              },
            },
            {
              label: `Group ${selectedCards.length} selected card${selectedCards.length === 1 ? '' : 's'} by colour`,
              onSelect: () => {
                const made = state.groupBy('colour', selectedCards);
                toast.info(made > 0 ? `Made ${made} group${made === 1 ? '' : 's'}, one per colour` : 'No two selected cards share a colour yet');
              },
            },
            'separator' as const,
          ]
        : []),
      {
        label: 'Group all cards by book',
        onSelect: () => {
          const made = state.groupBy('book');
          toast.info(made > 0 ? `Made ${made} group${made === 1 ? '' : 's'}, one per book` : 'No two cards share a book yet');
        },
      },
      {
        label: 'Group all cards by colour',
        onSelect: () => {
          const made = state.groupBy('colour');
          toast.info(made > 0 ? `Made ${made} group${made === 1 ? '' : 's'}, one per colour` : 'No two cards share a colour yet');
        },
      },
      'separator',
      { label: 'Fit all windows', icon: <LayoutGrid size={13} />, shortcut: 'Shift+1', onSelect: () => state.fitToContent() },
      { label: 'Reset zoom', shortcut: 'Ctrl+0', onSelect: () => state.resetZoom() },
      {
        label: state.locked ? 'Unlock canvas' : 'Lock canvas',
        icon: state.locked ? <Unlock size={13} /> : <Lock size={13} />,
        onSelect: () => state.setLocked(!state.locked),
      },
    ]);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const owner = (event.target as Element | null)?.closest?.('[data-window-id], [data-handle-for]') as HTMLElement | null;
    useConnectUi.getState().setHover(owner?.dataset.windowId ?? owner?.dataset.handleFor ?? null);
  };

  const step = gridStep(view.zoom);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const regionTool = useCanvas((state) => state.regionTool);
  const commentTool = useCanvas((state) => state.commentTool);
  const [draftRegion, setDraftRegion] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const regionStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!regionTool) return;
    const onMove = (event: PointerEvent) => {
      const start = regionStart.current;
      if (!start) return;
      const point = clientToWorld(event.clientX, event.clientY);
      setDraftRegion({
        x: Math.min(start.x, point.x), y: Math.min(start.y, point.y),
        width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y),
      });
    };
    const onUp = async (event: PointerEvent) => {
      const start = regionStart.current;
      regionStart.current = null;
      setDraftRegion(null);
      if (!start) return;
      const point = clientToWorld(event.clientX, event.clientY);
      const rect = {
        x: Math.min(start.x, point.x), y: Math.min(start.y, point.y),
        width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y),
      };
      if (rect.width < 80 || rect.height < 80) return;
      const id = useCanvas.getState().addRegion(rect, useCanvas.getState().regionDrawCategory);
      const name = await promptDialog({ title: 'Name this region', initialValue: 'Concept region', confirmLabel: 'Create region' });
      if (name) useCanvas.getState().updateRegion(id, { title: name });
      useCanvas.getState().setRegionTool(false);
      useRegionsPanel.getState().openPanel();
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
    };
  }, [regionTool, clientToWorld]);
  // Culling follows the settled view, not every pan frame: a fast pan must not
  // mount/unmount heavy PDF readers on the way to the destination.
  const [settledView, setSettledView] = useState(view);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledView(view), 200);
    return () => window.clearTimeout(timer);
  }, [view]);
  // `useShallow` retains this array when its IDs are unchanged. Moving one
  // visible window therefore updates that window, rather than reconciling all
  // mounted CanvasWindow children. The selector still updates when an item
  // actually crosses the buffered viewport boundary.
  const renderedResourceIds = useCanvas(
    useShallow((state) => renderableResourceIds(state, settledView, viewport)),
  );
  const selectionAnnouncement = useCanvas((state) => {
    const ids = state.selectedIds;
    if (ids.length === 0) return 'Nothing selected';
    if (ids.length === 1) {
      return `Selected ${activeWorkspace(state).resources.find((item) => item.id === ids[0])?.title ?? 'item'}`;
    }
    return `${ids.length} items selected`;
  });

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      role="region"
      aria-label="Study canvas. Arrow keys move the selection, Space pans, Control plus or minus zooms."
      className={cn('canvas-viewport', panning && 'is-panning', spaceHeld && 'is-space', locked && 'is-locked', maximized && 'has-maximized')}
      data-canvas-surface
      onPointerDownCapture={onPointerDownCapture}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      onPointerMove={onPointerMove}
      onPointerLeave={() => useConnectUi.getState().setHover(null)}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          setDropActive(true);
        }
      }}
      onDragLeave={(event) => {
        const next = event.relatedTarget as Node | null;
        if (!next || !event.currentTarget.contains(next)) setDropActive(false);
      }}
      onDrop={(event) => {
        setDropActive(false);
        const point = clientToWorld(event.clientX, event.clientY);
        const paths = filePathsFromDataTransfer(event.dataTransfer);
        if (paths.length > 0) {
          event.preventDefault();
          void importPaths(paths, point);
          return;
        }
        const files = Array.from(event.dataTransfer.files);
        if (files.length === 0) return;
        event.preventDefault();
        void importBrowserFiles(files, point);
      }}
    >
      <span className="sr-only" aria-live="polite">{selectionAnnouncement}</span>
      <div
        className="canvas-grid"
        style={{ backgroundSize: `${step}px ${step}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
      />
      <div ref={worldRef} className="canvas-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
        <RegionLayer />
        {draftRegion && (
          <div
            className="region-draw-preview"
            style={{
              transform: `translate(${draftRegion.x}px, ${draftRegion.y}px)`,
              width: draftRegion.width,
              height: draftRegion.height,
            }}
          />
        )}
        <GroupLayer />
        <ConnectorLayer clientToWorld={clientToWorld} />
        {renderedResourceIds.map((id) => (
          <CanvasWindow key={id} id={id} />
        ))}
        <HiddenItemsLayer />
        <StackLayer />
        <AlignmentGuides />
        <ArrangePreview />
      </div>

      {hydrated && visibleCount === 0 && (
        <div className="canvas-empty">
          <LayoutGrid size={40} strokeWidth={1.4} />
          <h2>Your study canvas</h2>
          <p>Bring your PDFs, notes and media together and arrange them freely.</p>
          <div className="canvas-empty-actions">
            <button type="button" className="btn btn-primary" onClick={() => void pickAndImport('pdf')}>
              <FilePlus2 size={15} /> Open external PDF
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void createNewNote()}>
              <NotebookPen size={15} /> New note
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void pickAndImport('image')}>
              <ImagePlus size={15} /> Image
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void pickAndImport('audiobook')}>
              <Headphones size={15} /> Audiobook
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => useCanvas.getState().openResource({ type: 'recorder', title: 'New recording' })}>
              <Mic size={15} /> Record audio
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void pickAndImport('video')}>
              <Film size={15} /> Video
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void addWebArticle()}>
              <Newspaper size={15} /> Web article
            </button>
          </div>
          <ul className="canvas-hints">
            <li>Drop files anywhere or paste an image</li>
            <li>Double-click the canvas for a quick note</li>
            <li>
              Drag the background or hold <kbd>Space</kbd> to pan · <kbd>Ctrl</kbd> + scroll to zoom
            </li>
          </ul>
        </div>
      )}

      {locked && !maximized && (
        <button type="button" className="canvas-locked" onClick={() => useCanvas.getState().setLocked(false)}>
          <Lock size={12} /> Canvas locked — click to unlock
        </button>
      )}

      {marquee && (
        <div
          className="marquee"
          style={{ left: Math.min(marquee.x0, marquee.x1), top: Math.min(marquee.y0, marquee.y1), width: Math.abs(marquee.x1 - marquee.x0), height: Math.abs(marquee.y1 - marquee.y0) }}
        />
      )}
      <SelectionToolbar containerRef={containerRef} />
      <CardsNoteHost />
      {!maximized && <Minimap />}
      <MinimizedDock />

      {dropActive && (
        <div className="drop-overlay">
          <Upload size={28} />
          <span>Drop to add to your canvas</span>
        </div>
      )}
    </div>
  );
}
