'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Focus, Search, ZoomIn, ZoomOut } from 'lucide-react';
import { buildBoardMap, type BoardMapNode } from '@/lib/board-map';
import { graphLayout, type Point } from '@/lib/link-graph';
import { capturePointer, cn } from '@/lib/utils';
import { useApp } from '@/store/app';
import { useCanvas } from '@/store/canvas';

interface ViewBox { x: number; y: number; width: number; height: number }
const INITIAL: ViewBox = { x: 0, y: 0, width: 1000, height: 700 };
const NODE_W = 170;
const NODE_H = 46;

/** Zoomable overview of every board and the links between them. */
export default function WorkspaceBoardMap() {
  const workspaces = useCanvas((state) => state.workspaces);
  const boards = useCanvas((state) => state.boards);
  const activeWorkspaceId = useCanvas((state) => state.activeWorkspaceId);
  const activeBoardId = useCanvas((state) => state.activeBoardId);
  const activeResources = useCanvas((state) => state.workspaces.find((w) => w.id === state.activeWorkspaceId)?.resources ?? []);
  const [view, setView] = useState<ViewBox>(INITIAL);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [rovingId, setRovingId] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const pan = useRef<{ x: number; y: number; view: ViewBox } | null>(null);

  const map = useMemo(
    () => buildBoardMap(workspaces, boards, { workspaceId: activeWorkspaceId, boardId: activeBoardId, resources: activeResources }),
    [workspaces, boards, activeWorkspaceId, activeBoardId, activeResources],
  );
  const positions = useMemo(() => graphLayout(
    map.nodes.map((node) => ({ id: node.id, weight: node.items })),
    map.edges,
    { width: INITIAL.width, height: INITIAL.height },
  ), [map]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (!pan.current) return;
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const factorX = pan.current.view.width / rect.width;
      const factorY = pan.current.view.height / rect.height;
      setView({
        ...pan.current.view,
        x: pan.current.view.x - (event.clientX - pan.current.x) * factorX,
        y: pan.current.view.y - (event.clientY - pan.current.y) * factorY,
      });
    };
    const onUp = () => { pan.current = null; };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  const zoom = (factor: number, clientX?: number, clientY?: number) => {
    const svg = svgRef.current;
    const rect = svg?.getBoundingClientRect();
    const px = clientX !== undefined && rect ? view.x + ((clientX - rect.left) / rect.width) * view.width : view.x + view.width / 2;
    const py = clientY !== undefined && rect ? view.y + ((clientY - rect.top) / rect.height) * view.height : view.y + view.height / 2;
    setView((current) => {
      const width = Math.min(4000, Math.max(300, current.width * factor));
      const height = width * (INITIAL.height / INITIAL.width);
      const ratio = width / current.width;
      return { x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio, width, height };
    });
  };

  const needle = query.trim().toLowerCase();
  const matches = (node: BoardMapNode) => !needle || `${node.name} ${node.workspaceName}`.toLowerCase().includes(needle);
  const selectedNode = map.nodes.find((node) => node.id === selected);
  const isActive = (node: BoardMapNode) => node.workspaceId === activeWorkspaceId && node.boardId === activeBoardId;
  const open = (node: BoardMapNode) => {
    useCanvas.getState().switchBoard(node.boardId, node.workspaceId);
    useApp.getState().setView('canvas');
  };
  const pointOf = (id: string): Point => positions.get(id) ?? { x: INITIAL.width / 2, y: INITIAL.height / 2 };
  // Roving tabindex: one tab stop for the whole map; arrows move between nodes.
  const tabbableId = (rovingId && map.nodes.some((n) => n.id === rovingId) ? rovingId : null)
    ?? (selected && map.nodes.some((n) => n.id === selected) ? selected : map.nodes[0]?.id ?? null);
  const focusNode = (id: string) => {
    setRovingId(id);
    setSelected(id);
    svgRef.current?.querySelector<SVGGElement>(`[data-board-node="${CSS.escape(id)}"]`)?.focus();
  };
  const onNodeKeyDown = (event: React.KeyboardEvent, node: BoardMapNode) => {
    const index = map.nodes.findIndex((n) => n.id === node.id);
    if (event.key === 'Enter') {
      event.preventDefault();
      open(node);
    } else if (event.key === ' ') {
      event.preventDefault();
      setSelected(selected === node.id ? null : node.id);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
      const next = map.nodes[index + delta];
      if (next) focusNode(next.id);
    }
  };

  return (
    <div className="board-map-view">
      <header className="board-map-head">
        <div>
          <h1>Board map</h1>
          <p className="board-map-sub">{map.nodes.length} board{map.nodes.length === 1 ? '' : 's'} · {map.edges.length} link{map.edges.length === 1 ? '' : 's'} · {map.isolated.length} unlinked</p>
        </div>
        <div className="board-map-search">
          <Search size={14} />
          <input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a board…" aria-label="Find a board" />
        </div>
      </header>
      <div className="board-map-stage">
        <svg
          ref={svgRef}
          className="board-map-svg"
          viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
          onWheel={(event) => {
            event.preventDefault();
            zoom(Math.exp(event.deltaY * 0.0012), event.clientX, event.clientY);
          }}
          onPointerDown={(event) => {
            if (event.button !== 0 || (event.target as Element).closest('.board-map-node')) return;
            capturePointer(event.currentTarget, event.pointerId);
            pan.current = { x: event.clientX, y: event.clientY, view };
            setSelected(null);
          }}
          aria-label="Workspace board map"
        >
          <defs>
            <marker id="board-map-arrow" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
              <path d="M0,0 L9,4.5 L0,9 Z" fill="var(--primary)" />
            </marker>
          </defs>
          {map.edges.map((edge) => {
            const a = pointOf(edge.from);
            const b = pointOf(edge.to);
            const fade = needle && (!matches(map.nodes.find((n) => n.id === edge.from)!) || !matches(map.nodes.find((n) => n.id === edge.to)!));
            const d = `M ${a.x + NODE_W / 2} ${a.y + NODE_H / 2} C ${(a.x + b.x) / 2} ${a.y + NODE_H / 2}, ${(a.x + b.x) / 2} ${b.y + NODE_H / 2}, ${b.x + NODE_W / 2} ${b.y + NODE_H / 2}`;
            return <path key={`${edge.from}-${edge.to}`} className={cn('board-map-edge', (selected === edge.from || selected === edge.to || hovered === edge.from || hovered === edge.to) && 'board-map-edge-active', fade && 'board-map-fade')} d={d} markerEnd="url(#board-map-arrow)" />;
          })}
          {map.nodes.map((node) => {
            const point = pointOf(node.id);
            const faded = !matches(node) || (hovered !== null && hovered !== node.id && selected !== node.id);
            return (
              <g
                key={node.id}
                data-board-node={node.id}
                tabIndex={node.id === tabbableId ? 0 : -1}
                role="button"
                aria-label={`Open ${node.name}`}
                onFocus={() => setRovingId(node.id)}
                onKeyDown={(event) => onNodeKeyDown(event, node)}
                className={cn('board-map-node', isActive(node) && 'board-map-node-active', selected === node.id && 'board-map-node-selected', faded && 'board-map-fade')}
                transform={`translate(${point.x}, ${point.y})`}
                onPointerEnter={() => setHovered(node.id)}
                onPointerLeave={() => setHovered(null)}
                onClick={(event) => {
                  event.stopPropagation();
                  setRovingId(node.id);
                  setSelected(selected === node.id ? null : node.id);
                }}
                onDoubleClick={() => open(node)}
              >
                <rect width={NODE_W} height={NODE_H} rx={9} />
                <text className="board-map-name" x={10} y={19}>{node.name}</text>
                <text className="board-map-meta" x={10} y={36}>{node.workspaceName} · {node.items} items</text>
                <ArrowUpRight className="board-map-open" x={NODE_W - 20} y={14} size={12} />
              </g>
            );
          })}
        </svg>
        <div className="board-map-controls">
          <button type="button" onClick={() => zoom(1 / 1.2)} title="Zoom out" aria-label="Zoom out"><ZoomOut size={14} /></button>
          <button type="button" onClick={() => zoom(1.2)} title="Zoom in" aria-label="Zoom in"><ZoomIn size={14} /></button>
          <button type="button" onClick={() => setView(INITIAL)} title="Fit map" aria-label="Fit map"><Focus size={14} /></button>
        </div>
        {selectedNode && (
          <aside className="board-map-info">
            <strong>{selectedNode.name}</strong>
            <span className="muted">{selectedNode.workspaceName} · {selectedNode.items} items</span>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => open(selectedNode)}>Open board</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelected(null)}>Close</button>
          </aside>
        )}
      </div>
    </div>
  );
}
