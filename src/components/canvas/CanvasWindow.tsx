'use client';

import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import BoardLinkWindow from './BoardLinkWindow';
import CommentWindow from './CommentWindow';
import { useSmartArrange } from '@/store/smart-arrange';
import { useReadingLink } from '@/store/reading-link';
import { useReadingLinkDialog } from '@/store/reading-link-dialog';
import {
  BookOpen,
  Copy,
  FileText,
  Film,
  Headphones,
  EyeOff,
  Link2,
  Image as ImageIcon,
  Lock,
  Maximize2,
  Unlink2,
  MessageSquare,
  Mic,
  Minimize2,
  Minus,
  NotebookPen,
  Newspaper,
  Pencil,
  Pin,
  ScanSearch,
  Star,
  StickyNote,
  X,
} from 'lucide-react';
import { ArrowUpRight, Download, Layers3, Maximize, Network, Palette, Plus, Trash2 } from 'lucide-react';
import {
  activeWorkspace,
  hiddenResourceIds,
  minSizeFor,
  useCanvas,
  type Resource,
} from '@/store/canvas';
import { isFocusTarget, useFocus } from '@/store/focus';
import { isFilterActive, matchesFilter } from '@/lib/canvas-filter';
import { useSettings } from '@/store/settings';
import { screenToWorld } from '@/store/canvas';
import { useMindmapDrop } from '@/store/mindmap-drop';
import { findMindmapDropTarget, reparentMindmap } from '@/lib/mindmap-actions';
import { toast } from '@/store/toast';
import { useOutlinePanel } from '@/store/outline-panel';
import { addChild, addSibling, convertToCard, convertToNode, colorizeBranches, deleteBranch, deleteNode, layoutMindmap, navigateMindmap, toggleBranch } from '@/lib/mindmap-actions';
import { exportMindmap } from '@/lib/mindmap-export';
import { openContextMenu, type MenuEntry } from '@/components/ui/ContextMenu';
import { promptDialog } from '@/store/dialogs';
import { renameFile } from '@/lib/workspace-actions';
import { baseName, copyText, cn, stripExtension, isEditableTarget } from '@/lib/utils';
import { setContentWindow } from '@/lib/window-keys';
import { setLiveRect } from '@/lib/live-rects';
import { dragWindows, linkedComponent } from '@/lib/drag-windows';
import { LAYOUT, snapResize, snapToUnit } from '@/lib/layout';
import { useAlignmentGuides } from '@/store/guides';
import { openCardSource } from '@/lib/card-actions';
import PdfWindow from './PdfWindow';
import BookWindow from './BookWindow';
import NoteWindow from './NoteWindow';
import ImageWindow from './ImageWindow';
import CardWindow from './CardWindow';
import AudiobookWindow from './AudiobookWindow';
import VideoWindow from './VideoWindow';
import ArticleWindow from './ArticleWindow';
import RecorderWindow from './RecorderWindow';
import AiActionsButton from './AiActionsButton';

