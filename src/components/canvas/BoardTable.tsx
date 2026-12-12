'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, Pencil, Plus, Star } from 'lucide-react';
import { connectorKindMeta } from '@/lib/connectors';
import { regionsForBox } from '@/lib/regions';
import EditCardDialog from '@/components/study/EditCardDialog';
import Popover from '@/components/ui/Popover';
import { closeSelectedCards } from '@/lib/group-actions';
import {
  propertyColumns,
  sortRows,
  type SortDirection,
  type TablePropertyColumn,
  type TableSortKey,
} from '@/lib/board-table';
import { SELECT_COLORS, type CardProperty } from '@/lib/card-properties';
import { cn, isModalOpen } from '@/lib/utils';
import { activeWorkspace, hiddenResourceIds, softHiddenIds, useActiveWorkspace, useCanvas, type Resource } from '@/store/canvas';
import { useWindowedRows } from '@/lib/use-windowed-rows';

const TYPE_LABELS: Record<string, string> = {
  pdf: 'PDF', note: 'Note', image: 'Image', card: 'Card', book: 'Book',
  audiobook: 'Audio', video: 'Video', article: 'Article', recorder: 'Recording', board: 'Board link',
};

type TableRow = Resource & { links: number };

/** Checkboxes should not block shortcuts; text fields still own their keys. */
function editableField(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('textarea, select, [contenteditable=""], [contenteditable="true"], .cm-editor')) return true;
  const input = target.closest('input');
  return !!input && !['checkbox', 'radio'].includes(input.getAttribute('type') ?? '');
}

/** Tags are editable in place; the full dialog is still available for everything else. */
function TagCell({ id, tags }: { id: string; tags?: string[] }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState((tags ?? []).join(', '));
  useEffect(() => setDraft((tags ?? []).join(', ')), [tags]);

  if (!editing) {
    return (
      <button
        type="button"
        className="board-table-tags"
        onClick={(event) => {
          event.stopPropagation();
          setEditing(true);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        title="Click to edit tags"
      >
        {(tags ?? []).length > 0
          ? (tags ?? []).map((tag) => <span key={tag} className="board-table-tag">{tag}</span>)
          : <span className="board-table-empty">—</span>}
      </button>
    );
  }

  const commit = () => {
    setEditing(false);
    const next = [...new Set(draft.split(',').map((tag) => tag.trim()).filter(Boolean))].slice(0, 30);
    if (next.join('|') !== (tags ?? []).join('|')) useCanvas.getState().setCardTags(id, next);
  };

  return (
    <input
      className="board-table-input"
      autoFocus
      value={draft}
      aria-label={`Tags for ${id}`}
      placeholder="tag one, tag two"
      onDoubleClick={(event) => event.stopPropagation()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          (event.target as HTMLInputElement).blur();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setDraft((tags ?? []).join(', '));
          setEditing(false);
        }
      }}
    />
  );
}

/** Clicking a link count lists the connected items and jumps to either one. */
function LinksCell({ id, count, onJump }: { id: string; count: number; onJump: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  // Only connectors/resources matter here — the whole workspace changes on
  // every pan/zoom frame and would re-render every row's links cell.
  const connectors = useCanvas((state) => activeWorkspace(state).connectors);
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const edges = useMemo(
    () => connectors.filter((connector) => connector.from === id || connector.to === id),
    [connectors, id],
  );
  const byId = useMemo(() => new Map(resources.map((resource) => [resource.id, resource])), [resources]);
  if (count === 0) return <span className="board-table-empty">—</span>;

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="board-table-links"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        title="Show connections"
      >
        {count}
      </button>
      <Popover anchorRef={anchor} open={open} onClose={() => setOpen(false)} width={260}>
        <div className="board-table-links-popover">
          <strong>Connections</strong>
          {edges.map((connector) => {
            const otherId = connector.from === id ? connector.to : connector.from;
            const other = byId.get(otherId);
            return (
              <button
                key={connector.id}
                type="button"
                className="board-table-link-row"
                onClick={() => {
                  setOpen(false);
                  onJump(otherId);
                }}
              >
                <span className="board-table-link-kind">{connectorKindMeta(connector.kind).label}</span>
                <span>{other?.title ?? otherId}</span>
                <ExternalLink size={11} />
              </button>
            );
          })}
        </div>
      </Popover>
    </>
  );
}

