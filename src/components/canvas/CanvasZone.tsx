'use client';

import React, { useRef, useState } from 'react';
import {
  Bot,
  Columns3,
  FilePlus2,
  Filter,
  Film,
  Grid2x2,
  Headphones,
  Keyboard,
  ImagePlus,
  LayoutDashboard,
  ListTree,
  Lock,
  Maximize,
  Network,
  Mic,
  Minus,
  NotebookPen,
  PanelLeft,
  Newspaper,
  Plus,
  Redo2,
  Rows3,
  Undo2,
  Unlock,
} from 'lucide-react';
import CanvasViewport from './CanvasViewport';
import CanvasFilterBar from './CanvasFilterBar';
import ConnectorLegendPanel from './ConnectorLegendPanel';
import MindmapOutlinePanel from './MindmapOutlinePanel';
import SectionPanel from './SectionPanel';
import BoardSwitcher from './BoardSwitcher';
import ActivityPanel from './ActivityPanel';
import Popover from '@/components/ui/Popover';
import { MenuList } from '@/components/ui/ContextMenu';
import { useActiveWorkspace, useCanvas } from '@/store/canvas';
import { useApp } from '@/store/app';
import { useSettings } from '@/store/settings';
import { createMindmap } from '@/lib/mindmap-actions';
import { useOutlinePanel } from '@/store/outline-panel';
import { useSectionsPanel } from '@/store/sections-panel';
import { addWebArticle, createNewNote, pickAndImport } from '@/lib/workspace-actions';
import { cn } from '@/lib/utils';
import { openShortcuts } from '@/lib/help';

function ArrangeMenu({ hasWindows }: { hasWindows: boolean }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const canvas = useCanvas.getState;
  const atPointer = useSettings((state) => state.newItemAtPointer);
  const sectionsOpen = useSectionsPanel((state) => state.open);
  const toggleSections = useSectionsPanel((state) => state.toggle);
  const updateSettings = useSettings((state) => state.update);

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className="toolbar-btn"
        onClick={() => setOpen((v) => !v)}
        title="Arrange windows" aria-label="Arrange windows"
      >
        <LayoutDashboard size={14} />
        <span className="toolbar-label">Arrange</span>
      </button>
      <Popover anchorRef={anchorRef} open={open} onClose={() => setOpen(false)} width={220}>
        <div className="menu">
          <MenuList
            onDone={() => setOpen(false)}
            items={[
              { label: 'Side by side', icon: <Columns3 size={13} />, disabled: !hasWindows, onSelect: () => canvas().arrange('columns') },
              { label: 'Stacked', icon: <Rows3 size={13} />, disabled: !hasWindows, onSelect: () => canvas().arrange('rows') },
              { label: 'Grid', icon: <Grid2x2 size={13} />, disabled: !hasWindows, onSelect: () => canvas().arrange('grid') },
              'separator',
              { label: 'Fit all in view', icon: <Maximize size={13} />, shortcut: 'Shift+1', disabled: !hasWindows, onSelect: () => canvas().fitToContent() },
              { label: 'Minimize all', icon: <Minus size={13} />, disabled: !hasWindows, onSelect: () => canvas().minimizeAll() },
              'separator',
              {
                label: atPointer ? '✓ New items at pointer' : 'New items at pointer',
                onSelect: () => updateSettings({ newItemAtPointer: !atPointer }),
              },
            ]}
          />
        </div>
      </Popover>
    </>
  );
}

