'use client';

import { activeWorkspace, screenToWorld, useCanvas, type Resource } from '@/store/canvas';
import { useSettings } from '@/store/settings';
import { autoSides, childPosition, childrenOf, descendants, layoutRadial, layoutTree, parentOf, rootsOf, type MapBox, type MapDirection } from './mindmap';

const NODE_COLOR = '#3B82F6';

function nodes(): Resource[] {
  return activeWorkspace(useCanvas.getState()).resources.filter((r) => r.type === 'card' && r.mindmap);
}

function mapBoxes(): MapBox[] {
  return activeWorkspace(useCanvas.getState()).resources.map((r) => ({
    id: r.id, x: r.x, y: r.y, width: r.width, height: r.height,
  }));
}

function edges(): Extract<ReturnType<typeof activeWorkspace>['connectors'], Array<unknown>> {
  return activeWorkspace(useCanvas.getState()).connectors;
}

function focusNode(id: string) {
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`[data-window-id="${id}"] .mindmap-label`)?.focus();
  });
}

/** Start a new mind map with one root node at the centre of the viewport. */
export function createMindmap(): string | null {
  const state = useCanvas.getState();
  const workspace = activeWorkspace(state);
  const view = workspace.view;
  const { viewport } = state;
  let center = screenToWorld(view, { x: viewport.width / 2, y: viewport.height / 2 });
  // Place a new root beside existing roots instead of on top of them.
  const existing = nodes();
  const edges = workspace.connectors.map((connector) => ({
    from: connector.from, to: connector.to, fromSide: connector.fromSide, toSide: connector.toSide,
  }));
  const rootIds = rootsOf(edges, new Set(existing.map((node) => node.id)));
  const roots = rootIds.map((id) => existing.find((node) => node.id === id)).filter((node): node is Resource => !!node);
  let sideBySide: { x: number; y: number } | null = null;
  if (roots.length > 0) {
    const rightmost = roots.reduce((a, b) => (b.x + b.width > a.x + a.width ? b : a));
    const middleY = roots.reduce((sum, node) => sum + node.y + node.height / 2, 0) / roots.length;
    center = { x: rightmost.x + rightmost.width + 250, y: middleY };
    sideBySide = { x: Math.round(rightmost.x + rightmost.width + 90), y: Math.round(middleY - 100) };
  }
  const id = state.addCard({ title: 'Main idea', content: '', color: NODE_COLOR, center });
  state.updateResource(id, { mindmap: {}, title: 'Main idea' });
  if (sideBySide) {
    // The generic collision planner keeps new items on screen and stacks them;
    // roots should sit in a readable row instead.
    state.placeResources({ [id]: sideBySide }, { reconcile: false, record: false });
    state.fitToContent([...rootIds, id]);
  }
  state.select(id);
  focusNode(id);
  return id;
}

/** Convert an existing card into a mind-map node. */
export function convertToNode(id: string): void {
  useCanvas.getState().updateResource(id, { mindmap: {}, color: useCanvas.getState().workspaces.find((w) => w.id === useCanvas.getState().activeWorkspaceId)?.resources.find((r) => r.id === id)?.color ?? NODE_COLOR });
}

function addNodeNear(parentId: string): string | null {
  const state = useCanvas.getState();
  const parent = activeWorkspace(state).resources.find((r) => r.id === parentId);
  if (!parent || parent.type !== 'card') return null;
  const siblingCount = childrenOf(edges(), parentId).length;
  const desired = childPosition(parent, siblingCount);
  // One atomic store action: node + connector + position in a single undo step.
  const id = state.addMindmapNode(
    parentId,
    { x: desired.x + parent.width / 2, y: desired.y + parent.height / 2 },
    'New idea',
    parent.color ?? NODE_COLOR,
  );
  if (id) { focusNode(id); autoTidy(); }
  return id;
}

/** Tab: add a child to the selected node. */
export function addChild(id: string): string | null {
  return addNodeNear(id);
}

/** Enter: add a sibling, reusing the selected node's parent. */
export function addSibling(id: string): string | null {
  const parent = parentOf(edges(), id);
  return parent ? addNodeNear(parent) : null;
}

/** L: tidy the whole map into a tree. */
export function layoutMindmap(direction: MapDirection = 'right'): void {
  const boxes = mapBoxes();
  const nodeIds = new Set(nodes().map((node) => node.id));
  const mapEdges = edges().filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to));
  let positions;
  if (direction === 'radial') {
    const roots = rootsOf(mapEdges, nodeIds);
    positions = roots.length > 0
      ? layoutRadial(boxes.filter((box) => nodeIds.has(box.id)), mapEdges, roots[0])
      : [];
  } else {
    const roots = rootsOf(mapEdges, nodeIds);
    positions = layoutTree(boxes.filter((box) => nodeIds.has(box.id)), mapEdges, roots, direction);
  }
  if (positions.length === 0) return;
  useCanvas.getState().placeResources(Object.fromEntries(positions.map((p) => [p.id, { x: p.x, y: p.y }])), { reconcile: false });
}