/** One editable property cell. Drafts commit on blur so typing is a single undo step. */
function PropertyCell({ id, prop, column }: { id: string; prop?: CardProperty; column: TablePropertyColumn }) {
  const [draft, setDraft] = useState(prop?.value ?? '');
  useEffect(() => setDraft(prop?.value ?? ''), [prop?.value]);
  if (!prop) return <span className="board-table-empty">—</span>;

  const commit = () => {
    if (draft !== prop.value) useCanvas.getState().setCardProperty(id, prop.id, draft);
  };

  if (prop.type === 'select') {
    return (
      <select
        className="board-table-select"
        value={draft}
        aria-label={`${column.name} for ${id}`}
        onDoubleClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          const value = event.target.value;
          setDraft(value);
          // A value shared across the board must be legal on this card too.
          if (value && !prop.options.includes(value)) {
            useCanvas.getState().updateCardProperty(id, prop.id, {
              options: [...prop.options, value],
              colors: { ...prop.colors, [value]: SELECT_COLORS[prop.options.length % SELECT_COLORS.length] },
            });
          }
          useCanvas.getState().setCardProperty(id, prop.id, value);
        }}
      >
        <option value="">—</option>
        {column.options.map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
    );
  }

  return (
    <input
      className="board-table-input"
      type={prop.type === 'date' ? 'date' : prop.type === 'number' ? 'number' : 'text'}
      value={draft}
      aria-label={`${column.name} for ${id}`}
      onDoubleClick={(event) => event.stopPropagation()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          commit();
          (event.target as HTMLInputElement).blur();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setDraft(prop.value);
          (event.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

/** Title edits go through applyCardEdits, exactly like the full card dialog. */
function TitleCell({ row }: { row: TableRow }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.title);
  useEffect(() => setDraft(row.title), [row.title]);

  if (!editing) {
    return (
      <button
        type="button"
        className="board-table-title"
        onClick={(event) => {
          // Mouse clicks still use double-click to rename; a keyboard
          // activation (Enter/Space) arrives with detail 0.
          if (event.detail === 0) setEditing(true);
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          setEditing(true);
        }}
        title="Double-click or press Enter on the title to rename"
      >
        {row.title}
      </button>
    );
  }
  return (
    <input
      className="board-table-input board-table-title-input"
      autoFocus
      value={draft}
      aria-label="Card title"
      onDoubleClick={(event) => event.stopPropagation()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        setEditing(false);
        if (draft.trim() && draft !== row.title) useCanvas.getState().applyCardEdits(row.id, { title: draft });
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          (event.target as HTMLInputElement).blur();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setDraft(row.title);
          setEditing(false);
        }
      }}
    />
  );
}

