'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Ellipsis, Eye, LayoutGrid, Pencil, Redo2, Search, Star, Table2, Undo2, Ungroup, Users } from 'lucide-react';
import { activeWorkspace, screenToWorld, useCanvas, type Resource } from '@/store/canvas';
import { useApp } from '@/store/app';
import type { Group } from '@/lib/groups';
import { openContextMenu, type MenuEntry } from '@/components/ui/ContextMenu';
import EditCardDialog from './EditCardDialog';
import { useCardLibrary, type LibraryGroupKind } from '@/store/card-library';
import { useDebouncedInput } from '@/lib/use-debounced-value';
import { useStudyScrollRef } from '@/lib/use-windowed-rows';
import VirtualGrid from '@/components/ui/VirtualGrid';
import VirtualList from '@/components/ui/VirtualList';
import { confirmDialog } from '@/store/dialogs';
import type { CardTemplate } from '@/lib/canvas-extras';
import { normalizePropertyValue, type CardProperty } from '@/lib/card-properties';
import { uid, isEditableTarget, isModalOpen } from '@/lib/utils';
import { toast } from '@/store/toast';
import { cn } from '@/lib/utils';

function sourceBook(card: Resource): string {
  if (card.source?.title) return card.source.title;
  if (card.filePath) return card.filePath.split(/[\\/]/).pop() ?? card.filePath;
  return 'No source';
}

function excerpt(card: Resource): string {
  return card.content?.trim() || card.note?.trim() || 'No content yet';
}

/** Focus the existing card on the canvas instead of opening a second copy. */
function openCard(card: Resource) {
  useApp.getState().setView('canvas');
  useCanvas.getState().focusResource(card.id);
}

interface TileProps {
  card: Resource;
  selected: boolean;
  onSelect: (id: string) => void;
  onEdit: (id: string) => void;
  onDelete: (card: Resource) => void;
  draggable?: boolean;
  measureRef?: (el: HTMLElement | null) => void;
}

function CardTile({ card, selected, onSelect, onEdit, onDelete, draggable, measureRef }: TileProps) {
  const menu = (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const items: MenuEntry[] = [
      { label: 'Open on canvas', icon: <BookOpen size={13} />, onSelect: () => openCard(card) },
      { label: 'Edit card…', icon: <Ellipsis size={13} />, onSelect: () => onEdit(card.id) },
      {
        label: card.starred ? 'Remove star' : 'Star',
        icon: <Star size={13} />,
        onSelect: () => useCanvas.getState().toggleCardStar(card.id),
      },
      { label: 'Delete card', danger: true, onSelect: () => void onDelete(card) },
    ];
    openContextMenu(event, items);
  };

  return (
    <article
      ref={measureRef}
      className={cn('lib-card', card.starred && 'lib-card-starred', selected && 'lib-card-selected')}
      style={{ '--card-accent': card.color ?? '#ffcd45' } as React.CSSProperties}
      onContextMenu={menu}
      onDoubleClick={() => openCard(card)}
      draggable={draggable}
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', card.id);
        event.dataTransfer.effectAllowed = 'move';
      }}
    >
      <div className="lib-card-head">
        <label className="lib-card-check" onDoubleClick={(event) => event.stopPropagation()} title={selected ? 'Deselect card' : 'Select card'}>
          <input type="checkbox" checked={selected} onChange={() => onSelect(card.id)} aria-label={`Select ${card.title}`} />
          <Check size={10} />
        </label>
        <button type="button" className="lib-card-title" onClick={() => openCard(card)} title={`Open ${card.title} on canvas`}>
          {card.title}
        </button>
        <button type="button" className="lib-card-menu icon-btn icon-btn-sm" onClick={menu} title="Card actions" aria-label={`Actions for ${card.title}`}>
          <Ellipsis size={15} />
        </button>
      </div>

      <p className="lib-card-text">{excerpt(card)}</p>

      <div className="lib-card-foot">
        <span className="lib-card-source" title={sourceBook(card)}>
          <BookOpen size={11} />
          <span>{sourceBook(card)}</span>
        </span>
        {card.starred && <Star size={13} fill="currentColor" className="lib-card-star" role="img" aria-label="Starred" />}
      </div>

      {(card.tags ?? []).length > 0 && (
        <div className="lib-card-tags">
          {(card.tags ?? []).map((tag) => <span key={tag} className="lib-card-tag" title={tag}>{tag}</span>)}
        </div>
      )}
    </article>
  );
}