function autoTidy(): void {
  if (!useSettings.getState().mindmapAutoLayout) return;
  layoutMindmap(useSettings.getState().mindmapDirection);
}

/** C: hide or show a branch without deleting anything. */
export function toggleBranch(id: string): void {
  const state = useCanvas.getState();
  const node = activeWorkspace(state).resources.find((r) => r.id === id);
  if (!node?.mindmap) return;
  // Hide state is derived from this flag in hiddenResourceIds(); stamping
  // descendants here made newly added children appear inside collapsed branches.
  state.updateResource(id, { mindmap: { collapsed: node.mindmap.collapsed !== true } }, true);
}

/** Find a mind-map node under a world-space point, ignoring a dragged node's branch. */
export function findMindmapDropTarget(point: { x: number; y: number }, excludeId: string): string | null {
  const state = useCanvas.getState();
  const workspace = activeWorkspace(state);
  const currentEdges = edges();
  const ignored = new Set([excludeId, ...descendants(currentEdges, excludeId)]);
  const candidates = workspace.resources.filter(
    (r) => r.mindmap && !ignored.has(r.id) && !r.hidden && !r.minimized
      && point.x >= r.x && point.x <= r.x + r.width
      && point.y >= r.y && point.y <= r.y + r.height,
  );
  return candidates[candidates.length - 1]?.id ?? null;
}

/** Reattach a node to a different parent. Returns false for invalid drops. */
export function reparentMindmap(id: string, targetId: string): boolean {
  const state = useCanvas.getState();
  const currentEdges = edges();
  const connector = currentEdges.find((edge) => edge.to === id);
  if (!connector || targetId === id || targetId === connector.from) return false;
  if (descendants(currentEdges, id).includes(targetId)) return false;
  const workspace = activeWorkspace(state);
  const parent = workspace.resources.find((r) => r.id === targetId && r.mindmap);
  const child = workspace.resources.find((r) => r.id === id);
  if (!parent || !child) return false;
  const { fromSide, toSide } = autoSides(parent, child);
  state.updateConnector(connector.id, { from: targetId, fromSide, toSide });
  autoTidy();
  return true;
}

/** Move focus through the map tree; returns true when navigation happened. */
export function navigateMindmap(id: string, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): boolean {
  const allEdges = edges();
  const parent = parentOf(allEdges, id);
  const siblings = parent ? childrenOf(allEdges, parent) : [];
  const children = childrenOf(allEdges, id);
  let target: string | null = null;
  if (key === 'ArrowLeft' && parent) target = parent;
  else if (key === 'ArrowRight' && children.length > 0) target = children[0];
  else if ((key === 'ArrowUp' || key === 'ArrowDown') && siblings.length > 1) {
    const index = siblings.indexOf(id);
    const next = key === 'ArrowUp' ? index - 1 : index + 1;
    target = siblings[Math.max(0, Math.min(siblings.length - 1, next))] ?? null;
    if (target === id) target = null;
  }
  if (!target) return false;
  useCanvas.getState().select(target);
  focusNode(target);
  return true;
}

/** Delete a node together with its whole branch. */
export function deleteBranch(id: string): void {
  const state = useCanvas.getState();
  const ids = new Set([id, ...descendants(edges(), id)]);
  for (const connector of edges().filter((edge) => ids.has(edge.from) || ids.has(edge.to))) {
    state.removeConnector(connector.id);
  }
  state.closeResources([...ids]);
  autoTidy();
}

/** Turn a node back into an ordinary note card. */
export function convertToCard(id: string): void {
  useCanvas.getState().updateResource(id, { mindmap: undefined, hidden: false }, true);
}

/** Colour each root branch distinctly, inherited by its descendants. */
export function colorizeBranches(): void {
  const state = useCanvas.getState();
  const workspace = activeWorkspace(state);
  const palette = ['#3B82F6', '#DB2777', '#16A34A', '#EA580C', '#7C3AED', '#0891B2', '#CA8A04', '#DC2626'];
  const currentEdges = edges();
  const ids = new Set(nodes().map((n) => n.id));
  const roots = rootsOf(currentEdges, ids);
  const colours = new Map<string, string>();
  roots.forEach((root, index) => {
    const colour = palette[index % palette.length];
    colours.set(root, colour);
    for (const child of descendants(currentEdges, root)) colours.set(child, colour);
  });
  for (const [id, color] of colours) state.updateResource(id, { color });
}

/** Delete a node and its connectors. Children become separate roots. */
export function deleteNode(id: string): void {
  const state = useCanvas.getState();
  for (const connector of edges().filter((edge) => edge.from === id || edge.to === id)) {
    state.removeConnector(connector.id);
  }
  state.closeResource(id);
  autoTidy();
}
