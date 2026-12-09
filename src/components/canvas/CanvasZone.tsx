'use client';

import React, { useMemo, useRef, useState } from 'react';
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
  ListChecks,
  ListTree,
  Layers3,
  Lock,
  MapPinned,
  Maximize,
  MessageSquare,
  Network,
  Mic,
  Minus,
  NotebookPen,
  PanelLeft,
  Newspaper,
  Plus,
  Redo2,
  Rows3,
  Search,
  Sparkles,
  Table2,
  Undo2,
  Unlock,
} from 'lucide-react';
import CanvasViewport from './CanvasViewport';
import BoardTable from './BoardTable';
import CanvasFilterBar from './CanvasFilterBar';
import CanvasSearchBar from './CanvasSearchBar';
import ConnectorLegendPanel from './ConnectorLegendPanel';
import MindmapOutlinePanel from './MindmapOutlinePanel';
import SectionPanel from './SectionPanel';
import RegionsPanel from './RegionsPanel';
import PresentationPanel from './PresentationPanel';
import PresentationOverlay from './PresentationOverlay';
import CommentToolsPanel from './CommentToolsPanel';
import BoardSwitcher from './BoardSwitcher';
import ActivityPanel from './ActivityPanel';
import Popover from '@/components/ui/Popover';
import { MenuList } from '@/components/ui/ContextMenu';
import { activeWorkspace, useCanvas } from '@/store/canvas';
import { useFocus } from '@/store/focus';
import { useApp } from '@/store/app';
import { useSettings } from '@/store/settings';
import { createMindmap } from '@/lib/mindmap-actions';
import { useOutlinePanel } from '@/store/outline-panel';
import { useSectionsPanel } from '@/store/sections-panel';
import { useRegionsPanel } from '@/store/regions-panel';
import { addWebArticle, createNewNote, pickAndImport } from '@/lib/workspace-actions';
import { cn } from '@/lib/utils';
import { openShortcuts } from '@/lib/help';
import { tidyWorkspace } from '@/lib/group-actions';
import { propertyColumns } from '@/lib/board-table';
import { filterFacets } from '@/lib/canvas-filter';
import { SELECT_COLORS } from '@/lib/card-properties';
import { toast } from '@/store/toast';