type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const HANDLES: Handle[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

const TYPE_ICONS = {
  pdf: <FileText size={14} />,
  note: <NotebookPen size={14} />,
  image: <ImageIcon size={14} />,
  card: <StickyNote size={14} />,
  book: <BookOpen size={14} />,
  audiobook: <Headphones size={14} />,
  video: <Film size={14} />,
  article: <Newspaper size={14} />,
  recorder: <Mic size={14} />,
  board: <Network size={14} />,
  comment: <MessageSquare size={14} />,
};

function currentZoom(): number {
  return activeWorkspace(useCanvas.getState()).view.zoom;
}

const WindowBody = memo(function WindowBody({
  id,
  type,
  filePath,
  title,
  selected,
}: {
  id: string;
  type: Resource['type'];
  filePath?: string;
  title: string;
  selected: boolean;
}) {
  if (type === 'board') return <BoardLinkWindow id={id} />;
  if (type === 'comment') return <CommentWindow id={id} />;
  if (type === 'card') return <CardWindow id={id} />;
  if (type === 'audiobook') return <AudiobookWindow resourceId={id} />;
  if (type === 'video') return <VideoWindow resourceId={id} />;
  if (type === 'article') return <ArticleWindow resourceId={id} />;
  if (type === 'recorder') return <RecorderWindow resourceId={id} />;
  if (!filePath) {
    return <div className="cw-empty">This window has no file attached.</div>;
  }
  if (type === 'pdf') return <PdfWindow resourceId={id} path={filePath} title={title} active={selected} />;
  if (type === 'book') return <BookWindow resourceId={id} path={filePath} title={title} />;
  if (type === 'note') return <NoteWindow resourceId={id} path={filePath} title={title} />;
  return <ImageWindow resourceId={id} path={filePath} title={title} />;
});

/**
 * This tiny wrapper deliberately receives only an ID. A parent canvas render
 * can therefore keep the same child props for every unaffected window; the
 * frame below re-renders only when this resource's object changes.
 */
function CanvasWindow({ id }: { id: string }) {
  const resource = useCanvas((state) => activeWorkspace(state).resources.find((candidate) => candidate.id === id));
  if (!resource) return null;
  return <CanvasWindowFrame resource={resource} />;
}

const CanvasWindowFrame = memo(function CanvasWindowFrame({ resource }: { resource: Resource }) {
  const selected = useCanvas((state) => state.selectedId === resource.id);
  const inSelection = useCanvas((state) => state.selectedIds.length > 1 && state.selectedIds.includes(resource.id));
  const searchMatch = useCanvas((state) => state.canvasSearchMatches.includes(resource.id));
  const viewZoom = useCanvas((state) => activeWorkspace(state).view.zoom);
  const linkPaused = useReadingLink((state) => state.isPaused(resource.id));
  const maximizedView = useCanvas((state) => (resource.maximized ? activeWorkspace(state).view : null));
  const maximizedViewport = useCanvas((state) => (resource.maximized ? state.viewport : null));
  const frameRef = useRef<HTMLDivElement>(null);
  const dropPointRef = useRef<string | null>(null);
  const dragCleanup = useRef<null | (() => void)>(null);
  const resizeCleanup = useRef<null | (() => void)>(null);
  const [interaction, setInteraction] = useState<'dragging' | 'resizing' | null>(null);
  const focused = useFocus((state) => state.focusedId === resource.id);
  // A soft filter dims windows without unmounting them, so PDF pages, scroll
  // positions, in-progress edits and media playback all survive filtering.
  const filterDimmed = useCanvas((state) => isFilterActive(state.filter) && !matchesFilter(resource, state.filter));
  const isolate = useCanvas((state) => state.filter.isolate);
  const dimmed = filterDimmed && !focused && !resource.maximized;
  const isDropTarget = useMindmapDrop((state) => state.targetId === resource.id);

  // A gesture can be interrupted by the window closing or the view switching.
  useEffect(
    () => () => {
      dragCleanup.current?.();
      resizeCleanup.current?.();
      if (useFocus.getState().focusedId === resource.id) useFocus.getState().exit();
    },
    [resource.id],
  );

  const activate = useCallback(
    (event?: React.PointerEvent) => {
      const state = useCanvas.getState();
      const target = event?.target as Element | undefined;
      // Ctrl/Cmd/Shift-click adds or removes any window from the selection —
      // not just cards — building a set to arrange or group. Clicks that land
      // on controls (buttons, fields, links, the note editor) and on PDF page
      // content (where click-drag selects text) keep their original meaning;
      // a window's title bar always toggles.
      const toggles = !!event && event.button === 0 && (event.ctrlKey || event.metaKey || event.shiftKey);
      const interactive = target?.closest?.('button, textarea, input, select, a, [contenteditable="true"], .cm-editor, .pdf-page');
      if (toggles && !interactive) {
        state.toggleSelect(resource.id);
        state.bringToFront(resource.id);
        return;
      }
      const inMulti = state.selectedIds.length > 1 && state.selectedIds.includes(resource.id);
      // Clicking a member of a multi-selection keeps the selection so the whole set can be dragged.
      if (inMulti) {
        if (state.selectedId !== resource.id) useCanvas.setState({ selectedId: resource.id });
      } else if (state.selectedId !== resource.id) state.select(resource.id);
      state.bringToFront(resource.id);
    },
    [resource.id, resource.type],
  );

  const startDrag = (event: React.PointerEvent<HTMLElement>) => {
    setContentWindow(null);
    if (event.button !== 0 || resource.maximized || resource.lockedByUser) return;
    if ((event.target as Element).closest('button, input, textarea, [data-no-drag]')) return;
    const frame = frameRef.current;
    if (!frame) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const selection = useCanvas.getState().selectedIds;
    // Shift+drag carries links: the dragged window moves together with its
    // whole connected set (plus the current selection), all shifted by one
    // shared delta so the spacing and alignment inside the set never change.
    // Shift+click without a drag keeps the toggle from activate().
    if (event.shiftKey) {
      const workspace = activeWorkspace(useCanvas.getState());
      const component = linkedComponent([resource.id, ...selection], workspace.connectors);
      const ids = [
        resource.id,
        ...component.filter((id) => {
          if (id === resource.id) return false;
          const candidate = workspace.resources.find((r) => r.id === id);
          return !!candidate && !candidate.minimized && !candidate.maximized;
        }),
      ];
      dragCleanup.current = dragWindows({
        ids,
        start: { x: event.clientX, y: event.clientY },
        zoom: currentZoom(),
        handle,
        pointerId: event.pointerId,
        reconcile: true,
        onMoveStart: () => setInteraction('dragging'),
        onFinish: (moved) => {
          setInteraction(null);
          // Moving makes the carried set the selection; without movement the
          // shift-click toggle stands as it is.
          if (moved && ids.length > 1) {
            useCanvas.setState({ selectedIds: ids, selectedId: resource.id, selectedConnectorId: null });
          }
        },
      });
      return;
    }
    if (selection.length > 1 && selection.includes(resource.id)) {
      const plain = !(event.ctrlKey || event.metaKey || event.shiftKey);
      dragCleanup.current = dragWindows({
        ids: [resource.id, ...selection.filter((id) => id !== resource.id)],
        start: { x: event.clientX, y: event.clientY },
        zoom: currentZoom(),
        handle,
        pointerId: event.pointerId,
        reconcile: true,
        onMoveStart: () => setInteraction('dragging'),
        onFinish: (moved) => {
          setInteraction(null);
          // A plain click (no drag) on one member narrows the selection to it.
          if (!moved && plain) useCanvas.getState().select(resource.id);
        },
      });
      return;
    }
    // One window drags through the same engine as a group: it never snaps to windows hidden inside a
    // collapsed group, and gets Alt (free move), Escape (cancel) and edge auto-pan like every other drag.
    dragCleanup.current = dragWindows({
      ids: [resource.id],
      start: { x: event.clientX, y: event.clientY },
      zoom: currentZoom(),
      handle,
      pointerId: event.pointerId,
      reconcile: true,
      onMoveStart: () => setInteraction('dragging'),
      onFinish: (moved) => {
        setInteraction(null);
        if (resource.mindmap) {
          const target = useMindmapDrop.getState().targetId;
          useMindmapDrop.getState().setTarget(null);
          if (target && reparentMindmap(resource.id, target)) {
            toast.success('Moved into branch');
            return;
          }
        }
        if (!moved) return;
        // Dropping a window onto a board-link embeds it in that canvas.
        const board = dropPointRef.current;
        dropPointRef.current = null;
        if (!board) return;
        const state = useCanvas.getState();
        const link = activeWorkspace(state).resources.find((item) => item.id === board && item.type === 'board');
        if (!link?.boardId) return;
        state.moveResourceToBoard(
          resource.id,
          link.boardWorkspaceId ?? state.activeWorkspaceId,
          link.boardId,
        );
        toast.success('Moved to another canvas');
      },
    });

    // Track drop targets while dragging: mind-map branches and board links.
    const onMove = (e: PointerEvent) => {
      if (resource.mindmap) {
        const surface = frame.closest<HTMLElement>('[data-canvas-surface]');
        const rect = surface?.getBoundingClientRect();
        if (rect) {
          const view = activeWorkspace(useCanvas.getState()).view;
          const point = screenToWorld(view, { x: e.clientX - rect.left, y: e.clientY - rect.top });
          useMindmapDrop.getState().setTarget(findMindmapDropTarget(point, resource.id));
        }
      }
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const boardWindow = under?.closest<HTMLElement>('[data-window-type="board"]');
      dropPointRef.current = boardWindow?.dataset.windowId ?? null;
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      dropPointRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startResize = (event: React.PointerEvent<HTMLDivElement>, edge: Handle) => {
    setContentWindow(null);
    if (event.button !== 0 || resource.lockedByUser) return;
    const frame = frameRef.current;
    if (!frame) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    activate();
    const zoom = currentZoom();
    const start = { x: event.clientX, y: event.clientY };
    const origin = { x: resource.x, y: resource.y, width: resource.width, height: resource.height };
    const min = minSizeFor(resource.type);
    const workspace = activeWorkspace(useCanvas.getState());
    const hidden = hiddenResourceIds(workspace);
    // Only windows that are on screen are worth lining up with.
    const others = workspace.resources.filter((r) => r.id !== resource.id && !r.minimized && !r.maximized && !hidden.has(r.id));
    const pointer = { x: start.x, y: start.y, alt: false, shift: false };
    const frameEl: HTMLElement = frame;
    let next = origin;
    let finished = false;
    setInteraction('resizing');

    const update = () => {
      const dx = (pointer.x - start.x) / zoom;
      const dy = (pointer.y - start.y) / zoom;
      let { x, y, width, height } = origin;
      if (edge.includes('e')) width = Math.max(min.width, origin.width + dx);
      if (edge.includes('s')) height = Math.max(min.height, origin.height + dy);
      if (edge.includes('w')) {
        width = Math.max(min.width, origin.width - dx);
        x = origin.x + origin.width - width;
      }
      if (edge.includes('n')) {
        height = Math.max(min.height, origin.height - dy);
        y = origin.y + origin.height - height;
      }
      if (pointer.alt || others.length === 0) {
        // Alt resizes freely: no magnets, no guides.
        next = { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
        useAlignmentGuides.getState().clear();
      } else {
        const snapped = snapResize(
          { x, y, width, height },
          { left: edge.includes('w'), right: edge.includes('e'), top: edge.includes('n'), bottom: edge.includes('s') },
          others,
          Math.max(1, LAYOUT.guideDistance / zoom),
          min,
        );
        next = snapped.rect;
        useAlignmentGuides.getState().set(snapped.guides);
      }
      if (pointer.shift && !pointer.alt) {
        next = {
          x: snapToUnit(next.x, true),
          y: snapToUnit(next.y, true),
          width: snapToUnit(next.width, true),
          height: snapToUnit(next.height, true),
        };
      }
      frame.style.transform = `translate(${next.x}px, ${next.y}px)`;
      frame.style.width = `${next.width}px`;
      frame.style.height = `${next.height}px`;
      setLiveRect(resource.id, next);
    };
    const onMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.alt = e.altKey;
      pointer.shift = e.shiftKey;
      update();
    };
    const restore = () => {
      frameEl.style.transform = `translate(${origin.x}px, ${origin.y}px)`;
      frameEl.style.width = `${origin.width}px`;
      frameEl.style.height = `${origin.height}px`;
      setLiveRect(resource.id, null);
    };
    const stop = () => {
      finished = true;
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onEnd);
      handle.removeEventListener('pointercancel', onEnd);
      handle.removeEventListener('lostpointercapture', onLost);
      window.removeEventListener('blur', onLost);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      useAlignmentGuides.getState().clear();
      setInteraction(null);
      resizeCleanup.current = null;
    };
    function onEnd() {
      if (finished) return;
      stop();
      useCanvas.getState().setResourceRect(resource.id, next);
      setLiveRect(resource.id, null);
    }
    function onKey(e: KeyboardEvent) {
      if (finished) return;
      if (e.key === 'Escape') {
        // Cancel: put the frame back exactly as it was and commit nothing.
        e.preventDefault();
        e.stopImmediatePropagation();
        stop();
        restore();
        try {
          handle.releasePointerCapture(event.pointerId);
        } catch {
          // already released
        }
      } else if (e.key === 'Alt') {
        pointer.alt = e.altKey;
        update();
      }
    }
    const onLost = () => {
      if (finished) return;
      stop();
      restore();
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch {
        // already released
      }
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onEnd);
    handle.addEventListener('pointercancel', onEnd);
    handle.addEventListener('lostpointercapture', onLost);
    window.addEventListener('blur', onLost);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    resizeCleanup.current = onLost;
  };

  const rename = async () => {
    const isNote = resource.type === 'note' && resource.filePath;
    const value = await promptDialog({
      title: isNote ? 'Rename note' : 'Rename window',
      initialValue: isNote && resource.filePath ? stripExtension(baseName(resource.filePath)) : resource.title,
      confirmLabel: 'Rename',
    });
    if (!value) return;
    if (isNote && resource.filePath) {
      await renameFile(resource.filePath, value);
    } else {
      useCanvas.getState().updateResource(resource.id, { title: value }, true);
      useCanvas.getState().recordActivity(`Renamed to ${value}`, [resource.id]);
    }
  };

  const showMenu = (event: React.MouseEvent) => {
    const canvas = useCanvas.getState();
    const isCard = resource.type === 'card';
    const items: MenuEntry[] = [{ label: 'Rename…', icon: <Pencil size={13} />, onSelect: rename }];
    if (isCard && resource.source) {
      const source = resource.source;
      items.push({ label: source.cfi ? 'Go to source' : `Go to page ${source.page}`, icon: <ArrowUpRight size={13} />, onSelect: () => openCardSource(source) });
    }
    if (isCard && !resource.mindmap) {
      items.push({ label: 'Turn into mind-map node', icon: <Network size={13} />, onSelect: () => convertToNode(resource.id) });
    }
    if (isCard && resource.mindmap) {
      items.push(
        { label: 'Edit as outline', icon: <Network size={13} />, onSelect: () => useOutlinePanel.getState().openOutline(resource.id) },
        { label: 'Colour branches', icon: <Palette size={13} />, onSelect: () => colorizeBranches() },
        { label: 'Export as Markdown', icon: <Download size={13} />, onSelect: () => { void exportMindmap('md'); } },
        { label: 'Export as OPML', icon: <Download size={13} />, onSelect: () => { void exportMindmap('opml'); } },
        { label: 'Export as SVG image', icon: <Download size={13} />, onSelect: () => { void exportMindmap('svg'); } },
        { label: 'Convert back to note card', icon: <FileText size={13} />, onSelect: () => convertToCard(resource.id) },
        { label: 'Delete whole branch', icon: <Trash2 size={13} />, danger: true, onSelect: () => deleteBranch(resource.id) },
      );
    }
    if (isCard && resource.mindmap) {
      items.push(
        { label: 'Add child (Tab)', icon: <Plus size={13} />, onSelect: () => addChild(resource.id) },
        { label: 'Add sibling (Enter)', icon: <Plus size={13} />, onSelect: () => addSibling(resource.id) },
        { label: 'Auto layout (L)', icon: <Network size={13} />, onSelect: () => layoutMindmap(useSettings.getState().mindmapDirection) },
        {
          label: resource.mindmap.collapsed ? 'Expand branch (C)' : 'Collapse branch (C)',
          icon: <Minus size={13} />,
          onSelect: () => toggleBranch(resource.id),
        },
      );
    }
    items.push(
      {
        label: resource.maximized ? 'Restore size' : 'Maximize',
        icon: resource.maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />,
        onSelect: () => canvas.toggleMaximize(resource.id),
      },
      { label: 'Minimize', icon: <Minus size={13} />, onSelect: () => canvas.toggleMinimize(resource.id) },
    );
    items.push({ label: 'Zoom to window', icon: <ScanSearch size={13} />, onSelect: () => canvas.fitToContent([resource.id]) });
    if (activeWorkspace(canvas).connectors.some((connector) => connector.from === resource.id || connector.to === resource.id)) {
      items.push({
        label: 'Smart arrange linked cluster…',
        icon: <Layers3 size={13} />,
        onSelect: () => useSmartArrange.getState().openDialog(resource.id),
      });
    }
    if (resource.type === 'pdf' || resource.type === 'book') {
      items.push({
        label: 'Link scroll…',
        icon: <Link2 size={13} />,
        onSelect: () => useReadingLinkDialog.getState().openDialog(resource.id),
      });
      if (useReadingLink.getState().partner(resource.id)) {
        items.push({
          label: 'Unlink scroll',
          icon: <Unlink2 size={13} />,
          onSelect: () => useReadingLink.getState().unlink(resource.id),
        });
      }
    }
    if (resource.filePath) {
      items.push({
        label: 'Copy file path',
        icon: <Copy size={13} />,
        onSelect: () => void copyText(resource.filePath ?? '').then((ok) => ok && toast.success('Path copied')),
      });
    }
    items.push(
      'separator',
      {
        label: resource.lockedByUser ? 'Unlock item' : 'Lock item',
        icon: <Lock size={13} />,
        onSelect: () => canvas.toggleItemFlag(resource.id, 'lockedByUser'),
      },
      {
        label: resource.pinned ? 'Unpin item' : 'Pin on top',
        icon: <Pin size={13} />,
        onSelect: () => canvas.toggleItemFlag(resource.id, 'pinned'),
      },
      {
        label: 'Hide item',
        icon: <EyeOff size={13} />,
        onSelect: () => canvas.toggleItemFlag(resource.id, 'userHidden'),
      },
      'separator',
      {
        label: 'Close',
        icon: <X size={13} />,
        danger: true,
        disabled: resource.lockedByUser,
        onSelect: () => canvas.closeResource(resource.id),
      },
    );
    openContextMenu(event, items);
  };

  const style: React.CSSProperties =
    resource.maximized && maximizedView && maximizedViewport
      ? {
          transform: `translate(${-maximizedView.x / maximizedView.zoom}px, ${-maximizedView.y / maximizedView.zoom}px) scale(${1 / maximizedView.zoom})`,
          transformOrigin: '0 0',
          width: maximizedViewport.width,
          height: maximizedViewport.height,
          zIndex: 1_000_000,
        }
      : {
          transform: `translate(${resource.x}px, ${resource.y}px)`,
          width: resource.width,
          height: resource.height,
          zIndex: resource.pinned ? 900_000 : resource.z,
        };

  const onWindowKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (interaction || resource.minimized || resource.maximized) return;

    // Mind-map node shortcuts work while the node or its label is focused.
    if (resource.type === 'card' && resource.mindmap) {
      const target = event.target as HTMLElement;
      const editable = isEditableTarget(event.target);
      const inLabel = !!target.closest?.('.mindmap-label');
      if (event.key === 'Tab' && !event.shiftKey && !editable) {
        event.preventDefault();
        addChild(resource.id);
        return;
      }
      if (event.key === 'Enter' && inLabel) {
        event.preventDefault();
        addSibling(resource.id);
        return;
      }
      if (event.key === 'F2' && !editable) {
        event.preventDefault();
        (target.querySelector?.('.mindmap-label') as HTMLInputElement | null)?.focus();
        return;
      }
      if (!event.ctrlKey && !event.metaKey) {
        const arrow = event.key as 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
          && !editable
          && navigateMindmap(resource.id, arrow)) {
          event.preventDefault();
          return;
        }
      }
      // Never treat text-editing keystrokes as map commands.
      if (!editable) {
        const key = event.key.toLowerCase();
        if (key === 'l') { event.preventDefault(); layoutMindmap(useSettings.getState().mindmapDirection); return; }
        if (key === 'c') { event.preventDefault(); toggleBranch(resource.id); return; }
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          deleteNode(resource.id);
          return;
        }
      }
    }

    // Never steal keys from other controls or document content inside the window.
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      useCanvas.getState().focusResource(resource.id);
      return;
    }
    const step = event.shiftKey ? 40 : 10;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = delta[event.key];
    if (!move) return;
    event.preventDefault();
    const state = useCanvas.getState();
    state.select(resource.id);
    if (event.ctrlKey || event.metaKey) {
      state.setResourceRect(resource.id, {
        width: resource.width + move[0],
        height: resource.height + move[1],
      });
    } else {
      state.setResourceRect(resource.id, { x: resource.x + move[0], y: resource.y + move[1] });
    }
  };

  return (
    <div
      ref={frameRef}
      className={cn(
        'cw',
        `cw-${resource.type}`,
        selected && 'cw-selected',
        inSelection && 'cw-multi',
        searchMatch && 'cw-search-match',
        !resource.maximized && resource.width * viewZoom < 140 && resource.height * viewZoom < 90 && 'cw-compact',
        linkPaused && 'cw-link-paused',
        resource.maximized && 'cw-maximized',
        focused && 'cw-focused',
        resource.mindmap && 'cw-mindmap',
        isDropTarget && 'cw-mindmap-drop',
        resource.minimized && 'cw-minimized',
        resource.lockedByUser && 'cw-user-locked',
        resource.pinned && 'cw-user-pinned',
        dimmed && (isolate ? 'cw-filter-hidden' : 'cw-filter-dim'),
        interaction && `cw-${interaction}`,
      )}
      style={style}
      inert={resource.minimized || dimmed || undefined}
      aria-hidden={resource.minimized || dimmed || undefined}
      data-window-id={resource.id}
      data-window-type={resource.type}
      data-active={selected ? 'true' : undefined}
      role="group"
      aria-label={`${resource.title} window`}
      tabIndex={resource.minimized || dimmed ? -1 : 0}
      onFocus={() => useCanvas.getState().select(resource.id)}
      onKeyDown={onWindowKeyDown}
      onPointerDownCapture={activate}
    >
      {focused && (
        <button
          type="button"
          className="cw-focus-exit"
          onClick={() => useFocus.getState().exit()}
          title="Exit focus (F or Esc)"
          aria-label="Exit focus mode"
        >
          <Minimize2 size={13} /> Exit focus
          <kbd>Esc</kbd>
        </button>
      )}
      <header
        className="cw-titlebar"
        onPointerDown={startDrag}
        onDoubleClick={(event) => {
          if (resource.type === 'card' || (event.target as Element).closest('button')) return;
          useCanvas.getState().toggleMaximize(resource.id);
        }}
        onContextMenu={showMenu}
      >
        <span className="cw-icon">{TYPE_ICONS[resource.type]}</span>
        <span className="cw-title" title={resource.filePath ?? resource.title} dir="auto">
          {resource.title}
        </span>
        {resource.filePath && (
          <span
            className={cn('cw-origin', resource.isExternal ? 'cw-origin-external' : 'cw-origin-managed')}
            title={resource.isExternal
              ? 'External file — edits are saved back to the original file where it lives'
              : 'Managed by Annotate Studio in its own storage'}
          >
            {resource.isExternal ? 'External · edits original' : 'In app storage'}
          </span>
        )}
        <div className="cw-actions" data-no-drag>
          {resource.lockedByUser && <span className="cw-flag-icon" title="Locked — position fixed"><Lock size={12} /></span>}
          {resource.pinned && <span className="cw-flag-icon cw-flag-pin" title="Pinned — always on top"><Pin size={12} /></span>}
          {linkPaused && <span className="cw-flag-icon" title="Scroll link paused at the end"><Link2 size={12} /></span>}
          {resource.mindmap && (
            <button
              type="button"
              className={cn('icon-btn icon-btn-sm', resource.starred && 'cw-star-active')}
              onClick={() => useCanvas.getState().toggleCardStar(resource.id)}
              title={resource.starred ? 'Remove star' : 'Star this idea'}
              aria-label={resource.starred ? 'Remove star' : 'Star this idea'}
            >
              <Star size={13} fill={resource.starred ? 'currentColor' : 'none'} />
            </button>
          )}
          {resource.filePath && resource.type !== 'image' && resource.type !== 'audiobook' && resource.type !== 'video' && (
            <AiActionsButton path={resource.filePath} title={resource.title} resourceId={resource.id} />
          )}
          {isFocusTarget(resource.type) && (
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              onClick={() => {
                if (!focused && resource.maximized) useCanvas.getState().toggleMaximize(resource.id);
                useFocus.getState().toggle(resource.id);
              }}
              title={focused ? 'Exit focus (F or Esc)' : 'Focus mode (F)'}
              aria-label={focused ? 'Exit focus mode' : 'Enter focus mode'}
            >
              {focused ? <Minimize2 size={13} /> : <Maximize size={13} />}
            </button>
          )}
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            onClick={() => useCanvas.getState().toggleMinimize(resource.id)}
            title="Minimize" aria-label="Minimize"
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            onClick={() => useCanvas.getState().toggleMaximize(resource.id)}
            title={resource.maximized ? 'Restore (Esc)' : 'Maximize'}
            aria-label={resource.maximized ? 'Restore window' : 'Maximize window'}
          >
            {resource.maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm icon-btn-danger"
            onClick={() => useCanvas.getState().closeResource(resource.id)}
            title="Close" aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>
      </header>
      <div className="cw-body" onPointerDownCapture={() => setContentWindow(resource.id)}>
        <WindowBody
          id={resource.id}
          type={resource.type}
          filePath={resource.filePath}
          title={resource.title}
          selected={selected}
        />
      </div>
      {!resource.maximized &&
        HANDLES.map((edge) => (
          <div key={edge} aria-hidden="true" className={`cw-resize cw-resize-${edge}`} onPointerDown={(event) => startResize(event, edge)} />
        ))}
    </div>
  );
});

export default memo(CanvasWindow);
