'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronUp, Eye, EyeOff, Filter, ListFilter, X } from 'lucide-react';
import Popover from '@/components/ui/Popover';
import { filterFacets, isFilterActive, matchingIds, type CanvasFilter } from '@/lib/canvas-filter';
import { useDebouncedInput } from '@/lib/use-debounced-value';
import { cn } from '@/lib/utils';
import { activeWorkspace, useCanvas } from '@/store/canvas';
import { useFocus } from '@/store/focus';

const TYPE_LABELS: Record<string, string> = {
  pdf: 'PDFs', note: 'Notes', image: 'Images', card: 'Cards', book: 'Books',
  audiobook: 'Audio', video: 'Video', article: 'Articles', recorder: 'Recordings', board: 'Boards',
};

function FilterGroup({
  title,
  values,
  selected,
  labelOf,
  onToggle,
}: {
  title: string;
  values: string[];
  selected: string[];
  labelOf?: (value: string) => string;
  onToggle: (value: string) => void;
}) {
  if (values.length === 0) return null;
  return (
    <div className="canvas-filter-group">
      <div className="canvas-filter-group-title">{title}</div>
      <div className="canvas-filter-options">
        {values.map((value) => (
          <button
            key={value}
            type="button"
            className={cn('canvas-filter-option', selected.includes(value) && 'active')}
            aria-pressed={selected.includes(value)}
            onClick={() => onToggle(value)}
          >
            {labelOf ? labelOf(value) : value}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Compact bar under the canvas toolbar; all controls write the one shared filter. */
export default function CanvasFilterBar() {
  const open = useCanvas((state) => state.filterOpen);
  const filter = useCanvas((state) => state.filter);
  const setFilter = useCanvas((state) => state.setFilter);
  const clearFilter = useCanvas((state) => state.clearFilter);
  const setFilterOpen = useCanvas((state) => state.setFilterOpen);
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const focusedId = useFocus((state) => state.focusedId);
  // Text filtering scans every window, so only push to the shared filter once
  // typing settles. The input itself still updates on every keystroke.
  const [queryText, setQueryText] = useDebouncedInput(filter.query, (value) => setFilter({ query: value }));
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setMenuOpen(false);
      return;
    }
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const facets = useMemo(() => filterFacets(resources), [resources]);
  const activeCount = filter.tags.length + filter.statuses.length + filter.types.length;
  const matchCount = useMemo(() => {
    const forced = new Set(resources.filter((resource) => resource.maximized || resource.id === focusedId).map((resource) => resource.id));
    return matchingIds(resources, filter, forced).size;
  }, [resources, filter, focusedId]);

  const toggle = (key: 'tags' | 'statuses' | 'types', value: string) => {
    const current = filter[key];
    // Carry any pending text along so toggling a facet cannot drop it.
    setFilter({ query: queryText, [key]: current.includes(value) ? current.filter((item) => item !== value) : [...current, value] } as Partial<CanvasFilter>);
  };

  if (!open) return null;

  return (
    <div className="canvas-filter-bar" role="search" aria-label="Filter canvas items">
      <Filter size={14} className="canvas-filter-icon" />
      <input
        ref={inputRef}
        className="canvas-filter-input"
        value={queryText}
        onChange={(event) => setQueryText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            setQueryText('');
            clearFilter();
          }
        }}
        placeholder="Filter canvas items by text…"
        aria-label="Filter canvas items by text"
        dir="auto"
      />
      <button
        ref={menuRef}
        type="button"
        className={cn('canvas-filter-chip', activeCount > 0 && 'active')}
        onClick={() => setMenuOpen((value) => !value)}
        aria-expanded={menuOpen}
        title="Filter by tag, status or type"
      >
        <ListFilter size={13} />
        Filters
        {activeCount > 0 && <span className="canvas-filter-badge">{activeCount}</span>}
      </button>
      <Popover anchorRef={menuRef} open={menuOpen} onClose={() => setMenuOpen(false)} width={280}>
        <div className="canvas-filter-menu">
          <FilterGroup title="Tags" values={facets.tags} selected={filter.tags} onToggle={(value) => toggle('tags', value)} />
          <FilterGroup title="Status" values={facets.statuses} selected={filter.statuses} onToggle={(value) => toggle('statuses', value)} />
          <FilterGroup title="Type" values={facets.types} selected={filter.types} labelOf={(value) => TYPE_LABELS[value] ?? value} onToggle={(value) => toggle('types', value)} />
          {facets.tags.length + facets.statuses.length + facets.types.length === 0 && (
            <p className="canvas-filter-empty">Add cards with tags or a Status property to filter by them.</p>
          )}
        </div>
      </Popover>
      <button
        type="button"
        className={cn('canvas-filter-chip', filter.isolate && 'active')}
        onClick={() => setFilter({ query: queryText, isolate: !filter.isolate })}
        aria-pressed={filter.isolate}
        title={filter.isolate ? 'Show all items again' : 'Hide every item that does not match'}
      >
        {filter.isolate ? <EyeOff size={13} /> : <Eye size={13} />}
        Isolate
      </button>
      <span className="canvas-filter-count" aria-live="polite">
        {isFilterActive(filter) ? `${matchCount} of ${resources.length} match` : `${resources.length} items`}
      </span>
      {isFilterActive(filter) && (
        <button type="button" className="icon-btn icon-btn-sm" onClick={() => { setQueryText(''); clearFilter(); }} title="Clear filter" aria-label="Clear filter">
          <X size={13} />
        </button>
      )}
      <button type="button" className="icon-btn icon-btn-sm" onClick={() => setFilterOpen(false)} title="Hide filter bar" aria-label="Hide filter bar">
        <ChevronUp size={13} />
      </button>
    </div>
  );
}
