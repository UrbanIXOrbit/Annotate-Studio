import { create } from 'zustand';
import { loadCanvasState, saveCanvasState } from '@/lib/tauri-commands';
import { createSaver } from '@/lib/persist';
import { addMembers, bucketByColor, bucketBySource, colorName, defaultGroupColor, defaultGroupTitle, hiddenIds, migrateGroups, nextGroupColor, reconcileMembership, removeMembers, type Group } from '@/lib/groups';
import { autoSides, chainPairs, type Placement } from '@/lib/arrange';
import { findFreeSpot, placeBeside, revealRect } from '@/lib/placement';
import { bookLabel } from '@/lib/note-clip';
import { isDefaultView, mergePdfView, migratePdfViews, pruneViews, removePdfView, renamePdfView, type PdfViewState } from '@/lib/pdf-view';
import { mergeBookView, migrateBookViews, pruneBookViews, removeBookView, renameBookView, type BookViewState } from '@/lib/book-view';
import { clamp, isExternalPath, uid } from '@/lib/utils';
import { estimateCardSize, planCardPosition } from '@/lib/cards';
import { canvasPointer, pointerOverCanvas } from '@/lib/canvas-pointer';
import { useLibrary } from '@/store/library';
import { useSettings } from '@/store/settings';
import { useApp } from '@/store/app';
import { toast } from '@/store/toast';
import { normalizeWorkspaceColor, normalizeWorkspaceDescription, normalizeWorkspaceIcon } from '@/lib/workspace-meta';
import { setCurrentWorkspace } from './workspace-context';
import { migrateConnectors, sameConnection, type Connector, type Point, type Side } from '@/lib/connectors';

export type ResourceType = 'pdf' | 'note' | 'image' | 'card' | 'book' | 'audiobook' | 'video' | 'article' | 'recorder';

export interface ArticleHighlight {
  id: string;
  text: string;
  prefix: string;
  suffix: string;
  color: string;
  createdAt: string;
}

export interface AudioTrack {
  path: string;
  title: string;
  mediaType: string;
}

export interface CardSource {
  filePath: string;
  title: string;
  /** 1-based page the quote was taken from. */
  page: number;
  /** Books only: CFI anchor of the quote, so "go to source" lands on the exact paragraph. */
  cfi?: string;
  /** True when the source is opened directly from outside the workspace. */
  isExternal?: boolean;
}

export interface CanvasView {
  x: number;
  y: number;
  zoom: number;
}

