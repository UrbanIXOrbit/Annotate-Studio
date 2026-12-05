'use client';

import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronRight, Link2, Play, Star } from 'lucide-react';
import { activeWorkspace, useCanvas, type Resource } from '@/store/canvas';
import { getGraphModel, resourceNodeId, useGraph } from '@/store/graph';
import { CARD_COLORS } from '@/lib/cards';
import { openCardSource } from '@/lib/card-actions';
import { formatMediaTime, openMediaMoment } from '@/lib/media-capture';
import { toggleBranch } from '@/lib/mindmap-actions';
import { descendants } from '@/lib/mindmap';
import type { Connector } from '@/lib/connectors';
import { cn } from '@/lib/utils';
import CardImage from './CardImage';

/** Descendant sets are expensive; share one computation per connector array identity. */
let descendantCache: { edges: readonly Connector[]; byId: Map<string, string[]> } | null = null;
function descendantsFor(edges: readonly Connector[]): Map<string, string[]> {
  if (descendantCache?.edges === edges) return descendantCache.byId;
  const graph = edges.map((connector) => ({
    from: connector.from, to: connector.to,
    fromSide: connector.fromSide, toSide: connector.toSide,
  }));
  const byId = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const node of graph) {
    if (!seen.has(node.from)) {
      seen.add(node.from);
      byId.set(node.from, descendants(graph, node.from));
    }
    if (!seen.has(node.to)) {
      seen.add(node.to);
      byId.set(node.to, descendants(graph, node.to));
    }
  }
  descendantCache = { edges, byId };
  return byId;
}

function useConceptLinkCount(card: Resource | undefined): number {
  // Subscribe so the chip refreshes when concepts are re-indexed.
  const revision = useGraph((state) => state.revision);
  const workspaceId = useCanvas((state) => state.activeWorkspaceId);
  void revision;
  if (!card) return 0;
  const nodeId = resourceNodeId(workspaceId, card);
  return getGraphModel().backlinks.get(nodeId)?.length ?? 0;
}