/** Sortable header shared by the static and property columns. */
function Header({ label, column, active, direction, onClick }: {
  label: string;
  column: TableSortKey;
  active: boolean;
  direction: SortDirection;
  onClick: (column: TableSortKey) => void;
}) {
  return (
    <th scope="col">
      <button type="button" className={cn('board-table-sort', active && 'active')} onClick={() => onClick(column)}>
        {label}
        {active && (direction === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
      </button>
    </th>
  );
}

/** Spreadsheet lens over the active board, editing the very same store records. */
export default function BoardTable() {
  const workspace = useActiveWorkspace();
  const filter = useCanvas((state) => state.filter);
  const selectedIds = useCanvas((state) => state.selectedIds);
  const sort = useCanvas((state) => state.boardTableSort);
  const { key: sortKey, direction: sortDir } = sort;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [columnOpen, setColumnOpen] = useState(false);
  const [columnName, setColumnName] = useState('');
  const [columnType, setColumnType] = useState<'text' | 'select' | 'date' | 'number'>('select');
  const [columnOptions, setColumnOptions] = useState('');
  const columnAnchor = useRef<HTMLButtonElement>(null);

  const editingCard = useCanvas((state) => editingId
    ? activeWorkspace(state).resources.find((item) => item.id === editingId && item.type === 'card')
    : undefined);

  const linkCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const connector of workspace.connectors) {
      counts.set(connector.from, (counts.get(connector.from) ?? 0) + 1);
      counts.set(connector.to, (counts.get(connector.to) ?? 0) + 1);
    }
    return counts;
  }, [workspace.connectors]);

  const hidden = hiddenResourceIds(workspace);
  const softHidden = useMemo(() => softHiddenIds(useCanvas.getState()), [workspace.resources, filter]);
  const rows = useMemo<TableRow[]>(
    () => workspace.resources
      .filter((resource) => !resource.minimized && !hidden.has(resource.id))
      .map((resource) => ({ ...resource, links: linkCounts.get(resource.id) ?? 0 })),
    [workspace.resources, hidden, linkCounts],
  );
  const columns = useMemo(() => propertyColumns(workspace.resources), [workspace.resources]);
  const sorted = useMemo(() => sortRows(rows, sortKey, sortDir), [rows, sortKey, sortDir]);
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Per-row lookups computed once, instead of scanning comments/stacks/regions
  // and property lists again for every row on every render.
  const threadCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const thread of workspace.commentThreads) {
      if (thread.anchor.kind === 'resource' && thread.anchor.resourceId) {
        counts.set(thread.anchor.resourceId, (counts.get(thread.anchor.resourceId) ?? 0) + 1);
      }
    }
    return counts;
  }, [workspace.commentThreads]);
  const stackByMember = useMemo(() => {
    const map = new Map<string, (typeof workspace.stacks)[number]>();
    for (const stack of workspace.stacks) {
      for (const member of stack.members) if (!map.has(member)) map.set(member, stack);
    }
    return map;
  }, [workspace.stacks]);
  const regionTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of rows) {
      const title = regionsForBox(workspace.regions, row)[0]?.title;
      if (title) map.set(row.id, title);
    }
    return map;
  }, [rows, workspace.regions]);
  const propsByRow = useMemo(() => {
    const map = new Map<string, Map<string, CardProperty>>();
    for (const row of rows) {
      if (!row.cardProps?.length) continue;
      const byName = new Map<string, CardProperty>();
      for (const prop of row.cardProps) {
        const key = prop.name.toLowerCase();
        if (!byName.has(key)) byName.set(key, prop);
      }
      map.set(row.id, byName);
    }
    return map;
  }, [rows]);

  const tableRef = useRef<HTMLTableElement | null>(null);
  const visibleIds = useMemo(() => sorted.map((row) => row.id), [sorted]);
  // Roving tabindex for rows: one tab stop for the whole table instead of
  // every row; arrow keys move between rows (scrolling virtual rows in).
  const [rovingId, setRovingId] = useState<string | null>(null);
  const tabbableId = (rovingId && visibleIds.includes(rovingId) ? rovingId : null)
    ?? (selectedIds.find((id) => visibleIds.includes(id)) ?? visibleIds[0] ?? null);
  const onRowKeyDown = (event: React.KeyboardEvent<HTMLTableRowElement>, rowId: string) => {
    if (event.target !== event.currentTarget) return;
    const index = visibleIds.indexOf(rowId);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = visibleIds[index + (event.key === 'ArrowDown' ? 1 : -1)];
      if (next) {
        setRovingId(next);
        virtual.scrollToId(next);
      }
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = event.key === 'Home' ? visibleIds[0] : visibleIds[visibleIds.length - 1];
      if (next) {
        setRovingId(next);
        virtual.scrollToId(next);
      }
    } else if (event.key === ' ') {
      event.preventDefault();
      setRovingId(rowId);
      useCanvas.getState().toggleSelect(rowId);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      showOnCanvas(rowId);
    }
  };
  const virtual = useWindowedRows(visibleIds, { estimate: 36, gap: 0, overscan: 6, originRef: tableRef });
  const columnCount = 11 + columns.length;
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const cardIds = rows.filter((row) => row.type === 'card').map((row) => row.id);

  const sortBy = (key: TableSortKey) => {
    useCanvas.getState().setBoardTableSort(
      key === sortKey ? { key, direction: sortDir === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' },
    );
  };

  const showOnCanvas = (id: string) => {
    useCanvas.getState().setBoardView('canvas');
    requestAnimationFrame(() => {
      useCanvas.getState().select(id);
      useCanvas.getState().focusResource(id);
    });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (useCanvas.getState().boardView !== 'table') return;
      if (event.defaultPrevented || isModalOpen() || editableField(event.target)) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) useCanvas.getState().redo();
        else useCanvas.getState().undo();
      } else if (mod && key === 'y') {
        event.preventDefault();
        useCanvas.getState().redo();
      } else if (mod && !event.altKey && key === 'd') {
        event.preventDefault();
        if (selectedIds.length > 0) useCanvas.getState().duplicateResources(selectedIds);
      } else if (mod && key === 'a') {
        event.preventDefault();
        useCanvas.getState().selectMany(visibleIds);
      } else if (event.key === '/' && !mod && !event.altKey) {
        event.preventDefault();
        useCanvas.getState().setFilterOpen(true);
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.canvas-filter-input')?.focus());
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        closeSelectedCards();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        useCanvas.getState().select(null);
      } else if (event.key === 'Enter' && selectedIds.length === 1) {
        event.preventDefault();
        showOnCanvas(selectedIds[0]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visibleIds, selectedIds]);

  const addColumn = () => {
    const name = columnName.trim();
    if (!name) return;
    const options = columnType === 'select'
      ? [...new Set(columnOptions.split(',').map((value) => value.trim()).filter(Boolean))]
      : [];
    useCanvas.getState().addSharedCardProperty(selectedIds.length > 0 ? selectedIds : cardIds, name, columnType, options);
    setColumnName('');
    setColumnOptions('');
    setColumnType('select');
    setColumnOpen(false);
  };

  return (
    <div className="board-table-view" role="region" aria-label="Board table view">
      <div className="board-table-toolbar">
        <strong>Board table</strong>
        <span className="board-table-summary">
          {sorted.length} {sorted.length === 1 ? 'item' : 'items'}
          {selectedIds.length > 0 && ` · ${selectedIds.length} selected`}
        </span>
        <div className="board-table-toolbar-actions">
          <button
            ref={columnAnchor}
            type="button"
            className="btn btn-secondary"
            onClick={() => setColumnOpen((value) => !value)}
            title="Add a shared property column"
          >
            <Plus size={13} /> Add column
          </button>
          {selectedIds.length === 1 && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                const id = selectedIds[0];
                if (workspace.resources.find((item) => item.id === id && item.type === 'card')) setEditingId(id);
              }}
              title="Edit the selected card in the full dialog"
            >
              <Pencil size={13} /> Edit card
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => showOnCanvas(selectedIds[0] ?? visibleIds[0])}
            disabled={visibleIds.length === 0}
            title="Show the item on the canvas"
          >
            <ExternalLink size={13} /> Show on canvas
          </button>
        </div>
      </div>
      <Popover anchorRef={columnAnchor} open={columnOpen} onClose={() => setColumnOpen(false)} width={260}>
        <div className="board-table-column-form">
          <strong>New property column</strong>
          <label>
            Name
            <input className="input" value={columnName} onChange={(event) => setColumnName(event.target.value)} placeholder="e.g. Status" />
          </label>
          <label>
            Type
            <select className="select" value={columnType} onChange={(event) => setColumnType(event.target.value as typeof columnType)}>
              <option value="select">Select</option>
              <option value="text">Text</option>
              <option value="date">Date</option>
              <option value="number">Number</option>
            </select>
          </label>
          {columnType === 'select' && (
            <label>
              Options (comma separated)
              <input className="input" value={columnOptions} onChange={(event) => setColumnOptions(event.target.value)} placeholder="To study, Done" />
            </label>
          )}
          <button type="button" className="btn btn-primary" onClick={addColumn} disabled={!columnName.trim()}>
            Add to {selectedIds.length > 0 ? `${selectedIds.length} selected` : 'all cards'}
          </button>
        </div>
      </Popover>

      <div className="board-table-scroll" ref={(el) => { (virtual.scrollRef as { current: HTMLElement | null }).current = el; }}>
        {sorted.length === 0 ? (
          <div className="board-table-empty-state">
            <p>No items on this board match the current view.</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => useCanvas.getState().addCard({ title: 'New card', content: '' })}
            >
              <Plus size={13} /> New card
            </button>
          </div>
        ) : (
          <table className="board-table" ref={tableRef}>
            <thead>
              <tr>
                <th scope="col" className="board-table-check">
                  <input
                    type="checkbox"
                    aria-label="Select all items"
                    checked={allSelected}
                    onChange={() => useCanvas.getState().selectMany(allSelected ? [] : visibleIds)}
                  />
                </th>
                <Header label="Item" column="title" active={sortKey === 'title'} direction={sortDir} onClick={sortBy} />
                <Header label="Type" column="type" active={sortKey === 'type'} direction={sortDir} onClick={sortBy} />
                <Header label="Source" column="source" active={sortKey === 'source'} direction={sortDir} onClick={sortBy} />
                <th scope="col">Region</th>
                <th scope="col">Comments</th>
                <th scope="col">Stack</th>
                <th scope="col">Tags</th>
                <Header label="Links" column="links" active={sortKey === 'links'} direction={sortDir} onClick={sortBy} />
                {columns.map((column) => (
                  <Header key={column.name} label={column.name} column={`prop:${column.name}`} active={sortKey === `prop:${column.name}`} direction={sortDir} onClick={sortBy} />
                ))}
                <Header label="Position" column="canvas" active={sortKey === 'canvas'} direction={sortDir} onClick={sortBy} />
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {virtual.padTop > 0 && (
                <tr aria-hidden="true"><td colSpan={columnCount} style={{ height: virtual.padTop, padding: 0, borderBottom: 'none' }} /></tr>
              )}
              {sorted.slice(virtual.range.start, virtual.range.end).map((row) => {
                const dimmed = softHidden.has(row.id);
                return (
                  <tr
                    key={row.id}
                    ref={virtual.measureFor(row.id)}
                    data-board-row={row.id}
                    tabIndex={row.id === tabbableId ? 0 : -1}
                    onFocus={() => setRovingId(row.id)}
                    onKeyDown={(event) => onRowKeyDown(event, row.id)}
                    className={cn(selected.has(row.id) && 'board-table-row-selected', dimmed && 'board-table-row-dim')}
                    onClick={(event) => {
                      setRovingId(row.id);
                      if (event.ctrlKey || event.metaKey || event.shiftKey) useCanvas.getState().toggleSelect(row.id);
                      else useCanvas.getState().select(row.id);
                    }}
                    onDoubleClick={() => showOnCanvas(row.id)}
                  >
                    <td className="board-table-check" onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.title}`}
                        checked={selected.has(row.id)}
                        onChange={() => useCanvas.getState().toggleSelect(row.id)}
                      />
                    </td>
                    <td className="board-table-item">
                      {row.type === 'card' && (
                        <button
                          type="button"
                          className={cn('board-table-star', row.starred && 'active')}
                          onClick={(event) => {
                            event.stopPropagation();
                            useCanvas.getState().toggleCardStar(row.id);
                          }}
                          title={row.starred ? 'Remove star' : 'Star this card'}
                          aria-label={row.starred ? 'Remove star' : 'Star this card'}
                        >
                          <Star size={12} fill={row.starred ? 'currentColor' : 'none'} />
                        </button>
                      )}
                      <TitleCell row={row} />
                    </td>
                    <td><span className={cn('board-table-type', `board-table-type-${row.type}`)}>{TYPE_LABELS[row.type] ?? row.type}</span></td>
                    <td>{row.source?.title ?? <span className="board-table-empty">—</span>}</td>
                    <td>{regionTitleById.get(row.id) ?? <span className="board-table-empty">—</span>}</td>
                    <td>{threadCounts.get(row.id) || <span className="board-table-empty">—</span>}</td>
                    <td>{stackByMember.has(row.id) ? (stackByMember.get(row.id)!.collapsed ? 'Stacked' : 'Fanned') : <span className="board-table-empty">—</span>}</td>
                    <td><TagCell id={row.id} tags={row.tags} /></td>
                    <td><LinksCell id={row.id} count={row.links} onJump={showOnCanvas} /></td>
                    {columns.map((column) => {
                      const prop = propsByRow.get(row.id)?.get(column.name.toLowerCase());
                      return (
                        <td key={column.name}>
                          {row.type === 'card'
                            ? <PropertyCell id={row.id} prop={prop} column={column} />
                            : <span className="board-table-empty">—</span>}
                        </td>
                      );
                    })}
                    <td className="board-table-position">{Math.round(row.x)}, {Math.round(row.y)}</td>
                    <td className="board-table-actions" onClick={(event) => event.stopPropagation()}>
                      {row.type === 'card' && (
                        <button type="button" className="icon-btn icon-btn-sm" title="Edit card" aria-label={`Edit ${row.title}`} onClick={() => setEditingId(row.id)}>
                          <Pencil size={12} />
                        </button>
                      )}
                      <button type="button" className="icon-btn icon-btn-sm" title="Show on canvas" aria-label={`Show ${row.title} on canvas`} onClick={() => showOnCanvas(row.id)}>
                        <ExternalLink size={12} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {virtual.padBottom > 0 && (
                <tr aria-hidden="true"><td colSpan={columnCount} style={{ height: virtual.padBottom, padding: 0, borderBottom: 'none' }} /></tr>
              )}
            </tbody>
          </table>
        )}
      </div>
      {editingCard && <EditCardDialog key={editingCard.id} card={editingCard} onClose={() => setEditingId(null)} />}
    </div>
  );
}