export interface Resource {
  id: string;
  type: ResourceType;
  title: string;
  filePath?: string;
  content?: string;
  articleUrl?: string;
  articleHighlights?: ArticleHighlight[];
  tracks?: AudioTrack[];
  /** Cards only: where the quote came from, accent colour, and the reader's own comment. */
  source?: CardSource;
  color?: string;
  note?: string;
  /** Cards only: captured image stored in app-owned files, shown inline. */
  imagePath?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
  minimized: boolean;
  maximized: boolean;
  /** For Books Manager: indicates file is external to workspace */
  isExternal?: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  resources: Resource[];
  connectors: Connector[];
  /** Named frames around related cards. */
  groups: Group[];
  view: CanvasView;
  /** Optional emoji marker shown in the workspace switcher. */
  icon?: string;
  /** Optional colour marker shown in the workspace switcher. */
  color?: string;
  /** Short user-written note about this project. */
  description?: string;
  /** Archived workspaces are hidden from normal use but kept intact. */
  archived?: boolean;
  archivedAt?: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ArrangeLayout = 'columns' | 'rows' | 'grid';

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 3;
export const MIN_WINDOW_WIDTH = 280;
export const MIN_WINDOW_HEIGHT = 180;
const HISTORY_LIMIT = 100;
const DEFAULT_VIEW: CanvasView = { x: 0, y: 0, zoom: 1 };

/** Bump whenever the persisted shape changes; `migrateCanvasState` reads it off the saved file. */
export const CANVAS_STATE_VERSION = 3;

type CanvasPayload = Record<string, unknown>;
type CanvasMigration = (state: CanvasPayload) => CanvasPayload;

/**
 * Migrations operate on untrusted persisted JSON before the normal validators
 * below turn it into typed workspace data. Keep each entry small and additive.
 */
const canvasMigrations: Record<number, CanvasMigration> = {
  2: (state) => ({ ...state, version: 3, activity: [] }),
  // Version 1 had no explicit version marker. Its shape is already understood
  // by the normalizers, so this migration only records the schema boundary.
  1: (state) => ({ ...state, version: 2 }),
};

export const DEFAULT_SIZES: Record<ResourceType, { width: number; height: number }> = {
  pdf: { width: 760, height: 880 },
  note: { width: 680, height: 560 },
  image: { width: 560, height: 440 },
  card: { width: 320, height: 200 },
  book: { width: 660, height: 840 },
  audiobook: { width: 560, height: 360 },
  video: { width: 720, height: 480 },
  article: { width: 760, height: 880 },
  recorder: { width: 560, height: 360 },
};

const MIN_CARD_WIDTH = 240;
const MIN_CARD_HEIGHT = 120;

export function minSizeFor(type: ResourceType): { width: number; height: number } {
  return type === 'card'
    ? { width: MIN_CARD_WIDTH, height: MIN_CARD_HEIGHT }
    : { width: MIN_WINDOW_WIDTH, height: MIN_WINDOW_HEIGHT };
}

export interface OpenResourceInput {
  type: ResourceType;
  title: string;
  filePath?: string;
  content?: string;
  articleUrl?: string;
  articleHighlights?: ArticleHighlight[];
  tracks?: AudioTrack[];
  width?: number;
  height?: number;
}

export interface OpenOptions {
  at?: { x: number; y: number };
  center?: { x: number; y: number };
  focusExisting?: boolean;
  near?: string;
  isExternal?: boolean;
}

export interface CardInput {
  title: string;
  content: string;
  note?: string;
  color?: string;
  source?: CardSource;
  imagePath?: string;
  /** Resource id to place the card next to (stacks beside its source PDF). */
  near?: string;
  /** World point to centre the card on. Takes precedence over `near`. */
  center?: Point;
}

export interface ConnectorInput {
  from: string;
  to: string;
  fromSide: Side;
  toSide: Side;
}

// ───────── Store slices ─────────
// The state shape stays flat (so every selector like `s.selectedIds` keeps working),
// but the store is authored as independent slices: each slice owns its state and its
// actions, and they are merged into one store below.

/** Transient canvas chrome: lock, minimap and viewport size. */
export interface UiSlice {
  locked: boolean;
  /** Minimap hidden by the user (toggle button or M). Transient, like `locked`. */
  minimapCollapsed: boolean;
  viewport: { width: number; height: number };
  setLocked: (locked: boolean) => void;
  setMinimapCollapsed: (collapsed: boolean) => void;
  setViewport: (size: { width: number; height: number }) => void;
}

/** What the user has chosen: the last-touched window and the whole multi-selection. */
export interface SelectionSlice {
  selectedId: string | null;
  /** Every selected window; `selectedId` is the one you touched last. */
  selectedIds: string[];
  selectedConnectorId: string | null;
  selectConnector: (id: string | null) => void;
  select: (id: string | null) => void;
  toggleSelect: (id: string) => void;
  selectMany: (ids: string[], additive?: boolean) => void;
  selectAllCards: () => void;
}

/** One changed resource, rather than a copy of the entire canvas. */
export interface ResourcePatch {
  id: string;
  before: Resource | null;
  after: Resource | null;
  beforeIndex: number;
  afterIndex: number;
}

/** A visible, persisted record of something added to the canvas. */
export interface ActivityEntry {
  id: string;
  at: number;
  label: string;
  resourceIds: string[];
  workspaceId: string;
}

/** Undo/redo changes for the active workspace. */
export interface HistorySlice {
  past: ResourcePatch[][];
  future: ResourcePatch[][];
  activity: ActivityEntry[];
  recordActivity: (label: string, resourceIds: string[]) => void;
  clearActivity: () => void;
  revealActivity: (entry: ActivityEntry) => void;
  undo: () => void;
  redo: () => void;
}

/** Where you were in each document, keyed by file path. */
export interface ViewsSlice {
  /** Where you were in each PDF (page, scroll position, zoom, pen settings), keyed by file path. */
  pdfViews: Record<string, PdfViewState>;
  /** Where you were in each e-book (CFI anchor), keyed by file path. */
  bookViews: Record<string, BookViewState>;
  setPdfView: (path: string, patch: Partial<Omit<PdfViewState, 'updatedAt'>>) => void;
  setBookView: (path: string, patch: Partial<Omit<BookViewState, 'updatedAt'>>) => void;
}

/** Workspaces and everything inside them: windows, cards, connectors, groups, view. */
export interface WorkspacesSlice {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  hydrate: () => Promise<void>;
  switchWorkspace: (id: string) => void;
  createWorkspace: (name: string) => void;
  renameWorkspace: (id: string, name: string) => void;
  updateWorkspace: (id: string, patch: Partial<Pick<Workspace, 'name' | 'icon' | 'color' | 'description'>>) => void;
  archiveWorkspace: (id: string) => void;
  unarchiveWorkspace: (id: string) => void;
  deleteWorkspace: (id: string) => void;
  setView: (view: CanvasView) => void;
  panBy: (dx: number, dy: number) => void;
  zoomAt: (zoom: number, anchor?: { x: number; y: number }) => void;
  resetZoom: () => void;
  fitToContent: (ids?: string[]) => void;
  focusResource: (id: string) => void;
  openResource: (input: OpenResourceInput, options?: OpenOptions) => string;
  addCard: (input: CardInput) => string;
  addConnector: (input: ConnectorInput) => string | null;
  updateConnector: (id: string, patch: Partial<Omit<Connector, 'id'>>) => void;
  removeConnector: (id: string) => void;
  /** Move several windows at once (one undo step). `reconcile` lets dropped cards join or leave groups. */
  placeResources: (positions: Placement, options?: { reconcile?: boolean }) => void;
  closeResources: (ids: string[]) => void;
  setCardsColor: (ids: string[], color: string) => void;
  createGroup: (ids: string[], title?: string) => string | null;
  ungroup: (groupId: string) => void;
  renameGroup: (groupId: string, title: string) => void;
  setGroupColor: (groupId: string, color: string) => void;
  toggleGroupCollapsed: (groupId: string) => void;
  addToGroup: (groupId: string, ids: string[]) => void;
  removeFromGroups: (ids: string[]) => void;
  /** Make one group per book (or per colour) from `ids`, or from every card. Returns how many were made. */
  groupBy: (by: 'book' | 'colour', ids?: string[]) => number;
  /** Link the cards in the given order with connectors. Returns how many were added. */
  chainResources: (orderedIds: string[], loop?: boolean) => number;
  unchainResources: (ids: string[]) => number;
  updateResource: (id: string, patch: Partial<Resource>, record?: boolean) => void;
  patchResourceIn: (workspaceId: string, id: string, patch: Partial<Resource>) => void;
  setResourceRect: (id: string, rect: Partial<Rect>) => void;
  bringToFront: (id: string) => void;
  closeResource: (id: string) => void;
  toggleMinimize: (id: string) => void;
  toggleMaximize: (id: string) => void;
  exitMaximize: () => void;
  minimizeAll: () => void;
  arrange: (layout: ArrangeLayout) => void;
  replaceFilePath: (oldPath: string, newPath: string, title?: string) => void;
  closeByFilePath: (path: string) => void;
  /** Close file windows in one workspace only; used when removing a reference. */
  closeByFilePathInWorkspace: (workspaceId: string, path: string) => void;
}

/** The whole canvas store: slices merged, plus the hydration flag. */
export interface CanvasStore extends WorkspacesSlice, ViewsSlice, SelectionSlice, UiSlice, HistorySlice {
  hydrated: boolean;
}

export function activeWorkspace(state: Pick<CanvasStore, 'workspaces' | 'activeWorkspaceId'>): Workspace {
  return state.workspaces.find((w) => w.id === state.activeWorkspaceId) ?? state.workspaces[0];
}

/** Everything a slice creator needs to read and write the shared store. */
interface SliceContext {
  set: (partial: Partial<CanvasStore> | ((state: CanvasStore) => Partial<CanvasStore>)) => void;
  get: () => CanvasStore;
  active: () => Workspace;
  updateActive: (updater: (workspace: Workspace) => Workspace) => void;
  commitResources: (next: Resource[], record?: boolean) => void;
  setViewInternal: (view: CanvasView) => void;
}

function newWorkspace(name: string, id: string = uid()): Workspace {
  return { id, name, resources: [], connectors: [], groups: [], view: { ...DEFAULT_VIEW } };
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function toWorkspaceRelative(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const marker = '/annotate-studio/';
  const index = normalized.lastIndexOf(marker);
  if (index >= 0 && (normalized.startsWith('/') || /^[a-zA-Z]:\//.test(normalized))) {
    return normalized.slice(index + marker.length);
  }
  return normalized.replace(/^\.\//, '');
}

/**
 * External files keep the absolute path the user chose. Only workspace paths
 * are made relative; applying the normalizer to an external path can corrupt
 * it when the user's own folders happen to contain an `annotate-studio` part.
 */
function normalizePath(raw: string, external = false): string {
  return external ? raw : toWorkspaceRelative(raw);
}

/** View maps are keyed by absolute path for external files, relative for workspace files. */
function normalizeViewPath(raw: string): string {
  return isExternalPath(raw) ? raw : toWorkspaceRelative(raw);
}

function isResourceType(value: unknown): value is ResourceType {
  return value === 'pdf' || value === 'note' || value === 'image' || value === 'card' || value === 'book' || value === 'audiobook' || value === 'video' || value === 'article' || value === 'recorder';
}

function migrateResource(raw: unknown, index: number): Resource | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const type = data.type === 'sticky' ? 'note' : data.type;
  if (!isResourceType(type)) return null;
  const position = (data.position ?? {}) as Record<string, unknown>;
  const size = (data.size ?? {}) as Record<string, unknown>;
  const previous = (data.previousBounds ?? null) as Record<string, unknown> | null;
  const defaults = DEFAULT_SIZES[type];
  const min = minSizeFor(type);
  const wasFullscreen = data.isFullscreen === true;
  const baseX = wasFullscreen && previous ? previous.x : data.x ?? position.x;
  const baseY = wasFullscreen && previous ? previous.y : data.y ?? position.y;
  const baseW = wasFullscreen && previous ? previous.width : data.width ?? size.width;
  const baseH = wasFullscreen && previous ? previous.height : data.height ?? size.height;
  const external = data.isExternal === true;
  const filePath = typeof data.filePath === 'string' && data.filePath.trim() ? normalizePath(data.filePath.trim(), external) : undefined;
  const rawArticle = data.article && typeof data.article === 'object' ? data.article as Record<string, unknown> : null;
  const content = typeof data.content === 'string'
    ? data.content
    : typeof rawArticle?.content === 'string'
      ? rawArticle.content
      : typeof rawArticle?.html === 'string'
        ? rawArticle.html
        : undefined;
  const savedArticleUrl = data.articleUrl ?? rawArticle?.url;
  const articleUrl = typeof savedArticleUrl === 'string' && /^https?:\/\//i.test(savedArticleUrl) ? savedArticleUrl : undefined;
  const rawHighlights = data.articleHighlights ?? rawArticle?.highlights;
  const articleHighlights = Array.isArray(rawHighlights)
    ? rawHighlights.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
        .filter((item) => typeof item.id === 'string' && typeof item.text === 'string')
        .map((item) => ({
          id: item.id as string,
          text: item.text as string,
          prefix: typeof item.prefix === 'string' ? item.prefix : '',
          suffix: typeof item.suffix === 'string' ? item.suffix : '',
          color: typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color) ? item.color : '#ffe066',
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date(0).toISOString(),
        }))
    : undefined;
  const tracks = type === 'audiobook' && Array.isArray(data.tracks)
    ? data.tracks.filter((track): track is Record<string, unknown> => !!track && typeof track === 'object')
        .filter((track) => typeof track.path === 'string' && typeof track.title === 'string' && typeof track.mediaType === 'string')
        .map((track) => ({ path: normalizePath(track.path as string, external), title: track.title as string, mediaType: track.mediaType as string }))
    : undefined;
  const rawSource = data.source && typeof data.source === 'object' ? (data.source as Record<string, unknown>) : null;
  const source: CardSource | undefined =
    type === 'card' && rawSource && typeof rawSource.filePath === 'string' && rawSource.filePath.trim()
      ? {
          filePath: normalizePath(rawSource.filePath.trim(), rawSource.isExternal === true || external),
          title: typeof rawSource.title === 'string' && rawSource.title.trim() ? rawSource.title : 'PDF',
          page: Math.max(1, Math.round(finiteOr(rawSource.page, 1))),
          cfi: typeof rawSource.cfi === 'string' ? rawSource.cfi : undefined,
          isExternal: rawSource.isExternal === true,
        }
      : undefined;
  const color = type === 'card' && typeof data.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(data.color) ? data.color : undefined;
  const note = type === 'card' && typeof data.note === 'string' ? data.note : undefined;
  const imagePath = type === 'card' && typeof data.imagePath === 'string' ? data.imagePath : undefined;
  return {
    id: typeof data.id === 'string' && data.id ? data.id : uid(),
    type,
    title: typeof data.title === 'string' && data.title.trim() ? data.title : (typeof rawArticle?.title === 'string' && rawArticle.title.trim() ? rawArticle.title : 'Untitled'),
    filePath,
    content: type === 'note' || type === 'card' || type === 'article' ? content : undefined,
    articleUrl,
    articleHighlights: type === 'article' ? articleHighlights : undefined,
    tracks,
    source,
    color,
    note,
    imagePath,
    x: finiteOr(baseX, 80 + index * 32),
    y: finiteOr(baseY, 80 + index * 32),
    width: Math.max(min.width, finiteOr(baseW, defaults.width)),
    height: Math.max(min.height, finiteOr(baseH, defaults.height)),
    z: index + 1,
    minimized: data.minimized === true || data.state === 'minimized',
    maximized: data.maximized === true || wasFullscreen,
    isExternal: data.isExternal === true,
  };
}

function normalizeZ(resources: Resource[], rawOrder: unknown[]): Resource[] {
  const order = rawOrder.map((raw, index) => {
    const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return finiteOr(data.z ?? data.zIndex, index);
  });
  const ranked = resources
    .map((resource, index) => ({ resource, rank: order[index] ?? index, index }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index);
  const zById = new Map(ranked.map((entry, position) => [entry.resource.id, position + 1]));
  return resources.map((resource) => ({ ...resource, z: zById.get(resource.id) ?? resource.z }));
}

function migrateView(raw: unknown): CanvasView {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    x: finiteOr(data.x, 0),
    y: finiteOr(data.y, 0),
    zoom: clamp(finiteOr(data.zoom, 1), ZOOM_MIN, ZOOM_MAX),
  };
}

function migrateResources(rawList: unknown): Resource[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const kept: Resource[] = [];
  const keptRaw: unknown[] = [];
  rawList.forEach((raw, index) => {
    const resource = migrateResource(raw, index);
    if (!resource || seen.has(resource.id)) return;
    seen.add(resource.id);
    kept.push(resource);
    keptRaw.push(raw);
  });
  const normalized = normalizeZ(kept, keptRaw);
  const topMaximized = normalized.filter((r) => r.maximized).sort((a, b) => b.z - a.z)[0]?.id;
  return normalized.map((r) => (r.maximized && r.id !== topMaximized ? { ...r, maximized: false } : r));
}

export function migrateCanvasState(raw: unknown): {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  pdfViews: Record<string, PdfViewState>;
  bookViews: Record<string, BookViewState>;
  activity: ActivityEntry[];
} {
  let data = (raw && typeof raw === 'object' ? raw : {}) as CanvasPayload;
  let version = typeof data.version === 'number' ? data.version : 1;
  while (version < CANVAS_STATE_VERSION) {
    const migrate = canvasMigrations[version];
    if (!migrate) break;
    data = migrate(data);
    version += 1;
  }
  if (version > CANVAS_STATE_VERSION) {
    // Saved by a newer build: still load best-effort so the user's work is never lost.
    console.warn(`Canvas state is from a newer app version (v${version}); loading best-effort as v${CANVAS_STATE_VERSION}.`);
  }
  let workspaces: Workspace[] = [];
  if (Array.isArray(data.workspaces)) {
    workspaces = data.workspaces
      .filter((w): w is Record<string, unknown> => !!w && typeof w === 'object')
      .map((w, index) => {
        const resources = migrateResources(w.resources);
        return {
          id: typeof w.id === 'string' && w.id ? w.id : uid(),
          name: typeof w.name === 'string' && w.name.trim() ? w.name : `Workspace ${index + 1}`,
          resources,
          connectors: migrateConnectors(w.connectors, new Set(resources.map((r) => r.id)), uid),
          groups: migrateGroups(w.groups, new Set(resources.map((r) => r.id)), uid),
          view: migrateView(w.view ?? w.canvasView),
          icon: normalizeWorkspaceIcon(w.icon),
          color: normalizeWorkspaceColor(w.color),
          description: normalizeWorkspaceDescription(w.description),
          archived: w.archived === true,
          archivedAt: typeof w.archivedAt === 'number' && Number.isFinite(w.archivedAt) ? w.archivedAt : undefined,
        };
      });
  } else if (Array.isArray(data.resources)) {
    workspaces = [{ id: 'default', name: 'Default Workspace', resources: migrateResources(data.resources), connectors: [], groups: [], view: migrateView(data.view) }];
  }
  const unique = new Map<string, Workspace>();
  for (const workspace of workspaces) if (!unique.has(workspace.id)) unique.set(workspace.id, workspace);
  workspaces = Array.from(unique.values());
  if (workspaces.length === 0) workspaces = [newWorkspace('Default Workspace', 'default')];
  const requested = typeof data.activeWorkspaceId === 'string' ? data.activeWorkspaceId : '';
  const activeWorkspaceId = workspaces.some((w) => w.id === requested && !w.archived)
    ? requested
    : (workspaces.find((w) => !w.archived) ?? workspaces[0]).id;
  const activity: ActivityEntry[] = Array.isArray(data.activity)
    ? data.activity
        .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
        .filter((entry) => typeof entry.label === 'string' && Array.isArray(entry.resourceIds))
        .slice(-200)
        .map((entry) => ({
          id: typeof entry.id === 'string' && entry.id ? entry.id : uid(),
          at: typeof entry.at === 'number' && Number.isFinite(entry.at) ? entry.at : Date.now(),
          label: String(entry.label).slice(0, 120),
          resourceIds: (entry.resourceIds as unknown[]).filter((id): id is string => typeof id === 'string').slice(0, 50),
          workspaceId: typeof entry.workspaceId === 'string' ? entry.workspaceId : '',
        }))
    : [];
  return { workspaces, activeWorkspaceId, pdfViews: migratePdfViews(data.pdfViews, normalizeViewPath), bookViews: migrateBookViews(data.bookViews, normalizeViewPath), activity };
}

function topZ(resources: Resource[]): number {
  return resources.reduce((max, r) => Math.max(max, r.z), 0);
}

function withFrontZ(resources: Resource[], id: string): Resource[] {
  const target = resources.find((r) => r.id === id);
  if (!target) return resources;
  const max = topZ(resources);
  if (target.z === max && resources.filter((r) => r.z === max).length === 1) return resources;
  if (max + 1 > 1_000_000) {
    const ordered = [...resources].sort((a, b) => a.z - b.z).filter((r) => r.id !== id);
    const zById = new Map(ordered.map((r, index) => [r.id, index + 1]));
    zById.set(id, ordered.length + 1);
    return resources.map((r) => ({ ...r, z: zById.get(r.id) ?? r.z }));
  }
  return resources.map((r) => (r.id === id ? { ...r, z: max + 1 } : r));
}

function sameResource(left: Resource, right: Resource): boolean {
  // Resources are plain persisted data. This catches nested annotation/source
  // changes too, without retaining a full canvas snapshot for each action.
  return JSON.stringify(left) === JSON.stringify(right);
}

function resourcePatches(before: Resource[], after: Resource[]): ResourcePatch[] {
  const beforeById = new Map(before.map((resource, index) => [resource.id, { resource, index }]));
  const afterById = new Map(after.map((resource, index) => [resource.id, { resource, index }]));
  const ids = new Set([...beforeById.keys(), ...afterById.keys()]);
  const patches: ResourcePatch[] = [];
  for (const id of ids) {
    const previous = beforeById.get(id);
    const next = afterById.get(id);
    if (previous?.resource && next?.resource && sameResource(previous.resource, next.resource)) continue;
    patches.push({
      id,
      before: previous?.resource ?? null,
      after: next?.resource ?? null,
      beforeIndex: previous?.index ?? -1,
      afterIndex: next?.index ?? -1,
    });
  }
  return patches;
}

function applyResourcePatches(resources: Resource[], patches: ResourcePatch[], direction: 'undo' | 'redo'): Resource[] {
  const next = resources.filter((resource) => !patches.some((patch) => patch.id === resource.id));
  const additions = patches
    .map((patch) => ({ resource: direction === 'undo' ? patch.before : patch.after, index: direction === 'undo' ? patch.beforeIndex : patch.afterIndex }))
    .filter((entry): entry is { resource: Resource; index: number } => entry.resource !== null)
    .sort((left, right) => left.index - right.index);
  for (const { resource, index } of additions) next.splice(Math.max(0, Math.min(index, next.length)), 0, resource);
  return next;
}

function mapHistoryPatches(patches: ResourcePatch[][], map: (resource: Resource) => Resource): ResourcePatch[][] {
  return patches.map((change) => change.map((patch) => ({
    ...patch,
    before: patch.before ? map(patch.before) : null,
    after: patch.after ? map(patch.after) : null,
  })));
}

export function screenToWorld(view: CanvasView, point: { x: number; y: number }) {
  return { x: (point.x - view.x) / view.zoom, y: (point.y - view.y) / view.zoom };
}

export function visibleWorldRect(view: CanvasView, viewport: { width: number; height: number }): Rect {
  return {
    x: -view.x / view.zoom,
    y: -view.y / view.zoom,
    width: viewport.width / view.zoom,
    height: viewport.height / view.zoom,
  };
}

/**
 * The canvas surface needs IDs, not the full resource objects. Keeping this
 * selector here gives the renderer one consistent definition of its viewport
 * buffer while letting individual windows subscribe to their own resource.
 *
 * It intentionally returns primitives only. Combined with `useShallow`, a
 * drag that does not move a window into or out of the buffer keeps the same
 * ID list and does not make CanvasViewport reconcile every window.
 */
export function renderableResourceIds(
  state: Pick<CanvasStore, 'workspaces' | 'activeWorkspaceId'>,
  view: CanvasView,
  viewport: { width: number; height: number },
): string[] {
  const workspace = activeWorkspace(state);
  const hidden = hiddenResourceIds(workspace);
  const active = workspace.resources.filter((resource) => !resource.minimized && !hidden.has(resource.id));
  const maximized = active.find((resource) => resource.maximized);
  if (maximized) return [maximized.id];

  const visible = visibleWorldRect(view, viewport);
  const buffered = {
    x: visible.x - visible.width,
    y: visible.y - visible.height,
    width: visible.width * 3,
    height: visible.height * 3,
  };
  return active
    .filter(
      (resource) =>
        resource.x + resource.width >= buffered.x &&
        resource.x <= buffered.x + buffered.width &&
        resource.y + resource.height >= buffered.y &&
        resource.y <= buffered.y + buffered.height,
    )
    .map((resource) => resource.id);
}

const saver = createSaver<{
  workspaces: Workspace[];
  activeWorkspaceId: string;
  pdfViews: Record<string, PdfViewState>;
  bookViews: Record<string, BookViewState>;
  activity: ActivityEntry[];
}>(
  (value) => saveCanvasState({ version: CANVAS_STATE_VERSION, ...value }),
  500,
);

// ───────── Slice creators ─────────

function createUiSlice({ set }: SliceContext): UiSlice {
  return {
    locked: false,
    minimapCollapsed: false,
    viewport: { width: 1200, height: 800 },
    setLocked: (locked) => set({ locked }),
    setMinimapCollapsed: (minimapCollapsed) => set({ minimapCollapsed }),
    setViewport: (size) =>
      set((state) => {
        const current = state.viewport;
        if (current.width === size.width && current.height === size.height) return {};
        return { viewport: size };
      }),
  };
}

function createSelectionSlice({ set, get, active }: SliceContext): SelectionSlice {
  return {
    selectedId: null,
    selectedIds: [],
    selectedConnectorId: null,
    selectConnector: (id) => {
      if (get().selectedConnectorId !== id || (id !== null && get().selectedId !== null)) {
        set({ selectedConnectorId: id, selectedId: id === null ? get().selectedId : null });
      }
    },
    select: (id) => {
      if (get().selectedId !== id || get().selectedConnectorId !== null) set({ selectedId: id, selectedConnectorId: null });
    },
    toggleSelect: (id) => {
      const existing = new Set(active().resources.map((r) => r.id));
      if (!existing.has(id)) return;
      const current = get().selectedIds.filter((other) => existing.has(other));
      const next = current.includes(id) ? current.filter((other) => other !== id) : [...current, id];
      set({ selectedIds: next, selectedId: next.length > 0 ? next[next.length - 1] : null, selectedConnectorId: null });
    },
    selectMany: (ids, additive = false) => {
      const existing = new Set(active().resources.map((r) => r.id));
      const base = additive ? get().selectedIds.filter((other) => existing.has(other)) : [];
      const next = [...new Set([...base, ...ids.filter((id) => existing.has(id))])];
      set({ selectedIds: next, selectedId: next.length > 0 ? next[next.length - 1] : null, selectedConnectorId: null });
    },
    selectAllCards: () => {
      const workspace = active();
      const hidden = hiddenIds(workspace.groups, new Set(workspace.resources.map((r) => r.id)));
      const ids = workspace.resources.filter((r) => r.type === 'card' && !r.minimized && !hidden.has(r.id)).map((r) => r.id);
      const existing = new Set(workspace.resources.map((r) => r.id));
      const next = [...new Set(ids.filter((id) => existing.has(id)))];
      set({ selectedIds: next, selectedId: next.length > 0 ? next[next.length - 1] : null, selectedConnectorId: null });
    },
  };
}

function createHistorySlice({ set, get, updateActive, active }: SliceContext): HistorySlice {
  return {
    past: [],
    future: [],
    activity: [],
    recordActivity: (label, resourceIds) => {
      const workspaceId = get().activeWorkspaceId;
      const entry: ActivityEntry = { id: uid(), at: Date.now(), label, resourceIds: [...resourceIds], workspaceId };
      set((state) => ({ activity: [...state.activity, entry].slice(-200) }));
    },
    clearActivity: () => set({ activity: [] }),
    revealActivity: (entry) => {
      const state = get();
      if (entry.workspaceId && entry.workspaceId !== state.activeWorkspaceId) {
        const index = state.workspaces.findIndex((workspace) => workspace.id === entry.workspaceId);
        if (index >= 0) {
          useApp.getState().setView('canvas');
          get().switchWorkspace(entry.workspaceId);
        }
      }
      const ids = entry.resourceIds.filter((id) => active().resources.some((r) => r.id === id));
      if (ids.length === 0) {
        if (entry.resourceIds.length > 0) toast.warning('Item no longer on the canvas', entry.label);
        return;
      }
      useApp.getState().setView('canvas');
      get().focusResource(ids[ids.length - 1]);
      if (ids.length > 1) get().fitToContent(ids);
    },
    undo: () => {
      const { past, future, selectedId } = get();
      if (past.length === 0) return;
      const change = past[past.length - 1];
      const current = active().resources;
      const previous = applyResourcePatches(current, change, 'undo');
      updateActive((w) => ({ ...w, resources: previous }));
      set({
        past: past.slice(0, -1),
        future: [...future, change],
        selectedId: previous.some((r) => r.id === selectedId && !r.minimized) ? selectedId : null,
      });
    },
    redo: () => {
      const { past, future, selectedId } = get();
      if (future.length === 0) return;
      const change = future[future.length - 1];
      const current = active().resources;
      const next = applyResourcePatches(current, change, 'redo');
      updateActive((w) => ({ ...w, resources: next }));
      set({
        future: future.slice(0, -1),
        past: [...past, change],
        selectedId: next.some((r) => r.id === selectedId && !r.minimized) ? selectedId : null,
      });
    },
  };
}

function createViewsSlice({ set, get }: SliceContext): ViewsSlice {
  return {
    pdfViews: {},
    bookViews: {},
    setPdfView: (path, patch) => {
      if (!path) return;
      const current = get().pdfViews;
      const next = mergePdfView(current[path], patch, Date.now());
      if (next === current[path]) return;
      // A view that says nothing beyond the defaults is not worth keeping on disk.
      const views = isDefaultView(next) ? removePdfView(current, path) : pruneViews({ ...current, [path]: next });
      set({ pdfViews: views });
    },
    setBookView: (path, patch) => {
      if (!path) return;
      const current = get().bookViews;
      const next = mergeBookView(current[path], patch, Date.now());
      if (next === current[path]) return;
      set({ bookViews: pruneBookViews({ ...current, [path]: next }) });
    },
  };
}

function createWorkspacesSlice({ set, get, active, updateActive, commitResources, setViewInternal }: SliceContext): WorkspacesSlice {
  return {
    workspaces: [newWorkspace('Default Workspace', 'default')],
    activeWorkspaceId: 'default',

    hydrate: async () => {
      if (get().hydrated) return;
      let migrated = migrateCanvasState(null);
      try {
        migrated = migrateCanvasState(await loadCanvasState());
      } catch {
        migrated = migrateCanvasState(null);
      }
      set({ ...migrated, hydrated: true, past: [], future: [], selectedId: null, selectedConnectorId: null });
      setCurrentWorkspace(migrated.activeWorkspaceId);
    },

    switchWorkspace: (id) => {
      if (id === get().activeWorkspaceId || !get().workspaces.some((w) => w.id === id && !w.archived)) return;
      set({ activeWorkspaceId: id, selectedId: null, selectedConnectorId: null, past: [], future: [] });
      setCurrentWorkspace(id);
    },
    createWorkspace: (name) => {
      const workspace = newWorkspace(name.trim() || 'Untitled Workspace');
      set((state) => ({
        workspaces: [...state.workspaces, workspace],
        activeWorkspaceId: workspace.id,
        selectedId: null,
        selectedConnectorId: null,
        past: [],
        future: [],
      }));
      setCurrentWorkspace(workspace.id);
    },
    renameWorkspace: (id, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      set((state) => ({ workspaces: state.workspaces.map((w) => (w.id === id ? { ...w, name: trimmed } : w)) }));
    },
    updateWorkspace: (id, patch) => {
      set((state) => ({
        workspaces: state.workspaces.map((workspace) => {
          if (workspace.id !== id) return workspace;
          const next = { ...workspace };
          if (typeof patch.name === 'string' && patch.name.trim()) next.name = patch.name.trim();
          if ('icon' in patch) next.icon = normalizeWorkspaceIcon(patch.icon);
          if ('color' in patch) next.color = normalizeWorkspaceColor(patch.color);
          if ('description' in patch) next.description = normalizeWorkspaceDescription(patch.description);
          return next;
        }),
      }));
    },
    archiveWorkspace: (id) => {
      const { workspaces, activeWorkspaceId } = get();
      const target = workspaces.find((workspace) => workspace.id === id);
      if (!target || target.archived) return;
      // Keep at least one usable workspace so the canvas always has a home.
      if (workspaces.filter((workspace) => !workspace.archived && workspace.id !== id).length === 0) return;
      const nextActive = activeWorkspaceId === id
        ? (workspaces.find((workspace) => !workspace.archived && workspace.id !== id)?.id ?? activeWorkspaceId)
        : activeWorkspaceId;
      set({
        workspaces: workspaces.map((workspace) =>
          workspace.id === id ? { ...workspace, archived: true, archivedAt: Date.now() } : workspace,
        ),
        activeWorkspaceId: nextActive,
        selectedId: activeWorkspaceId === id ? null : get().selectedId,
        selectedConnectorId: activeWorkspaceId === id ? null : get().selectedConnectorId,
        past: activeWorkspaceId === id ? [] : get().past,
        future: activeWorkspaceId === id ? [] : get().future,
      });
      setCurrentWorkspace(nextActive);
    },
    unarchiveWorkspace: (id) => {
      set((state) => ({
        workspaces: state.workspaces.map((workspace) =>
          workspace.id === id ? { ...workspace, archived: false, archivedAt: undefined } : workspace,
        ),
      }));
    },
    deleteWorkspace: (id) => {
      const { workspaces, activeWorkspaceId } = get();
      if (workspaces.length <= 1) return;
      const remaining = workspaces.filter((w) => w.id !== id);
      const nextActive = activeWorkspaceId === id
        ? (remaining.find((workspace) => !workspace.archived)?.id ?? remaining[0].id)
        : activeWorkspaceId;
      set({
        workspaces: remaining,
        activeWorkspaceId: nextActive,
        selectedId: activeWorkspaceId === id ? null : get().selectedId,
        selectedConnectorId: activeWorkspaceId === id ? null : get().selectedConnectorId,
        past: activeWorkspaceId === id ? [] : get().past,
        future: activeWorkspaceId === id ? [] : get().future,
      });
      setCurrentWorkspace(nextActive);
      void import('./workspace-scopes').then((module) => module.useWorkspaceScopes.getState().forget(id)).catch(() => undefined);
    },

    setView: (view) => setViewInternal(view),
    panBy: (dx, dy) => {
      const view = active().view;
      setViewInternal({ ...view, x: view.x + dx, y: view.y + dy });
    },
    zoomAt: (zoom, anchor) => {
      const view = active().view;
      const nextZoom = clamp(zoom, ZOOM_MIN, ZOOM_MAX);
      const { width, height } = get().viewport;
      const point = anchor ?? { x: width / 2, y: height / 2 };
      const ratio = nextZoom / view.zoom;
      setViewInternal({
        x: point.x - (point.x - view.x) * ratio,
        y: point.y - (point.y - view.y) * ratio,
        zoom: nextZoom,
      });
    },
    resetZoom: () => get().zoomAt(1),
    fitToContent: (ids) => {
      const { viewport } = get();
      const candidates = active().resources.filter((r) => !r.minimized && (!ids || ids.includes(r.id)));
      if (candidates.length === 0) {
        if (!ids) setViewInternal({ ...DEFAULT_VIEW });
        return;
      }
      const minX = Math.min(...candidates.map((r) => r.x));
      const minY = Math.min(...candidates.map((r) => r.y));
      const maxX = Math.max(...candidates.map((r) => r.x + r.width));
      const maxY = Math.max(...candidates.map((r) => r.y + r.height));
      const padding = 48;
      const width = Math.max(1, maxX - minX);
      const height = Math.max(1, maxY - minY);
      const zoom = clamp(
        Math.min((viewport.width - padding * 2) / width, (viewport.height - padding * 2) / height, 1),
        ZOOM_MIN,
        ZOOM_MAX,
      );
      setViewInternal({
        x: viewport.width / 2 - (minX + width / 2) * zoom,
        y: viewport.height / 2 - (minY + height / 2) * zoom,
        zoom,
      });
    },
    focusResource: (id) => {
      const resources = active().resources;
      const resource = resources.find((r) => r.id === id);
      if (!resource) return;
      if (resource.minimized || resources.some((r) => r.maximized && r.id !== id)) {
        commitResources(
          resources.map((r) => (r.id === id ? { ...r, minimized: false } : r.maximized ? { ...r, maximized: false } : r)),
          resource.minimized,
        );
      }
      const { viewport } = get();
      const view = active().view;
      const rect = visibleWorldRect(view, viewport);
      const fullyVisible =
        resource.x >= rect.x && resource.y >= rect.y &&
        resource.x + resource.width <= rect.x + rect.width && resource.y + resource.height <= rect.y + rect.height;
      if (!fullyVisible) {
        const zoom = clamp(Math.min(view.zoom, (viewport.width - 64) / resource.width, (viewport.height - 64) / resource.height), ZOOM_MIN, ZOOM_MAX);
        setViewInternal({
          x: viewport.width / 2 - (resource.x + resource.width / 2) * zoom,
          y: viewport.height / 2 - (resource.y + resource.height / 2) * zoom,
          zoom,
        });
      }
      get().bringToFront(id);
      set({ selectedId: id });
    },

    openResource: (input, options = {}) => {
      const resources = active().resources;
      if (options.focusExisting !== false && (input.filePath || input.articleUrl)) {
        const existing = resources.find(
          (r) => (input.filePath !== undefined && r.filePath === input.filePath) ||
            (input.type === 'article' && r.type === 'article' && r.articleUrl === input.articleUrl),
        );
        if (existing) {
          get().focusResource(existing.id);
          return existing.id;
        }
      }
      const defaults = DEFAULT_SIZES[input.type];
      const view = active().view;
      const { viewport } = get();
      const visible = visibleWorldRect(view, viewport);
      const margin = 32 / view.zoom;
      const size = {
        width: Math.max(MIN_WINDOW_WIDTH, Math.round(input.width ?? Math.min(defaults.width, visible.width - margin * 2))),
        height: Math.max(MIN_WINDOW_HEIGHT, Math.round(input.height ?? Math.min(defaults.height, visible.height - margin * 2))),
      };
      let center = options.center ?? screenToWorld(view, { x: viewport.width / 2, y: viewport.height / 2 });
      // "Insert at pointer": when the setting is on, a new item lands where the pointer
      // last sat on the canvas instead of where the planner would put it. Spots the caller
      // asked for explicitly (`at` from a drop point or context menu, `center`) always win,
      // and a pointer outside the canvas falls back to the usual placement.
      if (!options.at && !options.center && useSettings.getState().newItemAtPointer) {
        const pointer = canvasPointer();
        if (pointer && pointerOverCanvas(pointer)) {
          options = {
            ...options,
            at: screenToWorld(view, { x: pointer.x - pointer.rect.left, y: pointer.y - pointer.rect.top }),
          };
        }
      }
      // Cascade from what the user is working with: an explicitly requested
      // anchor, else the last-touched selection, so new windows open beside the
      // context instead of dropping into the middle of the view.
      const anchorId = options.near ?? get().selectedId ?? get().selectedIds.at(-1) ?? null;
      const anchor = anchorId ? resources.find((r) => r.id === anchorId && !r.maximized) ?? undefined : undefined;
      if (anchor && !options.center) {
        center = { x: anchor.x + anchor.width + 32 + size.width / 2, y: anchor.y + size.height / 2 };
      }
      // A spot the caller asked for (a drop point) is kept reachable by clamping it into the
      // view. A spot the planner chose is never moved afterwards — clamping it used to drag a
      // cascade window back over its anchor — so the view pans to it instead.
      const explicit = !!(options.at || options.center);
      const desired = options.at
        ? { x: Math.round(options.at.x), y: Math.round(options.at.y) }
        : options.center
          ? { x: Math.round(center.x - size.width / 2), y: Math.round(center.y - size.height / 2) }
          : anchor
            ? placeBeside(resources, anchor, size)
            : findFreeSpot(resources.filter((r) => !r.minimized), size, { center, view: visible });
      const keep = 140 / view.zoom;
      const reachable = explicit
        ? {
            x: Math.round(clamp(desired.x, visible.x - size.width + keep, visible.x + visible.width - keep)),
            y: Math.round(clamp(desired.y, visible.y + 12 / view.zoom, Math.max(visible.y + 12 / view.zoom, visible.y + visible.height - 90 / view.zoom))),
          }
        : desired;
      // All creation paths—including file drops at an exact point—go through
      // the same collision planner. It keeps a requested location when it is
      // clear and otherwise expands outward around the existing canvas.
      const position = findFreeSpot(resources.filter((r) => !r.minimized), size, {
        center: { x: reachable.x + size.width / 2, y: reachable.y + size.height / 2 },
        view: visible,
      });
      const id = uid();
      const resource: Resource = {
        id,
        type: input.type,
        title: input.title,
        filePath: input.filePath,
        content: input.content,
        articleUrl: input.articleUrl,
        articleHighlights: input.articleHighlights,
        tracks: input.tracks,
        ...position,
        ...size,
        z: topZ(resources) + 1,
        minimized: false,
        maximized: false,
        isExternal: options.isExternal ?? isExternalPath(input.filePath ?? ''),
      };
      commitResources([...resources.map((r) => (r.maximized ? { ...r, maximized: false } : r)), resource]);
      get().recordActivity(`Opened ${input.type === 'note' ? 'note' : input.type}`, [id]);
      set({ selectedId: id });
      // Everything opened on the canvas from outside the workspace shows in the
      // library, referenced at its own path — nothing is copied into app storage.
      if (resource.isExternal) {
        const paths = new Set(
          [resource.filePath, ...(resource.tracks ?? []).map((track) => track.path)]
            .filter((path): path is string => !!path && isExternalPath(path)),
        );
        for (const path of paths) {
          void useLibrary.getState().registerExternal(path).catch(() => undefined);
        }
      }
      if (!explicit) setViewInternal(revealRect(view, viewport, { ...position, ...size }));
      return id;
    },
    addCard: (input) => {
      const resources = active().resources;
      const size = estimateCardSize(input.content, input.note);
      const view = active().view;
      const { viewport } = get();
      const viewCenter = screenToWorld(view, { x: viewport.width / 2, y: viewport.height / 2 });
      const anchor = input.near ? resources.find((r) => r.id === input.near) : undefined;
      const desired = input.center
        ? { x: Math.round(input.center.x - size.width / 2), y: Math.round(input.center.y - size.height / 2) }
        : planCardPosition(resources, { anchor, filePath: input.source?.filePath, size, fallbackCenter: viewCenter });
      const position = findFreeSpot(resources.filter((r) => !r.minimized), size, {
        center: { x: desired.x + size.width / 2, y: desired.y + size.height / 2 },
        view: visibleWorldRect(view, viewport),
      });
      const id = uid();
      const card: Resource = {
        id,
        type: 'card',
        title: input.title,
        content: input.content,
        note: input.note,
        color: input.color,
        source: input.source,
        imagePath: input.imagePath,
        ...position,
        ...size,
        z: topZ(resources) + 1,
        minimized: false,
        maximized: false,
      };
      commitResources([...resources, card]);
      get().recordActivity('Added a card', [id]);
      return id;
    },
    addConnector: (input) => {
      const workspace = active();
      if (input.from === input.to) return null;
      const ids = new Set(workspace.resources.map((r) => r.id));
      if (!ids.has(input.from) || !ids.has(input.to)) return null;
      const connector: Connector = { id: uid(), ...input, arrow: true };
      if (workspace.connectors.some((existing) => sameConnection(existing, connector))) return null;
      updateActive((w) => ({ ...w, connectors: [...w.connectors, connector] }));
      set({ selectedConnectorId: connector.id, selectedId: null });
      return connector.id;
    },
    updateConnector: (id, patch) => {
      if (!active().connectors.some((c) => c.id === id)) return;
      updateActive((w) => ({ ...w, connectors: w.connectors.map((c) => (c.id === id ? { ...c, ...patch, id } : c)) }));
    },
    removeConnector: (id) => {
      if (!active().connectors.some((c) => c.id === id)) return;
      updateActive((w) => ({ ...w, connectors: w.connectors.filter((c) => c.id !== id) }));
      if (get().selectedConnectorId === id) set({ selectedConnectorId: null });
    },

    placeResources: (positions, options) => {
      const resources = active().resources;
      let changed = false;
      const next = resources.map((r) => {
        const target = positions[r.id];
        if (!target || (target.x === r.x && target.y === r.y)) return r;
        changed = true;
        return { ...r, x: Math.round(target.x), y: Math.round(target.y) };
      });
      if (!changed) return;
      commitResources(next);
      get().recordActivity(`Moved ${Object.keys(positions).length} item${Object.keys(positions).length === 1 ? '' : 's'}`, Object.keys(positions));
      if (options?.reconcile) {
        const boxes = new Map(next.filter((r) => !r.minimized).map((r) => [r.id, { x: r.x, y: r.y, width: r.width, height: r.height }]));
        const groups = reconcileMembership(active().groups, boxes, new Set(Object.keys(positions)));
        if (groups !== active().groups) updateActive((w) => ({ ...w, groups }));
      }
    },
    closeResources: (ids) => {
      const closing = new Set(ids);
      const resources = active().resources;
      if (!resources.some((r) => closing.has(r.id))) return;
      commitResources(resources.filter((r) => !closing.has(r.id)));
      get().recordActivity(`Removed ${ids.length} item${ids.length === 1 ? '' : 's'}`, []);
      const remaining = get().selectedIds.filter((id) => !closing.has(id));
      set({ selectedIds: remaining, selectedId: remaining.length > 0 ? remaining[remaining.length - 1] : null });
    },
    setCardsColor: (ids, color) => {
      const chosen = new Set(ids);
      const resources = active().resources;
      if (!resources.some((r) => chosen.has(r.id) && r.type === 'card' && r.color !== color)) return;
      commitResources(resources.map((r) => (chosen.has(r.id) && r.type === 'card' ? { ...r, color } : r)));
      get().recordActivity(`Recoloured ${ids.length} card${ids.length === 1 ? '' : 's'}`, ids);
    },

    createGroup: (ids, title) => {
      const workspace = active();
      const byId = new Map(workspace.resources.map((r) => [r.id, r]));
      const members = [...new Set(ids)].filter((id) => byId.has(id));
      if (members.length === 0) return null;
      const info = members.map((id) => ({ id, color: byId.get(id)!.color, source: byId.get(id)!.source?.title }));
      const group: Group = {
        id: uid(),
        title: title?.trim() || defaultGroupTitle(info, workspace.groups.length),
        color: defaultGroupColor(info, workspace.groups),
        members,
        collapsed: false,
      };
      updateActive((w) => ({ ...w, groups: [...removeMembers(w.groups, members), group] }));
      get().recordActivity(`Grouped ${members.length} items`, members);
      return group.id;
    },
    ungroup: (groupId) => {
      const group = active().groups.find((candidate) => candidate.id === groupId);
      updateActive((w) => ({ ...w, groups: w.groups.filter((group) => group.id !== groupId) }));
      if (group) get().recordActivity(`Ungrouped ${group.title}`, group.members);
    },
    renameGroup: (groupId, title) => {
      const clean = title.trim().slice(0, 80);
      if (!clean) return;
      updateActive((w) => ({ ...w, groups: w.groups.map((group) => (group.id === groupId ? { ...group, title: clean } : group)) }));
      const group = active().groups.find((candidate) => candidate.id === groupId);
      if (group) get().recordActivity(`Renamed group to ${clean}`, group.members);
    },
    setGroupColor: (groupId, color) => updateActive((w) => ({ ...w, groups: w.groups.map((group) => (group.id === groupId ? { ...group, color } : group)) })),
    toggleGroupCollapsed: (groupId) => {
      const group = active().groups.find((candidate) => candidate.id === groupId);
      if (!group) return;
      updateActive((w) => ({ ...w, groups: w.groups.map((candidate) => (candidate.id === groupId ? { ...candidate, collapsed: !candidate.collapsed } : candidate)) }));
      if (!group.collapsed) {
        const hiding = new Set(group.members);
        const remaining = get().selectedIds.filter((id) => !hiding.has(id));
        set({ selectedIds: remaining, selectedId: remaining.length > 0 ? remaining[remaining.length - 1] : null });
      }
    },
    addToGroup: (groupId, ids) => {
      if (!active().groups.some((group) => group.id === groupId)) return;
      const existing = new Set(active().resources.map((r) => r.id));
      updateActive((w) => ({ ...w, groups: addMembers(w.groups, groupId, ids.filter((id) => existing.has(id))) }));
    },
    removeFromGroups: (ids) => updateActive((w) => ({ ...w, groups: removeMembers(w.groups, ids) })),
    groupBy: (by, ids) => {
      const workspace = active();
      const hidden = hiddenIds(workspace.groups, new Set(workspace.resources.map((r) => r.id)));
      const wanted = ids ? new Set(ids) : null;
      const cards = workspace.resources.filter((r) => r.type === 'card' && !r.minimized && !hidden.has(r.id) && (!wanted || wanted.has(r.id)));
      const info = cards.map((r) => ({ id: r.id, color: r.color, source: r.source?.title }));
      const buckets =
        by === 'book'
          ? bucketBySource(info).map((bucket) => ({ title: bookLabel(bucket.source), color: undefined as string | undefined, ids: bucket.ids }))
          : bucketByColor(info).map((bucket) => ({ title: colorName(bucket.color), color: bucket.color, ids: bucket.ids }));
      const worthy = buckets.filter((bucket) => bucket.ids.length >= 2);
      if (worthy.length === 0) return 0;
      let groups = workspace.groups;
      const made: Group[] = [];
      for (const bucket of worthy) {
        groups = removeMembers(groups, bucket.ids);
        const members = info.filter((card) => bucket.ids.includes(card.id));
        made.push({
          id: uid(),
          title: bucket.title,
          color: bucket.color ?? defaultGroupColor(members, [...groups, ...made]) ?? nextGroupColor(groups),
          members: bucket.ids,
          collapsed: false,
        });
      }
      updateActive((w) => ({ ...w, groups: [...groups, ...made] }));
      return made.length;
    },
    chainResources: (orderedIds, loop = false) => {
      const workspace = active();
      const byId = new Map(workspace.resources.map((r) => [r.id, r]));
      const pairs = chainPairs(orderedIds.filter((id) => byId.has(id)), loop);
      const connectors = [...workspace.connectors];
      let added = 0;
      for (const [from, to] of pairs) {
        if (connectors.some((c) => c.from === from && c.to === to)) continue;
        connectors.push({ id: uid(), from, to, ...autoSides(byId.get(from)!, byId.get(to)!), arrow: true });
        added += 1;
      }
      if (added > 0) updateActive((w) => ({ ...w, connectors }));
      return added;
    },
    unchainResources: (ids) => {
      const chosen = new Set(ids);
      const before = active().connectors;
      const after = before.filter((c) => !(chosen.has(c.from) && chosen.has(c.to)));
      if (after.length === before.length) return 0;
      updateActive((w) => ({ ...w, connectors: after }));
      return before.length - after.length;
    },

    updateResource: (id, patch, record = false) => {
      const resources = active().resources;
      if (!resources.some((r) => r.id === id)) return;
      commitResources(resources.map((r) => (r.id === id ? { ...r, ...patch } : r)), record);
    },
    patchResourceIn: (workspaceId, id, patch) => {
      set((state) => ({
        workspaces: state.workspaces.map((w) =>
          w.id === workspaceId ? { ...w, resources: w.resources.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : w,
        ),
      }));
    },
    setResourceRect: (id, rect) => {
      const resources = active().resources;
      const target = resources.find((r) => r.id === id);
      if (!target) return;
      const next = {
        x: Math.round(rect.x ?? target.x),
        y: Math.round(rect.y ?? target.y),
        width: Math.max(minSizeFor(target.type).width, Math.round(rect.width ?? target.width)),
        height: Math.max(minSizeFor(target.type).height, Math.round(rect.height ?? target.height)),
      };
      if (next.x === target.x && next.y === target.y && next.width === target.width && next.height === target.height) return;
      commitResources(resources.map((r) => (r.id === id ? { ...r, ...next } : r)));
    },
    bringToFront: (id) => {
      const resources = active().resources;
      const next = withFrontZ(resources, id);
      if (next !== resources) commitResources(next, false);
    },

    closeResource: (id) => {
      const resources = active().resources;
      if (!resources.some((r) => r.id === id)) return;
      commitResources(resources.filter((r) => r.id !== id));
      set({ selectedIds: get().selectedIds.filter((other) => other !== id), ...(get().selectedId === id ? { selectedId: null } : {}) });
    },
    toggleMinimize: (id) => {
      const resources = active().resources;
      const target = resources.find((r) => r.id === id);
      if (!target) return;
      const minimized = !target.minimized;
      let next = resources.map((r) =>
        r.id === id ? { ...r, minimized, maximized: minimized ? false : r.maximized } : !minimized && r.maximized ? { ...r, maximized: false } : r,
      );
      if (!minimized) next = withFrontZ(next, id);
      commitResources(next);
      set({ selectedId: minimized ? (get().selectedId === id ? null : get().selectedId) : id });
    },
    toggleMaximize: (id) => {
      const resources = active().resources;
      const target = resources.find((r) => r.id === id);
      if (!target) return;
      const maximized = !target.maximized;
      commitResources(
        resources.map((r) =>
          r.id === id ? { ...r, maximized, minimized: false } : maximized && r.maximized ? { ...r, maximized: false } : r,
        ),
        false,
      );
      set({ selectedId: id });
    },
    exitMaximize: () => {
      const resources = active().resources;
      if (!resources.some((r) => r.maximized)) return;
      commitResources(resources.map((r) => (r.maximized ? { ...r, maximized: false } : r)), false);
    },
    minimizeAll: () => {
      const resources = active().resources;
      if (resources.every((r) => r.minimized)) return;
      commitResources(resources.map((r) => ({ ...r, minimized: true, maximized: false })));
      set({ selectedId: null });
    },
    arrange: (layout) => {
      const resources = active().resources;
      const visible = resources.filter((r) => !r.minimized && r.type !== 'card').sort((a, b) => a.x - b.x || a.y - b.y);
      if (visible.length === 0) return;
      const { viewport } = get();
      const view = active().view;
      const origin = screenToWorld(view, { x: 0, y: 0 });
      const gap = 12;
      const count = visible.length;
      const columns = layout === 'columns' ? count : layout === 'rows' ? 1 : Math.ceil(Math.sqrt(count));
      const rows = Math.ceil(count / columns);
      const cellWidth = Math.max(MIN_WINDOW_WIDTH, Math.floor((viewport.width - gap * (columns + 1)) / columns));
      const cellHeight = Math.max(MIN_WINDOW_HEIGHT, Math.floor((viewport.height - gap * (rows + 1)) / rows));
      const layoutById = new Map<string, Rect>();
      visible.forEach((resource, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        layoutById.set(resource.id, {
          x: Math.round(origin.x + gap + column * (cellWidth + gap)),
          y: Math.round(origin.y + gap + row * (cellHeight + gap)),
          width: cellWidth,
          height: cellHeight,
        });
      });
      commitResources(resources.map((r) => {
        const rect = layoutById.get(r.id);
        return rect ? { ...r, ...rect, maximized: false } : r;
      }));
      setViewInternal({ x: -origin.x, y: -origin.y, zoom: 1 });
    },

    replaceFilePath: (oldPath, newPath, title) => {
      const rename = (resources: Resource[]) =>
        resources.some((r) => r.filePath === oldPath || r.source?.filePath === oldPath)
          ? resources.map((r) => {
              if (r.filePath === oldPath) return { ...r, filePath: newPath, title: title ?? r.title };
              if (r.source?.filePath === oldPath) return { ...r, source: { ...r.source, filePath: newPath, title: title ?? r.source.title } };
              return r;
            })
          : resources;
      set((state) => ({
        workspaces: state.workspaces.map((w) => {
          const resources = rename(w.resources);
          return resources === w.resources ? w : { ...w, resources };
        }),
        past: mapHistoryPatches(state.past, (resource) => rename([resource])[0]),
        future: mapHistoryPatches(state.future, (resource) => rename([resource])[0]),
        pdfViews: renamePdfView(state.pdfViews, oldPath, newPath),
        bookViews: renameBookView(state.bookViews, oldPath, newPath),
      }));
    },
    closeByFilePath: (path) => {
      set((state) => {
        const workspaces = state.workspaces.map((w) => {
          if (!w.resources.some((r) => r.filePath === path)) return w;
          const resources = w.resources.filter((r) => r.filePath !== path);
          const ids = new Set(resources.map((r) => r.id));
          return { ...w, resources, connectors: w.connectors.filter((c) => ids.has(c.from) && ids.has(c.to)) };
        });
        const selectedExists = activeWorkspace({ workspaces, activeWorkspaceId: state.activeWorkspaceId }).resources.some(
          (r) => r.id === state.selectedId,
        );
        return { workspaces, pdfViews: removePdfView(state.pdfViews, path), bookViews: removeBookView(state.bookViews, path), past: [], future: [], selectedId: selectedExists ? state.selectedId : null };
      });
    },
    closeByFilePathInWorkspace: (workspaceId, path) => {
      set((state) => {
        let removed = false;
        const workspaces = state.workspaces.map((workspace) => {
          if (workspace.id !== workspaceId || !workspace.resources.some((resource) => resource.filePath === path)) return workspace;
          removed = true;
          const resources = workspace.resources.filter((resource) => resource.filePath !== path);
          const ids = new Set(resources.map((resource) => resource.id));
          return { ...workspace, resources, connectors: workspace.connectors.filter((connector) => ids.has(connector.from) && ids.has(connector.to)) };
        });
        if (!removed) return {};
        const active = activeWorkspace({ workspaces, activeWorkspaceId: state.activeWorkspaceId });
        const selectedId = active.resources.some((resource) => resource.id === state.selectedId) ? state.selectedId : null;
        return { workspaces, selectedId, selectedIds: selectedId ? state.selectedIds.filter((id) => active.resources.some((resource) => resource.id === id)) : [] };
      });
    },
  };
}

export const useCanvas = create<CanvasStore>((set, get) => {
  const active = () => activeWorkspace(get());

  const updateActive = (updater: (workspace: Workspace) => Workspace) =>
    set((state) => ({
      workspaces: state.workspaces.map((w) => (w.id === state.activeWorkspaceId ? updater(w) : w)),
    }));

  const commitResources = (next: Resource[], record = true) => {
    const current = active().resources;
    if (next === current) return;
    const change = record ? resourcePatches(current, next) : null;
    if (record && (change?.length ?? 0) === 0) return;
    set((state) => ({
      workspaces: state.workspaces.map((w) => (w.id === state.activeWorkspaceId ? { ...w, resources: next } : w)),
      past: record ? [...state.past.slice(-(HISTORY_LIMIT - 1)), change!] : state.past,
      future: record ? [] : state.future,
    }));
  };

  const setViewInternal = (view: CanvasView) => {
    const next = { x: view.x, y: view.y, zoom: clamp(view.zoom, ZOOM_MIN, ZOOM_MAX) };
    const current = active().view;
    if (current.x === next.x && current.y === next.y && current.zoom === next.zoom) return;
    updateActive((w) => ({ ...w, view: next }));
  };

  const ctx: SliceContext = { set, get, active, updateActive, commitResources, setViewInternal };

  return {
    hydrated: false,
    ...createUiSlice(ctx),
    ...createSelectionSlice(ctx),
    ...createHistorySlice(ctx),
    ...createViewsSlice(ctx),
    ...createWorkspacesSlice(ctx),
  };
});

useCanvas.subscribe((state, previous) => {
  if (!state.hydrated || !previous.hydrated) return;
  if (
    state.workspaces === previous.workspaces &&
    state.activeWorkspaceId === previous.activeWorkspaceId &&
    state.pdfViews === previous.pdfViews &&
    state.bookViews === previous.bookViews &&
    state.activity === previous.activity
  )
    return;
  saver.schedule({
    workspaces: state.workspaces,
    activeWorkspaceId: state.activeWorkspaceId,
    pdfViews: state.pdfViews,
    bookViews: state.bookViews,
    activity: state.activity,
  });
});

export function useActiveWorkspace(): Workspace {
  return useCanvas((state) => activeWorkspace(state));
}

/**
 * `selectedId` is set in many places (opening, focusing, closing...). This keeps `selectedIds` in step:
 * selecting something outside the current selection replaces it; clearing clears it; clicking a member of a
 * multi-selection leaves the selection intact so the group can be dragged.
 */
useCanvas.subscribe((state, previous) => {
  if (state.selectedId === previous.selectedId && state.activeWorkspaceId === previous.activeWorkspaceId) return;
  if (state.selectedId === null) {
    if (state.selectedIds.length > 0) useCanvas.setState({ selectedIds: [] });
  } else if (!state.selectedIds.includes(state.selectedId)) {
    useCanvas.setState({ selectedIds: [state.selectedId] });
  }
});

/** Windows tucked away because their group is collapsed. */
export function hiddenResourceIds(workspace: Workspace): Set<string> {
  return hiddenIds(workspace.groups, new Set(workspace.resources.map((r) => r.id)));
}