function CardWindow({ id }: { id: string }) {
  const card = useCanvas((state) => activeWorkspace(state).resources.find((r) => r.id === id));
  const conceptLinkCount = useConceptLinkCount(card);
  // Return primitives: a new object here would invalidate the snapshot on
  // every render and React would loop trying to reconcile it.
  const childCount = useCanvas((state) => {
    const edges = activeWorkspace(state).connectors;
    return edges.reduce((count, connector) => count + (connector.from === id ? 1 : 0), 0);
  });
  const hiddenCount = useCanvas((state) => descendantsFor(activeWorkspace(state).connectors).get(id)?.length ?? 0);
  // Keep the draft local so each editing session becomes one undo step instead
  // of a patch per keystroke (which record=false would leave out of history).
  const [note, setNote] = useState(card?.note ?? '');
  const [label, setLabel] = useState(card?.title ?? '');
  const [showNote, setShowNote] = useState(false);
  const labelRef = useRef(label);
  const noteRef = useRef(note);
  const savedRef = useRef(card?.note ?? '');
  useEffect(() => {
    setNote(card?.note ?? '');
    savedRef.current = card?.note ?? '';
  }, [card?.note]);
  useEffect(() => {
    setLabel(card?.title ?? '');
    labelRef.current = card?.title ?? '';
  }, [card?.title]);
  const commitLabel = useCallback(() => {
    if (labelRef.current === card?.title || !labelRef.current.trim()) return;
    useCanvas.getState().updateResource(id, { title: labelRef.current.trim() }, true);
  }, [card?.title, id]);
  const changeLabel = (value: string) => {
    labelRef.current = value;
    setLabel(value);
  };
  const commitNote = useCallback(() => {
    if (noteRef.current === savedRef.current) return;
    savedRef.current = noteRef.current;
    useCanvas.getState().updateResource(id, { note: noteRef.current }, true);
    useCanvas.getState().recordActivity('Edited a card note', [id]);
  }, [id]);
  const commitRef = useRef(commitNote);
  commitRef.current = commitNote;
  useEffect(() => () => commitRef.current(), []);
  const changeNote = (value: string) => {
    noteRef.current = value;
    setNote(value);
  };
  if (!card) return null;
  const color = card.color ?? CARD_COLORS[0];
  const quote = card.content?.trim() ?? '';
  const source = card.source;

  if (card.mindmap) {
    return (
      <div className="card-body mindmap-node" style={{ '--card-accent': color } as React.CSSProperties}>
        <input
          className="mindmap-label"
          value={label}
          maxLength={120}
          dir="auto"
          placeholder="Idea"
          onChange={(event) => changeLabel(event.target.value)}
          onBlur={commitLabel}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              changeLabel(card.title);
              (event.target as HTMLInputElement).blur();
            }
            // Tab and Enter bubble to the window handler for mind-map actions.
          }}
        />
        {(card.tags ?? []).length > 0 && (
          <div className="card-tags">
            {(card.tags ?? []).map((tag) => <span key={tag} className="card-tag">{tag}</span>)}
          </div>
        )}
        {card.content?.trim() && <div className="mindmap-detail">{card.content}</div>}
        {showNote || note.trim() ? (
          <div className="card-section card-note-section">
            <span className="card-section-label">Note</span>
            <textarea
              className="card-note mindmap-note"
              dir="auto"
              placeholder="Add a thought…"
              value={note}
              onChange={(event) => changeNote(event.target.value)}
              onBlur={commitNote}
            />
          </div>
        ) : (
          <button type="button" className="mindmap-add-note" onClick={() => setShowNote(true)}>Add a thought…</button>
        )}
        <div className="mindmap-foot">
          {childCount > 0 && (
            <button
              type="button"
              className={cn('mindmap-collapse', card.mindmap.collapsed && 'collapsed')}
              onClick={() => toggleBranch(id)}
              title={card.mindmap.collapsed
                ? `Expand branch — ${hiddenCount} hidden (C)`
                : `Collapse branch — ${hiddenCount} child${hiddenCount === 1 ? '' : 'ren'} (C)`}
              aria-label={card.mindmap.collapsed ? `Expand branch, ${hiddenCount} hidden` : `Collapse branch, ${hiddenCount} children`}
            >
              {card.mindmap.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              {card.mindmap.collapsed && <span className="mindmap-hidden-count">{hiddenCount}</span>}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="card-body" style={{ '--card-accent': color } as React.CSSProperties}>
      {(card.tags ?? []).length > 0 && (
        <div className="card-tags">
          {(card.tags ?? []).map((tag) => <span key={tag} className="card-tag">{tag}</span>)}
        </div>
      )}

      {quote && (
        <blockquote className="card-quote" dir="auto">
          {quote}
        </blockquote>
      )}
      {card.imagePath && (
        <CardImage
          path={card.imagePath}
          alt={`Capture from ${source?.title ?? 'PDF'}`}
          caption={source ? `Page ${source.page}` : undefined}
          onOpen={source ? () => openCardSource(source) : undefined}
        />
      )}
      <div className="card-section card-note-section">
        <span className="card-section-label">Note</span>
        <textarea
          className="card-note"
          dir="auto"
          placeholder={quote ? 'What does this mean to you?' : 'Write a thought…'}
          value={note}
          onChange={(event) => changeNote(event.target.value)}
          onBlur={commitNote}
        />
      </div>
      <div className="card-footer" data-no-drag>
        <div className="card-colors">
          {CARD_COLORS.map((swatch) => (
            <button
              key={swatch}
              type="button"
              className={cn('card-swatch', swatch === color && 'card-swatch-active')}
              style={{ background: swatch }}
              onClick={() => useCanvas.getState().updateResource(id, { color: swatch }, true)}
              title="Card colour"
              aria-label={`Colour ${swatch}`}
            />
          ))}
        </div>
        <div className="card-footer-right">
          <button
            type="button"
            className={cn('card-star', card.starred && 'active')}
            onClick={() => useCanvas.getState().toggleCardStar(id)}
            title={card.starred ? 'Remove star' : 'Star this card'}
            aria-label={card.starred ? 'Remove star' : 'Star this card'}
          >
            <Star size={15} fill={card.starred ? 'currentColor' : 'none'} />
          </button>
          {conceptLinkCount > 0 && (
            <button
              type="button"
              className="card-links-chip"
              onClick={() => useGraph.getState().show(resourceNodeId(useCanvas.getState().activeWorkspaceId, card))}
              title="Show concept links in the graph"
              aria-label="Show concept links"
            >
              <Link2 size={12} /> {conceptLinkCount}
            </button>
          )}
          {card.mediaRef && (
            <button
              type="button"
              className="card-source"
              onClick={() => openMediaMoment(id, card.mediaRef!)}
              title="Open the media at this moment"
              aria-label={`Open media at ${formatMediaTime(card.mediaRef.seconds)}`}
            >
              <Play size={12} /> {formatMediaTime(card.mediaRef.seconds)}
            </button>
          )}
          {source && (
            <button type="button" className="card-source" onClick={() => openCardSource(source)} title={`Open ${source.title} at page ${source.page}`}>
              <ArrowUpRight size={12} /> Page {source.page}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default memo(CardWindow);
