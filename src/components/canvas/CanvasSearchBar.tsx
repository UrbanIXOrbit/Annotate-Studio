'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import { buildHit, scoreDocs, tokenize, type ScoredDoc } from '@/lib/global-search';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { cn } from '@/lib/utils';
import { activeWorkspace, useCanvas, type Resource } from '@/store/canvas';
import { canvasSearchDocs, ensureSearchIndex, openSearchHit, useSearch } from '@/store/search';

interface ResultGroup {
  key: string;
  resource?: Resource;
  title: string;
  hits: ScoredDoc[];
}

/** Canvas-local full-text search across the documents and annotations on this board. */
export default function CanvasSearchBar() {
  const open = useCanvas((state) => state.canvasSearchOpen);
  // Only the id and resource list are needed; the whole workspace would change
  // on every pan frame and re-run the search.
  const workspaceId = useCanvas((state) => activeWorkspace(state).id);
  const resources = useCanvas((state) => activeWorkspace(state).resources);
  const [query, setQuery] = useState('');
  // The input stays instant; searching the whole board waits for typing to settle.
  const settledQuery = useDebouncedValue(query, 120);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const indexing = useSearch((state) => state.indexing);
  const revision = indexing.done + indexing.total;

  useEffect(() => {
    if (open) ensureSearchIndex();
  }, [open]);

  // Scoring is exhaustive but cheap; snippets are built only for the hits in
  // groups the user actually expands (see displayedHit below).
  const terms = useMemo(() => tokenize(settledQuery), [settledQuery]);
  const results = useMemo(() => {
    const needle = settledQuery.trim();
    if (!needle) return [];
    const docs = canvasSearchDocs(workspaceId);
    return scoreDocs(docs, needle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledQuery, workspaceId, resources, revision]);

  const byId = useMemo(() => new Map(resources.map((resource) => [resource.id, resource])), [resources]);
  const byPath = useMemo(() => {
    const map = new Map<string, Resource>();
    for (const resource of resources) {
      if (resource.filePath && !map.has(resource.filePath)) map.set(resource.filePath, resource);
    }
    return map;
  }, [resources]);

  const resourceFor = (entry: ScoredDoc): Resource | undefined => {
    const { doc } = entry;
    if (doc.resourceId) return byId.get(doc.resourceId);
    if (doc.path.startsWith('resource:')) return undefined;
    return byPath.get(doc.path);
  };

  const displayedHit = (entry: ScoredDoc) => buildHit(entry, terms);

  const groups = useMemo<ResultGroup[]>(() => {
    const map = new Map<string, ResultGroup>();
    for (const entry of results) {
      const resource = resourceFor(entry);
      const key = resource?.id ?? entry.doc.path;
      const group = map.get(key) ?? {
        key,
        resource,
        title: resource?.title ?? entry.doc.title,
        hits: [],
      };
      group.hits.push(entry);
      map.set(key, group);
    }
    return [...map.values()].sort((a, b) => b.hits.length - a.hits.length || a.title.localeCompare(b.title));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, byId, byPath]);

  useEffect(() => {
    useCanvas.getState().setCanvasSearchMatches(groups.map((group) => group.key).filter((key) => byId.has(key)));
  }, [groups, byId]);

  useEffect(() => {
    setExpanded(new Set());
  }, [settledQuery, workspaceId]);

  if (!open) return null;

  const indexingNow = indexing.total > 0 && indexing.done < indexing.total;
  const visit = (entry: ScoredDoc) => {
    const resource = resourceFor(entry);
    if (resource) useCanvas.getState().focusResource(resource.id);
    openSearchHit(buildHit(entry, terms));
  };

  return (
    <div className="canvas-search-bar" role="search" aria-label="Search this canvas">
      <Search size={14} className="canvas-search-icon" />
      <input
        className="canvas-filter-input"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search text in PDFs, books, notes, cards and annotations on this canvas…"
        aria-label="Search this canvas"
        dir="auto"
      />
      <span className="canvas-search-count" aria-live="polite">
        {indexingNow ? `Reading ${indexing.done}/${indexing.total} files…` : settledQuery.trim() ? `${results.length} matches` : ''}
      </span>
      <button type="button" className="icon-btn icon-btn-sm" onClick={() => {
        useCanvas.getState().setCanvasSearchOpen(false);
        useCanvas.getState().setCanvasSearchMatches([]);
      }} title="Close canvas search" aria-label="Close canvas search">
        <X size={13} />
      </button>
      {settledQuery.trim() && results.length > 0 && (
        <div className="canvas-search-results">
          {groups.map((group) => {
            const isOpen = expanded.has(group.key);
            return (
              <div key={group.key} className="canvas-search-group">
                <button
                  type="button"
                  className="canvas-search-group-head"
                  onClick={() => {
                    setExpanded((current) => {
                      const next = new Set(current);
                      if (next.has(group.key)) next.delete(group.key);
                      else next.add(group.key);
                      return next;
                    });
                    if (!isOpen && group.hits[0]) visit(group.hits[0]);
                  }}
                >
                  {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  <span className="canvas-search-group-title">{group.title}</span>
                  <span className="canvas-search-group-count">{group.hits.length}</span>
                </button>
                {isOpen && group.hits.slice(0, 20).map((entry, index) => {
                  const hit = displayedHit(entry);
                  return (
                    <button key={`${hit.path}-${index}`} type="button" className="canvas-search-hit" onClick={() => visit(entry)}>
                      <span className="canvas-search-snippet">{hit.snippet || hit.title}</span>
                      {hit.locator?.page ? <span className="canvas-search-loc">p. {hit.locator.page}</span>
                        : hit.locator?.cfi ? <span className="canvas-search-loc">chapter</span> : null}
                    </button>
                  );
                })}
                {isOpen && group.hits.length > 20 && <p className="canvas-search-more">+ {group.hits.length - 20} more matches</p>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