function ArrangeMenu({ hasWindows }: { hasWindows: boolean }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const canvas = useCanvas.getState;
  const selectedIds = useCanvas((state) => state.selectedIds);
  const atPointer = useSettings((state) => state.newItemAtPointer);
  const sectionsOpen = useSectionsPanel((state) => state.open);
  const toggleSections = useSectionsPanel((state) => state.toggle);
  const updateSettings = useSettings((state) => state.update);
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const statusOptionList = useMemo(() => {
    const status = propertyColumns(resources).find((column) => column.name.toLowerCase() === 'status');
    return (status?.options ?? []).map((value, index) => ({ value, color: status?.colors[value] ?? SELECT_COLORS[index % SELECT_COLORS.length] }));
  }, [resources]);
  const tagOptions = useMemo(
    () => filterFacets(resources).tags.map((value, index) => ({ value, color: SELECT_COLORS[index % SELECT_COLORS.length] })),
    [resources],
  );
  const hasGeneratedGroups = useCanvas((state) => activeWorkspace(state).groups.some((group) => !!group.sourceProperty));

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
              { label: 'Tidy up', icon: <Sparkles size={13} />, disabled: !hasWindows, onSelect: () => tidyWorkspace() },
              {
                label: 'Stack selection',
                icon: <Layers3 size={13} />,
                disabled: selectedIds.length < 2,
                onSelect: () => canvas().createStack(selectedIds),
              },
              {
                label: 'Cluster linked cards',
                icon: <Network size={13} />,
                disabled: !hasWindows,
                onSelect: () => {
                  const count = canvas().groupByConnections();
                  toast.success(`Grouped cards into ${count} connection cluster${count === 1 ? '' : 's'}`, 'Groups and positions are undoable');
                },
              },
              {
                label: 'Group by Status',
                icon: <ListChecks size={13} />,
                disabled: statusOptionList.length === 0,
                onSelect: () => canvas().groupByProperty('Status', statusOptionList),
              },
              {
                label: 'Group by tag',
                icon: <ListChecks size={13} />,
                disabled: tagOptions.length === 0,
                onSelect: () => canvas().groupCardsByField('tag', tagOptions),
              },
              {
                label: 'Clear generated groups',
                icon: <Rows3 size={13} />,
                disabled: !hasGeneratedGroups,
                onSelect: () => canvas().clearPropertyGroups(),
              },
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
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const zoom = useCanvas((state) => activeWorkspace(state).view.zoom);
  const canUndo = useCanvas((state) => state.past.length > 0);
  const canRedo = useCanvas((state) => state.future.length > 0);
  const locked = useCanvas((state) => state.locked);
  const chatOpen = useApp((state) => state.chatOpen);
  const toggleChat = useApp((state) => state.toggleChat);
  const sectionsOpen = useSectionsPanel((state) => state.open);
  const toggleSections = useSectionsPanel((state) => state.toggle);
  const regionsOpen = useRegionsPanel((state) => state.open);
  const selectedIds = useCanvas((state) => state.selectedIds);
  const toggleRegions = useRegionsPanel((state) => state.toggle);
  const filterOpen = useCanvas((state) => state.filterOpen);
  const filterActive = useCanvas((state) => state.filter.query.trim() !== '' || state.filter.tags.length > 0 || state.filter.statuses.length > 0 || state.filter.types.length > 0);
  const boardView = useCanvas((state) => state.boardView);
  const canvasSearchOpen = useCanvas((state) => state.canvasSearchOpen);
  const focused = useFocus((state) => state.focusedId !== null);
  const frozen = locked || resources.some((r) => r.maximized);
  // The table cannot show a full-screen window; restore it before switching.
  const tableDisabled = resources.some((r) => r.maximized) || focused;
  const hasWindows = resources.some((r) => !r.minimized);
  const canvas = useCanvas.getState;
  return (
    <div className="canvas-toolbar">

      <BoardSwitcher />
      <div className="toolbar-divider" />
      <button
        type="button"
        className={cn('toolbar-btn', boardView === 'canvas' && 'toolbar-btn-active')}
        onClick={() => canvas().setBoardView('canvas')}
        title="Map view"
        aria-label="Map view"
        aria-pressed={boardView === 'canvas'}
      >
        <LayoutDashboard size={14} />
        <span className="toolbar-label">Map</span>
      </button>
      <button
        type="button"
        className={cn('toolbar-btn', boardView === 'table' && 'toolbar-btn-active')}
        onClick={() => canvas().setBoardView('table')}
        disabled={tableDisabled}
        title={tableDisabled ? 'Restore the focused or maximized window to use table view' : 'Table view — sort and edit the board as rows'}
        aria-label="Table view"
        aria-pressed={boardView === 'table'}
      >
        <Table2 size={14} />
        <span className="toolbar-label">Table</span>
      </button>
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
      <PresentationPanel />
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
        className={cn('toolbar-btn', regionsOpen && 'toolbar-btn-active')}
        onClick={toggleRegions}
        title="Mapped regions"
        aria-label="Mapped regions"
        aria-pressed={regionsOpen}
      >
        <MapPinned size={14} />
        <span className="toolbar-label">Regions</span>
      </button>
      <CommentToolsPanel />
      <button
        type="button"
        className={cn('toolbar-btn', canvasSearchOpen && 'toolbar-btn-active')}
        onClick={() => canvas().setCanvasSearchOpen(!canvasSearchOpen)}
        title="Search text inside this canvas's documents"
        aria-label="Search this canvas"
        aria-pressed={canvasSearchOpen}
      >
        <Search size={14} />
        <span className="toolbar-label">Search</span>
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
  const boardView = useCanvas((state) => state.boardView);
  return (
    <div className="canvas-zone">
      <CanvasToolbar />
      <CanvasFilterBar />
      <CanvasSearchBar />
      {boardView === 'table' ? <BoardTable /> : (
        <>
          <CanvasViewport />
          <MindmapOutlinePanel />
          <SectionPanel />
          <RegionsPanel />
          <PresentationOverlay />
        </>
      )}
    </div>
  );
}