/** Tag grouping shows a card under each of its tags; dropping only ever adds a tag. */
function groupValue(card: Resource, kind: LibraryGroupKind): string[] {
  if (kind === 'tag') return card.tags?.length ? card.tags : ['Untagged'];
  if (kind === 'book') return [sourceBook(card)];
  const name = kind.slice(5);
  const prop = card.cardProps?.find((item) => item.name === name);
  return [prop?.value || `No ${name}`];
}

export default function CardLibraryTab() {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const workspaceId = useCanvas((state) => state.activeWorkspaceId);
  const workspaceName = useCanvas((state) => activeWorkspace(state).name);
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const groups = useCanvas((state) => activeWorkspace(state).groups);
  const templates = useCanvas((state) => state.templates);
  const canUndo = useCanvas((state) => state.past.length > 0);
  const canRedo = useCanvas((state) => state.future.length > 0);
  const cards = useMemo(() => resources.filter((r) => r.type === 'card'), [resources]);

  const mode = useCardLibrary((state) => state.mode);
  const storedQuery = useCardLibrary((state) => state.query);
  // The grid re-filters and re-sorts every card, so defer store writes until
  // typing settles while keeping the field itself responsive.
  const [queryText, setQueryText] = useDebouncedInput(storedQuery, (value) => useCardLibrary.getState().setQuery(value));
  const group = useCardLibrary((state) => state.groupBy);
  const sort = useCardLibrary((state) => state.sort);
  const starredOnly = useCardLibrary((state) => state.starredOnly);
  const selectedIds = useCardLibrary((state) => state.selected);
  const groupFilter = useCardLibrary((state) => state.groupFilter);
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Keep view preferences across navigation, but drop id-bound state when the workspace changes.
  useEffect(() => { useCardLibrary.getState().syncWorkspace(workspaceId); }, [workspaceId]);

  /** Undo/redo canvas changes, keeping the library selection in sync. */
  const applyHistory = (kind: 'undo' | 'redo') => {
    useCanvas.getState()[kind]();
    const surviving = new Set(activeWorkspace(useCanvas.getState()).resources.map((resource) => resource.id));
    useCardLibrary.getState().setSelected(selectedIds.filter((id) => surviving.has(id)));
    setEditingId(null);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (useApp.getState().currentView !== 'cards' || event.defaultPrevented) return;
      if (isModalOpen() || isEditableTarget(event.target)) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('.dialog-overlay, .popover, .context-menu')) return;
      if (!event.ctrlKey && !event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        applyHistory('undo');
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        applyHistory('redo');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedIds]);

  // Resolve the card live so the properties dialog never edits a stale snapshot.
  const editingCard = useCanvas((state) => editingId
    ? activeWorkspace(state).resources.find((r) => r.id === editingId && r.type === 'card')
    : undefined);

  /** Select properties shared by name across cards, with the union of their options. */
  const selectProps = useMemo(() => {
    const map = new Map<string, { options: string[]; colors: Record<string, string> }>();
    for (const card of cards) {
      for (const prop of card.cardProps ?? []) {
        if (prop.type !== 'select') continue;
        const entry = map.get(prop.name) ?? { options: [] as string[], colors: {} as Record<string, string> };
        for (const option of prop.options) {
          if (!entry.options.includes(option)) entry.options.push(option);
          if (!entry.colors[option] && prop.colors[option]) entry.colors[option] = prop.colors[option];
        }
        map.set(prop.name, entry);
      }
    }
    return map;
  }, [cards]);

  const groupName = group.startsWith('prop:') ? group.slice(5) : null;
  const sharedOptions = groupName ? (selectProps.get(groupName)?.options ?? []) : [];
  const missingGroupIds = useMemo(() => groupName
    ? cards.filter((card) => !card.cardProps?.some((prop) => prop.name === groupName)).map((card) => card.id)
    : [], [cards, groupName]);

  const filteredCards = useMemo(() => {
    const needle = storedQuery.trim().toLowerCase();
    const inGroup = groupFilter ? new Set(groups.find((g) => g.id === groupFilter)?.members ?? []) : null;
    return cards.filter((card) => {
      if (inGroup && !inGroup.has(card.id)) return false;
      if (starredOnly && !card.starred) return false;
      if (!needle) return true;
      return [
        card.title, card.content, card.note, ...(card.tags ?? []), sourceBook(card),
        ...(card.cardProps ?? []).flatMap((prop) => [prop.name, prop.value]),
      ].filter(Boolean).join(' ').toLowerCase().includes(needle);
    });
  }, [cards, storedQuery, starredOnly, groupFilter, groups]);

  const visible = useMemo(() => [...filteredCards].sort((a, b) => {
    if (sort === 'starred') return Number(!!b.starred) - Number(!!a.starred) || a.title.localeCompare(b.title);
    if (sort === 'source') return sourceBook(a).localeCompare(sourceBook(b)) || a.title.localeCompare(b.title);
    return a.title.localeCompare(b.title);
  }), [filteredCards, sort]);

  const columns = useMemo(() => {
    if (mode !== 'kanban') return [];
    const values = new Map<string, Resource[]>();
    if (groupName) for (const option of sharedOptions) values.set(option, []);
    for (const card of visible) {
      for (const value of groupValue(card, group)) {
        const list = values.get(value) ?? [];
        list.push(card);
        values.set(value, list);
      }
    }
    return [...values.entries()].sort(([a], [b]) => {
      if (!a || a.startsWith('No ')) return 1;
      if (!b || b.startsWith('No ')) return -1;
      return a.localeCompare(b);
    });
  }, [visible, mode, group, groupName, sharedOptions]);

  const groupedIds = useMemo(() => new Set(groups.flatMap((g) => g.members)), [groups]);
  const ungrouped = useMemo(() => visible.filter((card) => !groupedIds.has(card.id)), [visible, groupedIds]);
  const starredCount = useMemo(() => cards.filter((card) => card.starred).length, [cards]);
  const sourceCount = useMemo(() => new Set(cards.map(sourceBook).filter((book) => book !== 'No source')).size, [cards]);
  const generatedCount = useMemo(() => groups.filter((item) => item.sourceProperty).length, [groups]);
  const isFiltered = !!storedQuery.trim() || starredOnly || !!groupFilter;

  const deleteCard = async (card: Resource) => {
    const ok = await confirmDialog({
      title: `Delete “${card.title}”?`,
      message: 'The card is removed from this workspace. The source file, if any, is not touched.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    useCanvas.getState().closeResources([card.id]);
    useCardLibrary.getState().setSelected(selectedIds.filter((id) => id !== card.id));
    if (editingId === card.id) setEditingId(null);
  };

  const groupSelected = () => {
    if (selectedIds.length < 2) return;
    const canvas = useCanvas.getState();
    canvas.createGroup(selectedIds);

    // Put the new group in one visible cluster; otherwise its frame can span
    // scattered cards off-screen and look as though nothing happened.
    const workspace = activeWorkspace(canvas);
    const members = selectedIds
      .map((id) => workspace.resources.find((resource) => resource.id === id))
      .filter((resource): resource is Resource => !!resource);
    const { viewport } = canvas;
    const center = screenToWorld(workspace.view, { x: viewport.width / 2, y: viewport.height / 2 });
    const columns = Math.ceil(Math.sqrt(members.length));
    const rows = Math.ceil(members.length / columns);
    const cellWidth = Math.max(280, ...members.map((member) => member.width)) + 40;
    const cellHeight = Math.max(180, ...members.map((member) => member.height)) + 40;
    const positions: Record<string, { x: number; y: number }> = {};
    members.forEach((member, index) => {
      positions[member.id] = {
        x: Math.round(center.x - (columns * cellWidth) / 2 + (index % columns) * cellWidth),
        y: Math.round(center.y - (rows * cellHeight) / 2 + Math.floor(index / columns) * cellHeight),
      };
    });
    canvas.placeResources(positions, { reconcile: false, record: false });
    useApp.getState().setView('canvas');
    useCanvas.getState().focusResource(selectedIds[0]);
    toast.success(`Grouped ${selectedIds.length} cards`, 'Arranged and shown on the canvas');
    useCardLibrary.getState().setSelected([]);
  };
  const addSelectedTo = (groupId: string) => {
    if (!groupId || selectedIds.length === 0) return;
    useCanvas.getState().addToGroup(groupId, selectedIds);
    useCardLibrary.getState().setSelected([]);
  };
  const removeSelected = () => {
    if (selectedIds.length === 0) return;
    useCanvas.getState().removeFromGroups(selectedIds);
    useCardLibrary.getState().setSelected([]);
  };
  const ungroup = (item: Group) => {
    useCanvas.getState().ungroup(item.id);
    if (groupFilter === item.id) useCardLibrary.getState().setGroupFilter(null);
    useCardLibrary.getState().setSelected([]);
  };
  const commitRename = (item: Group) => {
    const value = renameText.trim();
    if (value) useCanvas.getState().renameGroup(item.id, value);
    setRenaming(null);
  };

  /** Drop a tile into another Kanban column, updating the underlying card field. */
  const moveToColumn = (cardId: string, value: string) => {
    const card = cards.find((item) => item.id === cardId);
    if (!card) return;
    if (group === 'tag') {
      // Untagged is a read-only bucket; dropping elsewhere adds a tag, never replaces.
      if (!value || value === 'Untagged' || (card.tags ?? []).includes(value)) return;
      useCanvas.getState().applyCardEdits(cardId, { tags: [...(card.tags ?? []), value] });
      return;
    }
    if (!groupName) return; // A card's source book is immutable here.
    const name = groupName;
    const definition = cards.flatMap((item) => item.cardProps ?? []).find((item) => item.name === name && item.type === 'select');
    const existing = card.cardProps?.find((item) => item.name === name);
    const options = [...new Set([...sharedOptions, ...(existing?.options ?? []), ...(value ? [value] : [])])];
    const colors = { ...(definition?.colors ?? {}), ...(existing?.colors ?? {}) };
    options.forEach((option, index) => {
      if (!colors[option]) colors[option] = ['#3B82F6', '#DB2777', '#16A34A', '#EA580C', '#7C3AED'][index % 5];
    });
    const base: CardProperty = existing ?? definition ?? { id: uid(), name, type: 'select', options, colors, value: '' };
    const nextValue = normalizePropertyValue({ ...base, type: 'select', options }, value);
    const cardProps = existing
      ? (card.cardProps ?? []).map((item) => item.name === name ? { ...item, type: 'select' as const, options, colors, value: nextValue } : item)
      : [...(card.cardProps ?? []), { ...base, id: uid(), type: 'select' as const, options, colors, value: nextValue }];
    useCanvas.getState().applyCardEdits(cardId, { cardProps });
  };

  const tile = (card: Resource, draggable = false, measureRef?: (el: HTMLElement | null) => void) => (
    <CardTile
      key={card.id}
      card={card}
      selected={selected.has(card.id)}
      onSelect={(id) => useCardLibrary.getState().toggleSelected(id)}
      onEdit={setEditingId}
      onDelete={deleteCard}
      draggable={draggable}
      measureRef={measureRef}
    />
  );
  const { anchorRef, scrollRef } = useStudyScrollRef();
  const cardGridProps = {
    keyOf: (card: Resource) => card.id,
    renderItem: (card: Resource, measureRef?: (el: HTMLElement | null) => void) => tile(card, false, measureRef),
    className: 'lib-card-grid',
    scrollRef,
    estimate: 162,
    gap: 14,
  };

  return (
    <div className="page card-library-page">
      <div ref={anchorRef} />
      <header className="card-library-header">
        <div className="card-library-heading">
          <h2>Card Library</h2>
          <p className="muted">{workspaceName} · {cards.length} card{cards.length === 1 ? '' : 's'} in this workspace</p>
        </div>
        <div className="card-library-actions">
          <div className="card-library-history" role="group" aria-label="Card library history">
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => applyHistory('undo')} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo (Ctrl+Z)">
              <Undo2 size={15} />
            </button>
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => applyHistory('redo')} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo (Ctrl+Shift+Z)">
              <Redo2 size={15} />
            </button>
          </div>
          <div className="segmented" role="group" aria-label="Card library view">
          <button type="button" className={cn(mode === 'cards' && 'active')} onClick={() => useCardLibrary.getState().setMode('cards')} title="Card grid view">
            <LayoutGrid size={14} /> Cards
          </button>
          <button type="button" className={cn(mode === 'kanban' && 'active')} onClick={() => useCardLibrary.getState().setMode('kanban')} title="Kanban board view">
            <Table2 size={14} /> Kanban
          </button>
          <button type="button" className={cn(mode === 'groups' && 'active')} onClick={() => useCardLibrary.getState().setMode('groups')} title="Canvas groups view">
            <Users size={14} /> Groups
          </button>
          </div>
        </div>
      </header>

      <div className="card-library-toolbar">
        <div className="search-field">
          <Search size={14} />
          <input className="input" value={queryText} onChange={(event) => setQueryText(event.target.value)} placeholder="Search cards…" aria-label="Search cards" />
        </div>
        <label className="lib-toolbar-field">
          <span>Sort</span>
          <select className="select" value={sort} onChange={(event) => useCardLibrary.getState().setSort(event.target.value as typeof sort)} aria-label="Sort cards">
            <option value="title">Title</option>
            <option value="starred">Starred first</option>
            <option value="source">Source book</option>
          </select>
        </label>
        {mode === 'kanban' && (
          <label className="lib-toolbar-field">
            <span>Group by</span>
            <select className="select" value={group} onChange={(event) => useCardLibrary.getState().setGroupBy(event.target.value as LibraryGroupKind)} aria-label="Group cards by">
              <option value="tag">Tag</option>
              <option value="book">Source book</option>
              {[...new Set([...selectProps.keys(), ...(groupName ? [groupName] : [])])]
                .sort((a, b) => a.localeCompare(b))
                .map((name) => <option key={name} value={`prop:${name}`}>{name}</option>)}
            </select>
          </label>
        )}
        <button
          type="button"
          className={cn('btn lib-star-filter', starredOnly && 'btn-secondary')}
          onClick={() => useCardLibrary.getState().setStarredOnly(!starredOnly)}
          aria-pressed={starredOnly}
          title="Show only starred cards"
        >
          <Star size={13} fill={starredOnly ? 'currentColor' : 'none'} /> Starred
        </button>
        {groupFilter && (
          <button type="button" className="btn btn-secondary lib-filter-chip" onClick={() => useCardLibrary.getState().setGroupFilter(null)} title="Clear group filter">
            <Users size={12} /> {groups.find((g) => g.id === groupFilter)?.title ?? 'Group'} <span aria-hidden="true">✕</span>
          </button>
        )}
        {mode === 'cards' && templates.filter((item) => item.kind === 'card').length > 0 && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={(event) => openContextMenu(event, templates.filter((item): item is CardTemplate => item.kind === 'card').map((template) => ({
              label: template.name,
              icon: <LayoutGrid size={13} />,
              onSelect: () => {
                const canvas = useCanvas.getState();
                canvas.addCard({
                  title: template.title || template.name,
                  content: template.content,
                  note: template.note,
                  color: template.color,
                });
                const created = activeWorkspace(useCanvas.getState()).resources.at(-1);
                if (created) useCanvas.getState().applyCardEdits(created.id, {
                  tags: template.tags,
                  cardProps: template.cardProps as CardProperty[],
                });
              },
            })))}
            title="Create a card from a saved template"
          >
            New from template…
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => useCardLibrary.getState().setSelected(visible.map((card) => card.id))}
          disabled={visible.length === 0 || visible.every((card) => selected.has(card.id))}
          title="Select all cards currently shown"
        >
          Select all
        </button>
        {mode === 'kanban' && groupName && missingGroupIds.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => useCanvas.getState().addSharedCardProperty(
              missingGroupIds,
              groupName,
              'select',
              sharedOptions.length > 0 ? sharedOptions : ['To do', 'In progress', 'Done'],
            )}
            title={`Add a shared ${groupName} select property to cards that do not have one`}
          >
            Add {groupName} to {missingGroupIds.length} card{missingGroupIds.length === 1 ? '' : 's'}
          </button>
        )}
        {generatedCount > 0 && (
          <button type="button" className="btn btn-ghost" onClick={() => useCanvas.getState().clearPropertyGroups()} title="Remove generated canvas groups">
            Clear generated groups
          </button>
        )}
        <div className="lib-toolbar-spacer" />

        {mode === 'kanban' && columns.length > 0 && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={group === 'tag' && selectedIds.length < 2}
            title={group === 'tag'
              ? (selectedIds.length < 2
                ? 'Select at least two cards — a card can have several tags, so choose which ones to group'
                : 'Group the selected cards on the canvas')
              : 'Arrange these cards on the canvas into coloured frames'}
            onClick={() => {
              if (group === 'tag') {
                groupSelected();
                return;
              }
              const options = columns.filter(([value]) => value && !value.startsWith('No ')).map(([value], index) => ({
                value,
                color: selectProps.get(groupName ?? '')?.colors[value]
                  ?? ['#3B82F6', '#DB2777', '#16A34A', '#EA580C', '#7C3AED'][index % 5],
              }));
              if (group === 'book') useCanvas.getState().groupCardsByField('book', options);
              else if (groupName) useCanvas.getState().groupByProperty(groupName, options);
            }}
          >
            <LayoutGrid size={14} /> Group on canvas
          </button>
        )}
      </div>

      {selectedIds.length > 0 && (
        <div className="lib-selection-bar" role="group" aria-label="Selected card actions">
          <strong>{selectedIds.length} selected</strong>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={groupSelected}
            disabled={selectedIds.length < 2}
            title={selectedIds.length < 2 ? 'Select at least two cards to make a group' : 'Create a new canvas group from the selected cards'}
          >
            <Users size={13} /> Group on canvas
          </button>
          {groups.length > 0 && (
            <label className="lib-add-to">
              <span>Add to</span>
              <select className="select" value="" onChange={(event) => addSelectedTo(event.target.value)} aria-label="Add selected cards to a group">
                <option value="">Choose a group…</option>
                {groups.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </label>
          )}
          <button type="button" className="btn btn-ghost" onClick={removeSelected} title="Remove selected cards from all groups">
            <Ungroup size={13} /> Remove from groups
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => useCardLibrary.getState().setSelected([])}>Clear selection</button>
        </div>
      )}

      <div className="card-library-stats" aria-label="Library summary">
        <span><strong>{cards.length}</strong> total</span>
        <span><strong>{starredCount}</strong> starred</span>
        <span><strong>{sourceCount}</strong> source{sourceCount === 1 ? '' : 's'}</span>
        <span><strong>{groups.length}</strong> canvas group{groups.length === 1 ? '' : 's'}</span>
        {isFiltered && <span className="muted">showing {visible.length} of {cards.length}</span>}
      </div>

      {cards.length === 0 ? (
        <div className="empty-state">
          <h2>No cards yet</h2>
          <p>Capture text from a PDF or create a note card on the canvas — it will appear here.</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="empty-state">
          <h2>No matching cards</h2>
          <p>Try a different search, or turn off the starred / group filter.</p>
          <button type="button" className="btn btn-secondary" onClick={() => { setQueryText(''); useCardLibrary.getState().clearFilters(); }}>
            Clear filters
          </button>
        </div>
      ) : mode === 'groups' ? (
        <>
          {groups.length === 0 && <div className="lib-hint">No canvas groups yet. Select cards and choose <strong>Group on canvas</strong> to make one.</div>}
          <div className="lib-group-sections">
            {groups.map((item) => {
              const members = visible.filter((card) => item.members.includes(card.id));
              return (
                <section
                  key={item.id}
                  className="lib-group-section"
                  style={{ '--group-color': item.color } as React.CSSProperties}
                  aria-label={`Group ${item.title}`}
                >
                  <header className="lib-group-head">
                    <span className="lib-group-dot" />
                    {renaming === item.id ? (
                      <input
                        className="input input-sm lib-group-rename"
                        value={renameText}
                        onChange={(event) => setRenameText(event.target.value)}
                        onBlur={() => commitRename(item)}
                        onKeyDown={(event) => { if (event.key === 'Enter') commitRename(item); if (event.key === 'Escape') setRenaming(null); }}
                        aria-label="Group name"
                        autoFocus
                      />
                    ) : (
                      <strong className="lib-group-name" title={item.title}>{item.title}</strong>
                    )}
                    <span className="lib-group-count">{members.length}</span>
                    <div className="lib-group-actions">
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title="Show only this group's cards"
                        aria-label={`Show only ${item.title}`}
                        onClick={() => { useCardLibrary.getState().setGroupFilter(item.id); useCardLibrary.getState().setMode('cards'); }}
                      >
                        <Eye size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title="Rename group"
                        aria-label={`Rename ${item.title}`}
                        onClick={() => { setRenaming(item.id); setRenameText(item.title); }}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm icon-btn-danger"
                        title="Ungroup (keeps the cards)"
                        aria-label={`Ungroup ${item.title}`}
                        onClick={() => ungroup(item)}
                      >
                        <Ungroup size={13} />
                      </button>
                    </div>
                  </header>
                  {members.length > 0 ? (
                    <VirtualGrid items={members} {...cardGridProps} />
                  ) : (
                    <p className="lib-group-empty muted">No cards in this group match the current filters.</p>
                  )}
                </section>
              );
            })}
            {ungrouped.length > 0 && (
              <section className="lib-group-section lib-group-ungrouped" aria-label="Ungrouped cards">
                <header className="lib-group-head">
                  <span className="lib-group-dot" />
                  <strong className="lib-group-name">Ungrouped</strong>
                  <span className="lib-group-count">{ungrouped.length}</span>
                </header>
                <VirtualGrid items={ungrouped} {...cardGridProps} />
              </section>
            )}
          </div>
        </>
      ) : mode === 'cards' ? (
        <VirtualGrid items={visible} {...cardGridProps} />
      ) : (
        <>
          {groupName && sharedOptions.length === 0 && (
            <div className="lib-hint">
              No card has a <strong>{groupName}</strong> property yet. Add one to use Kanban — or choose <strong>Tag</strong> to group by the tags you already use.
            </div>
          )}
          <div className="lib-kanban">
          {columns.map(([value, items]) => {
            const allSelected = items.length > 0 && items.every((card) => selected.has(card.id));
            const canDrop = group !== 'book' && !(group === 'tag' && (!value || value === 'Untagged'));
            return (
              <section
                key={value || '__none'}
                className={cn('lib-kanban-col', !value && 'lib-kanban-none')}
                aria-label={`${value || 'Ungrouped'} column, ${items.length} cards`}
                onDragOver={(event) => { if (canDrop) event.preventDefault(); }}
                onDrop={(event) => {
                  if (!canDrop) return;
                  event.preventDefault();
                  const id = event.dataTransfer.getData('text/plain') || draggingId;
                  if (id) moveToColumn(id, value);
                  setDraggingId(null);
                }}
              >
                <header className="lib-kanban-head">
                  <label className="lib-kanban-check" onDoubleClick={(event) => event.stopPropagation()} title={allSelected ? 'Deselect column' : 'Select all cards in this column'}>
                    <input type="checkbox" checked={allSelected} onChange={() => useCardLibrary.getState().toggleMany(items.map((card) => card.id))} aria-label={`Select all cards in ${value || 'Ungrouped'}`} />
                    <Check size={10} />
                  </label>
                  <span className="lib-kanban-dot" />
                  <strong className="lib-kanban-name" title={value || 'Ungrouped'}>{value || 'Ungrouped'}</strong>
                  <span className="lib-kanban-count">{items.length}</span>
                </header>
                <VirtualList
                  className="lib-kanban-items"
                  items={items}
                  keyOf={(card) => card.id}
                  scrollRef={scrollRef}
                  estimate={150}
                  gap={10}
                  renderItem={(card, measureRef) => (
                    <div onDragStart={() => setDraggingId(card.id)} onDragEnd={() => setDraggingId(null)}>
                      {tile(card, canDrop, measureRef)}
                    </div>
                  )}
                />
              </section>
            );
          })}
          </div>
        </>
      )}
      {editingCard && <EditCardDialog key={editingCard.id} card={editingCard} onClose={() => setEditingId(null)} />}
    </div>
  );
}