function CanvasToolbar() {
  const workspace = useActiveWorkspace();
  const canUndo = useCanvas((state) => state.past.length > 0);
  const canRedo = useCanvas((state) => state.future.length > 0);
  const locked = useCanvas((state) => state.locked);
  const chatOpen = useApp((state) => state.chatOpen);
  const toggleChat = useApp((state) => state.toggleChat);
  const sectionsOpen = useSectionsPanel((state) => state.open);
  const toggleSections = useSectionsPanel((state) => state.toggle);
  const filterOpen = useCanvas((state) => state.filterOpen);
  const filterActive = useCanvas((state) => state.filter.query.trim() !== '' || state.filter.tags.length > 0 || state.filter.statuses.length > 0 || state.filter.types.length > 0);
  const zoom = workspace.view.zoom;
  const frozen = locked || workspace.resources.some((r) => r.maximized);
  const hasWindows = workspace.resources.some((r) => !r.minimized);
  const canvas = useCanvas.getState;
  return (
    <div className="canvas-toolbar">

      <BoardSwitcher />
      <div className="toolbar-divider" />
      <button type="button" className="toolbar-btn" onClick={() => void pickAndImport('pdf')} title="Open external PDF — edits the original file" aria-label="Open external PDF — edits the original file">
        <FilePlus2 size={14} />
        <span className="toolbar-label">PDF</span>
      </button>
      <button
        type="button"
        className="toolbar-btn"
        onClick={() => {
          const id = createMindmap();
          useOutlinePanel.getState().openOutline(id);
        }}
        title="Create a new outline"
        aria-label="Create a new outline"
      >
        <ListTree size={14} />
        <span className="toolbar-label">Outline</span>
      </button>
      <button type="button" className="toolbar-btn" onClick={() => createMindmap()} title="New mind map" aria-label="New mind map">
        <Network size={14} />
        <span className="toolbar-label">Mind map</span>
      </button>
      <button type="button" className="toolbar-btn" onClick={() => void createNewNote()} title="New note (Ctrl+Alt+N)" aria-label="New note (Ctrl+Alt+N)">
        <NotebookPen size={14} />
        <span className="toolbar-label">Note</span>
      </button>
      <button type="button" className="toolbar-btn" onClick={() => void pickAndImport('image')} title="Open external image — edits the original file" aria-label="Open external image — edits the original file">
        <ImagePlus size={14} />
        <span className="toolbar-label">Image</span>
      </button>
      <button type="button" className="toolbar-btn" onClick={() => void pickAndImport('audiobook')} title="Open external audiobook — edits the original file" aria-label="Open external audiobook — edits the original file">
        <Headphones size={14} />
        <span className="toolbar-label">Audio</span>
      </button>
      <button type="button" className="toolbar-btn" onClick={() => useCanvas.getState().openResource({ type: 'recorder', title: 'New recording' })} title="Record audio" aria-label="Record audio">
        <Mic size={14} />
        <span className="toolbar-label">Record</span>
      </button>
      <button type="button" className="toolbar-btn" onClick={() => void pickAndImport('video')} title="Open external video — edits the original file" aria-label="Open external video — edits the original file">
        <Film size={14} />
        <span className="toolbar-label">Video</span>
      </button>
      <button type="button" className="toolbar-btn" onClick={() => void addWebArticle()} title="Add web article" aria-label="Add web article">
        <Newspaper size={14} />
        <span className="toolbar-label">Article</span>
      </button>
      <ActivityPanel asToolbarButton />
      <div className="toolbar-divider" />
      <button
        type="button"
        className={cn('toolbar-btn', sectionsOpen && 'toolbar-btn-active')}
        onClick={toggleSections}
        title="Canvas sections"
        aria-label="Canvas sections"
        aria-pressed={sectionsOpen}
      >
        <PanelLeft size={14} />
        <span className="toolbar-label">Sections</span>
      </button>
      <button
        type="button"
        className={cn('toolbar-btn', (filterOpen || filterActive) && 'toolbar-btn-active')}
        onClick={() => canvas().setFilterOpen(!filterOpen)}
        title="Filter canvas items (/)"
        aria-label="Filter canvas items"
        aria-pressed={filterOpen}
      >
        <Filter size={14} />
        <span className="toolbar-label">Filter</span>
      </button>
      <ConnectorLegendPanel asToolbarButton />
      <ArrangeMenu hasWindows={hasWindows} />
      <button type="button" className="toolbar-btn" onClick={() => canvas().undo()} disabled={!canUndo} title="Undo layout change (Ctrl+Z)" aria-label="Undo layout change (Ctrl+Z)">
        <Undo2 size={14} />
      </button>
      <button type="button" className="toolbar-btn" onClick={() => canvas().redo()} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo (Ctrl+Shift+Z)">
        <Redo2 size={14} />
      </button>
      <div className="toolbar-spacer" />
      <button type="button" className="toolbar-btn" onClick={openShortcuts} title="Keyboard shortcuts" aria-label="Keyboard shortcuts">
        <Keyboard size={14} />
      </button>
      <button
        type="button"
        className={cn('toolbar-btn', locked && 'toolbar-btn-warning')}
        onClick={() => canvas().setLocked(!locked)}
        title={locked ? 'Unlock panning and zooming' : 'Lock panning and zooming'}
        aria-label={locked ? 'Unlock panning and zooming' : 'Lock panning and zooming'}
        aria-pressed={locked}
      >
        {locked ? <Lock size={14} /> : <Unlock size={14} />}
      </button>
      <div className="zoom-control">
        <button type="button" className="toolbar-btn" onClick={() => canvas().zoomAt(zoom / 1.2)} disabled={frozen} title="Zoom out (Ctrl+-)" aria-label="Zoom out (Ctrl+-)">
          <Minus size={14} />
        </button>
        <button type="button" className="zoom-value" onClick={() => canvas().resetZoom()} disabled={frozen} title="Reset to 100% (Ctrl+0)" aria-label="Reset to 100% (Ctrl+0)">
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className="toolbar-btn" onClick={() => canvas().zoomAt(zoom * 1.2)} disabled={frozen} title="Zoom in (Ctrl+=)" aria-label="Zoom in (Ctrl+=)">
          <Plus size={14} />
        </button>
        <button type="button" className="toolbar-btn" onClick={() => canvas().fitToContent()} disabled={!hasWindows || frozen} title="Fit all windows (Shift+1)" aria-label="Fit all windows (Shift+1)">
          <Maximize size={14} />
        </button>
      </div>
      <div className="toolbar-divider" />
      <button type="button" className={cn('toolbar-btn toolbar-btn-accent', chatOpen && 'toolbar-btn-active')} onClick={toggleChat} title="AI assistant (Ctrl+J)" aria-label="AI assistant (Ctrl+J)">
        <Bot size={15} />
        <span className="toolbar-label">Assistant</span>
      </button>
    </div>
  );
}

export default function CanvasZone() {
  return (
    <div className="canvas-zone">
      <CanvasToolbar />
      <CanvasFilterBar />
      <CanvasViewport />
      <MindmapOutlinePanel />
      <SectionPanel />
    </div>
  );
}
