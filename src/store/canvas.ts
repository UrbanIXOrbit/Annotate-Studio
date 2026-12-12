import { create } from 'zustand';
import { loadCanvasState, saveCanvasState } from '@/lib/tauri-commands';
import { createSaver } from '@/lib/persist';
import { addMembers, bucketByColor, bucketBySource, colorName, defaultGroupColor, defaultGroupTitle, hiddenIds, migrateGroups, nextGroupColor, reconcileMembership, removeMembers, type Group } from '@/lib/groups';
import { autoSides, chainPairs, planLayout, type Layout, type Placement } from '@/lib/arrange';
import { clearOfOthers, findFreeSpot, placeBeside, revealRect } from '@/lib/placement';
import { bookLabel } from '@/lib/note-clip';
import { isDefaultView, mergePdfView, migratePdfViews, pruneViews, removePdfView, renamePdfView, type PdfViewState } from '@/lib/pdf-view';
import { mergeBookView, migrateBookViews, pruneBookViews, removeBookView, renameBookView, type BookViewState } from '@/lib/book-view';
import { clamp, isExternalPath, uid } from '@/lib/utils';
import { boardsForSave } from '@/lib/board-sync';
import { sanitizeMediaRef, sanitizeSnapshots, sanitizeTemplates, sanitizeTrash, type BoardSnapshot, type CanvasTemplate, type TrashEntry } from '@/lib/canvas-extras';
import { CARD_COLORS, estimateCardSize, planCardPosition } from '@/lib/cards';
import { autoSides as mapAutoSides, descendants as mapDescendants } from '@/lib/mindmap';
import type { OutlineChange } from '@/lib/mindmap-outline';
import { legacyProperties, normalizePropertyValue, sanitizeCardProperties, SELECT_COLORS, type CardProperty, type PropertyType } from '@/lib/card-properties';
import { canvasPointer, pointerOverCanvas } from '@/lib/canvas-pointer';
import { emptyCanvasFilter, isFilterActive, matchingIds, matchesFilter, type CanvasFilter } from '@/lib/canvas-filter';
import { clusterPositions, connectedClusters } from '@/lib/smart-layout';
import { categoryColor, growToFit, itemsInRegion, migrateRegions, resolveMove, type Region } from '@/lib/regions';
import { planPaperFold, planSmartReclaim } from '@/lib/region-fold';
import { migratePresentationStops, type PresentationStop } from '@/lib/presentation';
import { fanPositions, migrateStacks, overlapClusters, stackChip, type CardStack } from '@/lib/stacks';
import { extractMentions, migrateCommentThreads, type CommentAnchor, type CommentThread } from '@/lib/comments';
import type { SortDirection, TableSortKey } from '@/lib/board-table';
import { useFocus } from '@/store/focus';
import { useLibrary } from '@/store/library';
import { useSettings } from '@/store/settings';
import { useApp } from '@/store/app';
import { toast } from '@/store/toast';
import { normalizeWorkspaceColor, normalizeWorkspaceDescription, normalizeWorkspaceIcon } from '@/lib/workspace-meta';
import { setCurrentWorkspace } from './workspace-context';
import { migrateConnectors, sameConnection, type Connector, type ConnectorKind, type Point, type Side } from '@/lib/connectors';

export type ResourceType = 'pdf' | 'note' | 'image' | 'card' | 'book' | 'audiobook' | 'video' | 'article' | 'recorder' | 'board' | 'comment';

export interface CommentBlock { id: string; text: string; createdAt: number }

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
  /** Cards only: a captured moment in a video or audiobook. */
  mediaRef?: { filePath: string; title: string; seconds: number };
  color?: string;
  note?: string;
  /** Cards only: captured image stored in app-owned files, shown inline. */
  imagePath?: string;
  /** Board links only: the board this window opens. */
  boardId?: string;
  /** Board links only: workspace containing the target board (defaults to current). */
  boardWorkspaceId?: string;
  /** Cards only: user-defined properties, each with its own definition and value. */
  cardProps?: CardProperty[];
  /** Cards only: starred flag. */
  starred?: boolean;
  /** Cards only: tags. */
  tags?: string[];
  /** Comment elements: the text blocks that make up the note. */
  commentBlocks?: CommentBlock[];
  /** Comment elements: item this comment is attached to. */
  linkedTo?: string;
  /** Offset from the linked item's top-left, kept when it moves. */
  linkOffset?: { x: number; y: number };
  /** Cards only: this card is a mind-map node. */
  mindmap?: { collapsed?: boolean };
  /** Hidden by a collapsed mind-map branch; excluded from the canvas like a collapsed group. */
  hidden?: boolean;
  /** User lock: the window cannot be moved, resized or removed until unlocked. */
  lockedByUser?: boolean;
  /** User hide: the window is tucked away as a ghost chip with a restore button. */
  userHidden?: boolean;
  /** User pin: the window is always drawn above the others. */
  pinned?: boolean;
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
  /** Named, typed regions mapped onto the canvas. */
  regions: Region[];
  /** Ordered stops for the guided tour of this board. */
  presentationStops: PresentationStop[];
  /** Collapsed/fanned sticky-note stacks. */
  stacks: CardStack[];
  /** Threaded comments pinned to cards or canvas points. */
  commentThreads: CommentThread[];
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

export interface Board {
  id: string;
  name: string;
  resources: Resource[];
  connectors: Connector[];
  groups: Group[];
  regions: Region[];
  presentationStops: PresentationStop[];
  stacks: CardStack[];
  commentThreads: CommentThread[];
  view: CanvasView;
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
/** Board/workspace navigation always opens with a clean view of the new board. */
const CLEARED_FILTER = { filter: emptyCanvasFilter(), filterOpen: false, connectorKindFilter: null, regionTool: false, commentTool: false, canvasSearchOpen: false, canvasSearchMatches: [], presentation: { open: false, index: 0 } };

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
  board: { width: 360, height: 240 },
  comment: { width: 320, height: 260 },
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
  note?: string;
  articleUrl?: string;
  articleHighlights?: ArticleHighlight[];
  tracks?: AudioTrack[];
  boardId?: string;
  boardWorkspaceId?: string;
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
  kind?: ConnectorKind;
}

// ───────── Store slices ─────────
// The state shape stays flat (so every selector like `s.selectedIds` keeps working),
// but the store is authored as independent slices: each slice owns its state and its
// actions, and they are merged into one store below.

/** Transient canvas chrome: lock, minimap, viewport size and the soft filter. */
export interface UiSlice {
  locked: boolean;
  /** Minimap hidden by the user (toggle button or M). Transient, like `locked`. */
  minimapCollapsed: boolean;
  viewport: { width: number; height: number };
  /** Soft filter over board items. Never saved or recorded in undo history. */
  filter: CanvasFilter;
  /** Whether the filter bar is open, even before anything has been typed. */
  filterOpen: boolean;
  /** Legend selection: fade connectors of every other relationship type. */
  connectorKindFilter: ConnectorKind | null;
  /** The board is shown either as a spatial map or as an editable table. */
  boardView: 'canvas' | 'table';
  /** Table sort is a view preference: it survives switching back to the map. */
  boardTableSort: { key: TableSortKey; direction: SortDirection };
  /** Drag on empty canvas to draw a new mapped region. */
  regionTool: boolean;
  /** Next canvas click places a comment pin. */
  commentTool: boolean;
  /** Guided tour playback state (transient); stops themselves live on the board. */
  presentation: { open: boolean; index: number };
  /** Category name assigned to the next drawn region. */
  regionDrawCategory: string;
  /** Canvas-local text search bar and the items it matched. */
  canvasSearchOpen: boolean;
  canvasSearchMatches: string[];
  setCanvasSearchOpen: (open: boolean) => void;
  setCanvasSearchMatches: (ids: string[]) => void;
  setLocked: (locked: boolean) => void;
  setMinimapCollapsed: (collapsed: boolean) => void;
  setViewport: (size: { width: number; height: number }) => void;
  setFilter: (patch: Partial<CanvasFilter>) => void;
  clearFilter: () => void;
  setFilterOpen: (open: boolean) => void;
  setConnectorKindFilter: (kind: ConnectorKind | null) => void;
  setBoardView: (view: 'canvas' | 'table') => void;
  setBoardTableSort: (sort: { key: TableSortKey; direction: SortDirection }) => void;
  setRegionTool: (active: boolean) => void;
  setRegionDrawCategory: (category: string) => void;
  setCommentTool: (active: boolean) => void;
  setPresentation: (state: { open: boolean; index: number }) => void;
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

/** A history step: resource patches plus the connector/group state around them. */
export interface HistoryChange extends Array<ResourcePatch> {
  connectorsBefore?: Connector[];
  connectorsAfter?: Connector[];
  groupsBefore?: Group[];
  groupsAfter?: Group[];
  regionsBefore?: Region[];
  regionsAfter?: Region[];
  stopsBefore?: PresentationStop[];
  stopsAfter?: PresentationStop[];
  stacksBefore?: CardStack[];
  stacksAfter?: CardStack[];
  commentsBefore?: CommentThread[];
  commentsAfter?: CommentThread[];
}

/** Keep linked comments glued to the item they are attached to. */
function syncLinkedComments(resources: Resource[], moved: ReadonlySet<string>): Resource[] {
  const next = new Map(resources.map((resource) => [resource.id, resource]));
  let changed = false;
  const result = resources.map((resource) => {
    if (resource.type !== 'comment' || !resource.linkedTo) return resource;
    const target = next.get(resource.linkedTo);
    if (!target) return resource;
    if (moved.has(resource.id)) {
      changed = true;
      return { ...resource, linkOffset: { x: resource.x - target.x, y: resource.y - target.y } };
    }
    if (moved.has(target.id) && resource.linkOffset) {
      changed = true;
      return { ...resource, x: target.x + resource.linkOffset.x, y: target.y + resource.linkOffset.y };
    }
    return resource;
  });
  return changed ? result : resources;
}

function withHistory(
  patches: ResourcePatch[],
  connectorsBefore: Connector[],
  connectorsAfter: Connector[],
  groupsBefore?: Group[],
  groupsAfter?: Group[],
  regionsBefore?: Region[],
  regionsAfter?: Region[],
  stopsBefore?: PresentationStop[],
  stopsAfter?: PresentationStop[],
  stacksBefore?: CardStack[],
  stacksAfter?: CardStack[],
  commentsBefore?: CommentThread[],
  commentsAfter?: CommentThread[],
): HistoryChange {
  const entry = [...patches] as HistoryChange;
  entry.connectorsBefore = connectorsBefore;
  entry.connectorsAfter = connectorsAfter;
  if (groupsBefore) entry.groupsBefore = groupsBefore;
  if (groupsAfter) entry.groupsAfter = groupsAfter;
  if (regionsBefore) entry.regionsBefore = regionsBefore;
  if (regionsAfter) entry.regionsAfter = regionsAfter;
  if (stopsBefore) entry.stopsBefore = stopsBefore;
  if (stopsAfter) entry.stopsAfter = stopsAfter;
  if (stacksBefore) entry.stacksBefore = stacksBefore;
  if (stacksAfter) entry.stacksAfter = stacksAfter;
  if (commentsBefore) entry.commentsBefore = commentsBefore;
  if (commentsAfter) entry.commentsAfter = commentsAfter;
  return entry;
}

/** Undo/redo changes for the active workspace. */
export interface HistorySlice {
  past: HistoryChange[];
  future: HistoryChange[];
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
  boards: Record<string, Board[]>;
  activeBoardId: string;
  /** Remembers which board was last open in each workspace. */
  boardByWorkspace: Record<string, string>;
  boardHistory: Array<{ workspaceId: string; boardId: string }>;
  createBoard: (name: string) => string;
  renameBoard: (id: string, name: string) => void;
  switchBoard: (id: string, workspaceId?: string) => void;
  goBackBoard: () => void;
  moveBoard: (id: string, direction: -1 | 1) => void;
  deleteBoard: (id: string) => void;
  /** Move a resource from the current canvas into another canvas. */
  moveResourceToBoard: (resourceId: string, targetWorkspaceId: string, targetBoardId: string) => void;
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
  fitToContent: (ids?: string[], rightInset?: number) => void;
  focusResource: (id: string) => void;
  openResource: (input: OpenResourceInput, options?: OpenOptions) => string;
  /** Add a movable comment element, optionally attached to an existing item. */
  addComment: (options?: { at?: Point; linkedTo?: string }) => string;
  addCard: (input: CardInput) => string;
  setCardProperty: (id: string, propertyId: string, value: string, record?: boolean) => void;
  /** Apply a batch of card edits as one undo step. `source: null` clears the source. */
  applyCardEdits: (id: string, edits: {
    title?: string;
    content?: string;
    note?: string;
    color?: string;
    source?: CardSource | null;
    cardProps?: CardProperty[];
    tags?: string[];
    starred?: boolean;
  }) => void;
  addCardProperty: (id: string, name: string, type: 'text' | 'select' | 'date' | 'number') => void;
  /** Add the same property definition to cards that do not have it yet, as one undo step. */
  addSharedCardProperty: (ids: string[], name: string, type: PropertyType, options: string[]) => void;
  updateCardProperty: (id: string, propertyId: string, patch: Partial<CardProperty>) => void;
  removeCardProperty: (id: string, propertyId: string) => void;
  toggleCardStar: (id: string) => void;
  setCardTags: (id: string, tags: string[]) => void;
  /** Arrange cards into generated groups based on a card property. */
  groupByProperty: (propertyName: string, options: Array<{ value: string; color: string }>) => void;
  clearPropertyGroups: () => void;
  /** Group cards on the canvas by tag or source book. */
  groupCardsByField: (field: 'tag' | 'book', options: Array<{ value: string; color: string }>) => void;
  /** Arrange cards into labelled groups by their connector neighbourhoods. Returns the cluster count. */
  groupByConnections: (seedId?: string, withGroup?: boolean) => number;
  /** Arrange one connected cluster with a chosen layout, clear of other items. */
  arrangeCluster: (seedId: string, layout: Layout, withGroup: boolean) => number;
  /** Mapped regions: add, edit and remove. Each change is one undo step. */
  addRegion: (rect: Region['rect'], category?: string) => string;
  updateRegion: (id: string, patch: Partial<Omit<Region, 'id'>>) => void;
  removeRegion: (id: string) => void;
  /** Guided tour stops: each edit is one undo step. */
  addPresentationStop: (stop: PresentationStop) => void;
  updatePresentationStop: (id: string, patch: Partial<Omit<PresentationStop, 'id'>>) => void;
  removePresentationStop: (id: string) => void;
  movePresentationStop: (id: string, direction: number) => void;
  /** Sticky-note stacks: collapse cards dropped on one spot, fan them out on click. */
  createStack: (ids: string[]) => void;
  toggleStack: (id: string) => void;
  removeStack: (id: string) => void;
  stackOverlaps: (ids: string[]) => void;
  /** Threaded comments: add, reply, resolve and remove. */
  addCommentThread: (anchor: CommentAnchor, text: string) => string;
  /** Create an empty thread so the first message can be typed inline on the canvas. */
  createCommentThread: (anchor: CommentAnchor) => string;
  addCommentReply: (id: string, text: string) => void;
  updateCommentMessage: (id: string, messageId: string, text: string) => void;
  resolveCommentThread: (id: string, resolved: boolean) => void;
  removeCommentThread: (id: string) => void;
  /** Rename a user-named category on every region that uses it. */
  renameRegionCategory: (from: string, to: string) => void;
  /** Fold a region using its chosen mode; expand restores every saved position. */
  foldRegion: (id: string) => void;
  unfoldRegion: (id: string) => void;
  /** Add a mind-map node and its connector as one undo step. */
  addMindmapNode: (parentId: string, center: Point, title: string, color?: string) => string | null;
  /** Apply a parsed outline edit as one undo step. */
  applyOutlineChange: (change: OutlineChange) => void;
  addConnector: (input: ConnectorInput) => string | null;
  updateConnector: (id: string, patch: Partial<Omit<Connector, 'id'>>) => void;
  removeConnector: (id: string) => void;
  /** Move several windows at once (one undo step). `reconcile` lets dropped cards join or leave groups. */
  placeResources: (positions: Placement, options?: { reconcile?: boolean; record?: boolean; respectRegions?: boolean; stack?: boolean }) => void;
  closeResources: (ids: string[]) => void;
  /** Duplicate resources (including card properties) and select the copies. */
  duplicateResources: (ids: string[]) => string[];
  setCardsColor: (ids: string[], color: string) => void;
  createGroup: (ids: string[], title?: string) => string | null;
  ungroup: (groupId: string) => void;
  renameGroup: (groupId: string, title: string) => void;
  toggleGroupSection: (groupId: string) => void;
  /** Create a named group that is also a canvas section. */
  createSection: (ids: string[], title: string) => string | null;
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
  /** Per-item lock, hide and pin; each toggle is one undoable step. */
  toggleItemFlag: (id: string, flag: 'lockedByUser' | 'userHidden' | 'pinned') => void;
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
  /** Saved canvas state could not be read; writes are suspended to protect it. */
  loadFailed: boolean;
  templates: CanvasTemplate[];
  snapshots: BoardSnapshot[];
  trash: TrashEntry[];
  saveTemplate: (template: CanvasTemplate) => void;
  removeTemplate: (id: string) => void;
  saveSnapshot: (name: string) => void;
  restoreSnapshot: (id: string) => void;
  removeSnapshot: (id: string) => void;
  restoreTrash: (id: string) => void;
  removeTrash: (id: string) => void;
  emptyTrash: () => void;
  /** Replace a board's contents (used when creating from a template or importing). */
  replaceBoardContent: (id: string, resources: Resource[], connectors: Connector[], groups: Group[], regions?: Region[], presentationStops?: PresentationStop[], stacks?: CardStack[], commentThreads?: CommentThread[]) => void;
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
  commitRegions: (next: Region[], record?: boolean) => void;
  commitStops: (next: PresentationStop[]) => void;
  commitStacks: (next: CardStack[], positions?: Record<string, { x: number; y: number }>) => void;
  commitComments: (next: CommentThread[]) => void;
  recordGroupChange: (before: Group[], after: Group[]) => void;
  setViewInternal: (view: CanvasView) => void;
}

function newWorkspace(name: string, id: string = uid()): Workspace {
  return { id, name, resources: [], connectors: [], groups: [], regions: [], presentationStops: [], stacks: [], commentThreads: [], view: { ...DEFAULT_VIEW } };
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
  return value === 'pdf' || value === 'note' || value === 'image' || value === 'card' || value === 'book' || value === 'audiobook' || value === 'video' || value === 'article' || value === 'recorder' || value === 'board' || value === 'comment';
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
  const boardId = type === 'board' && typeof data.boardId === 'string' && data.boardId.trim() ? data.boardId : undefined;
  const boardWorkspaceId = type === 'board' && typeof data.boardWorkspaceId === 'string' && data.boardWorkspaceId.trim() ? data.boardWorkspaceId : undefined;
  const cardProps = type === 'card'
    ? (data.cardProps !== undefined
        ? sanitizeCardProperties(data.cardProps)
        : data.properties && typeof data.properties === 'object'
          ? legacyProperties(Object.fromEntries(
              Object.entries(data.properties as Record<string, unknown>)
                .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
                .slice(0, 40),
            ))
          : undefined)
    : undefined;
  const parsedMedia = type === 'card' ? sanitizeMediaRef(data.mediaRef) : undefined;
  const mediaRef = parsedMedia
    ? { ...parsedMedia, filePath: normalizePath(parsedMedia.filePath, (data.mediaRef as Record<string, unknown> | undefined)?.isExternal === true) }
    : undefined;
  const cardTags = type === 'card' && Array.isArray(data.tags)
    ? data.tags.filter((tag): tag is string => typeof tag === 'string' && !!tag.trim()).slice(0, 30)
    : undefined;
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
    mediaRef,
    color,
    note,
    imagePath,
    boardId,
    boardWorkspaceId,
    cardProps,
    starred: type === 'card' && data.starred === true,
    tags: cardTags,
    x: finiteOr(baseX, 80 + index * 32),
    y: finiteOr(baseY, 80 + index * 32),
    width: Math.max(min.width, finiteOr(baseW, defaults.width)),
    height: Math.max(min.height, finiteOr(baseH, defaults.height)),
    z: index + 1,
    minimized: data.minimized === true || data.state === 'minimized',
    maximized: data.maximized === true || wasFullscreen,
    isExternal: data.isExternal === true,
    mindmap: type === 'card' && data.mindmap && typeof data.mindmap === 'object'
      ? { collapsed: (data.mindmap as Record<string, unknown>).collapsed === true }
      : undefined,
    hidden: data.hidden === true,
    commentBlocks: type === 'comment' && Array.isArray(data.commentBlocks)
      ? data.commentBlocks.flatMap((block) => {
        if (!block || typeof block !== 'object') return [];
        const value = block as Record<string, unknown>;
        if (typeof value.text !== 'string') return [];
        return [{
          id: typeof value.id === 'string' && value.id ? value.id : uid(),
          text: value.text.slice(0, 4000),
          createdAt: typeof value.createdAt === 'number' && Number.isFinite(value.createdAt) ? value.createdAt : Date.now(),
        }];
      })
      : undefined,
    linkedTo: typeof data.linkedTo === 'string' && data.linkedTo ? data.linkedTo : undefined,
    linkOffset: data.linkOffset && typeof data.linkOffset === 'object'
      && typeof (data.linkOffset as Record<string, unknown>).x === 'number'
      && typeof (data.linkOffset as Record<string, unknown>).y === 'number'
      ? (data.linkOffset as { x: number; y: number }) : undefined,
    lockedByUser: data.lockedByUser === true,
    userHidden: data.userHidden === true,
    pinned: data.pinned === true,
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
  boards: Record<string, Board[]>;
  activeBoardId: string;
  boardByWorkspace: Record<string, string>;
  boardHistory: Array<{ workspaceId: string; boardId: string }>;
  templates: CanvasTemplate[];
  snapshots: BoardSnapshot[];
  trash: TrashEntry[];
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
          regions: migrateRegions(w.regions, uid),
          presentationStops: migratePresentationStops(w.presentationStops, uid),
          stacks: migrateStacks(w.stacks, uid),
          commentThreads: migrateCommentThreads(w.commentThreads, uid),
          view: migrateView(w.view ?? w.canvasView),
          icon: normalizeWorkspaceIcon(w.icon),
          color: normalizeWorkspaceColor(w.color),
          description: normalizeWorkspaceDescription(w.description),
          archived: w.archived === true,
          archivedAt: typeof w.archivedAt === 'number' && Number.isFinite(w.archivedAt) ? w.archivedAt : undefined,
        };
      });
  } else if (Array.isArray(data.resources)) {
    workspaces = [{ id: 'default', name: 'Default Workspace', resources: migrateResources(data.resources), connectors: [], groups: [], regions: [], presentationStops: [], stacks: [], commentThreads: [], view: migrateView(data.view) }];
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
  const boards: Record<string, Board[]> = {};
  for (const workspace of workspaces) {
    const saved = isObject(data.boards) ? data.boards[workspace.id] : undefined;
    const normalized = Array.isArray(saved)
      ? saved.map((rawBoard, index) => normalizeBoard(rawBoard, workspace, index)).filter((board): board is Board => !!board)
      : [];
    boards[workspace.id] = normalized.length > 0
      ? normalized
      : [{ id: 'main', name: 'Main canvas', resources: workspace.resources, connectors: workspace.connectors, groups: workspace.groups, regions: workspace.regions, presentationStops: workspace.presentationStops, stacks: workspace.stacks, commentThreads: workspace.commentThreads, view: workspace.view }];
  }
  const savedActive = typeof data.activeBoardId === 'string' ? data.activeBoardId : 'main';
  const activeBoardId = (boards[activeWorkspaceId] ?? []).some((board) => board.id === savedActive) ? savedActive : 'main';
  // When saved boards exist, load the active board into the workspace's live
  // canvas fields so all existing code keeps working unchanged.
  const activeBoard = boards[activeWorkspaceId]?.find((board) => board.id === activeBoardId);
  if (activeBoard) {
    const workspaceIndex = workspaces.findIndex((workspace) => workspace.id === activeWorkspaceId);
    if (workspaceIndex >= 0) {
      workspaces[workspaceIndex] = {
        ...workspaces[workspaceIndex],
        resources: activeBoard.resources,
        connectors: activeBoard.connectors,
        groups: activeBoard.groups,
        regions: activeBoard.regions,
        presentationStops: activeBoard.presentationStops,
        stacks: activeBoard.stacks,
        commentThreads: activeBoard.commentThreads,
        view: activeBoard.view,
      };
    }
  }
  const boardHistory = Array.isArray(data.boardHistory)
    ? data.boardHistory
        .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
        .filter((entry) => typeof entry.workspaceId === 'string' && typeof entry.boardId === 'string')
        .slice(-30)
        .map((entry) => ({ workspaceId: entry.workspaceId as string, boardId: entry.boardId as string }))
    : [];
  const boardByWorkspace: Record<string, string> = isObject(data.boardByWorkspace)
    ? (Object.fromEntries(Object.entries(data.boardByWorkspace).filter(([, id]) => typeof id === 'string')) as Record<string, string>)
    : {};
  return {
    workspaces, activeWorkspaceId, boards, activeBoardId, boardByWorkspace, boardHistory,
    templates: sanitizeTemplates(data.templates),
    snapshots: sanitizeSnapshots(data.snapshots),
    trash: sanitizeTrash(data.trash),
    pdfViews: migratePdfViews(data.pdfViews, normalizeViewPath),
    bookViews: migrateBookViews(data.bookViews, normalizeViewPath),
    activity,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function normalizeBoard(raw: unknown, workspace: Workspace, index: number): Board | null {
  if (!isObject(raw)) return null;
  const resources = migrateResources(raw.resources);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `board-${index}`,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : `Canvas ${index + 1}`,
    resources,
    connectors: migrateConnectors(raw.connectors, new Set(resources.map((r) => r.id)), uid),
    groups: migrateGroups(raw.groups, new Set(resources.map((r) => r.id)), uid),
    regions: migrateRegions(raw.regions, uid),
    presentationStops: migratePresentationStops(raw.presentationStops, uid),
    stacks: migrateStacks(raw.stacks, uid),
    commentThreads: migrateCommentThreads(raw.commentThreads, uid),
    view: migrateView(raw.view ?? workspace.view),
  };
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

/** Windows that stay visible regardless of the soft filter (maximized or in focus). */
function forcedFilterMatches(workspace: Workspace): Set<string> {
  const ids = new Set<string>();
  const maximized = workspace.resources.find((resource) => resource.maximized);
  if (maximized) ids.add(maximized.id);
  const focused = useFocus.getState().focusedId;
  if (focused && workspace.resources.some((resource) => resource.id === focused)) ids.add(focused);
  return ids;
}

type FilterState = Pick<CanvasStore, 'workspaces' | 'activeWorkspaceId' | 'filter'>;

/** Ids that survive the current soft filter. Shared by selection, minimap and search jumps. */
export function filterMatchSet(state: FilterState): Set<string> {
  const workspace = activeWorkspace(state);
  return matchingIds(workspace.resources, state.filter, forcedFilterMatches(workspace));
}

/** Ids dimmed or hidden by the soft filter. Empty when no filter is active. */
export function softHiddenIds(state: FilterState): Set<string> {
  if (!isFilterActive(state.filter)) return new Set();
  const workspace = activeWorkspace(state);
  const forced = forcedFilterMatches(workspace);
  return new Set(workspace.resources.filter((resource) => !forced.has(resource.id) && !matchesFilter(resource, state.filter)).map((resource) => resource.id));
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
  boards: Record<string, Board[]>;
  activeBoardId: string;
  boardByWorkspace: Record<string, string>;
  boardHistory: Array<{ workspaceId: string; boardId: string }>;
  templates: CanvasTemplate[];
  snapshots: BoardSnapshot[];
  trash: TrashEntry[];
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
    filter: emptyCanvasFilter(),
    filterOpen: false,
    connectorKindFilter: null,
    boardView: 'canvas',
    boardTableSort: { key: 'canvas', direction: 'asc' },
    regionTool: false,
    regionDrawCategory: '',
    canvasSearchOpen: false,
    canvasSearchMatches: [],
    commentTool: false,
    presentation: { open: false, index: 0 },
    setLocked: (locked) => set({ locked }),
    setMinimapCollapsed: (minimapCollapsed) => set({ minimapCollapsed }),
    setViewport: (size) =>
      set((state) => {
        const current = state.viewport;
        if (current.width === size.width && current.height === size.height) return {};
        return { viewport: size };
      }),
    setFilter: (patch) =>
      set((state) => {
        const filter = { ...state.filter, ...patch };
        // Never leave a hidden item selected: align, group and delete must not
        // act on something the user cannot see.
        const matches = filterMatchSet({ ...state, filter });
        const selectedIds = state.selectedIds.filter((id) => matches.has(id));
        const selectedId = selectedIds.includes(state.selectedId ?? '') ? state.selectedId : (selectedIds[selectedIds.length - 1] ?? null);
        return { filter, selectedIds, selectedId };
      }),
    // Clearing values keeps the bar open so the next filter is one step away.
    clearFilter: () => set({ filter: emptyCanvasFilter() }),
    setFilterOpen: (filterOpen) => set({ filterOpen }),
    setConnectorKindFilter: (connectorKindFilter) => set({ connectorKindFilter }),
    setBoardView: (boardView) => set({ boardView }),
    setBoardTableSort: (boardTableSort) => set({ boardTableSort }),
    setRegionTool: (regionTool) => set({ regionTool }),
    setRegionDrawCategory: (regionDrawCategory) => set({ regionDrawCategory }),
    setCanvasSearchOpen: (canvasSearchOpen) => set({ canvasSearchOpen }),
    setCanvasSearchMatches: (canvasSearchMatches) => set({ canvasSearchMatches }),
    setCommentTool: (commentTool) => set({ commentTool }),
    setPresentation: (presentation) => set({ presentation }),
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
      const state = get();
      const hidden = hiddenIds(workspace.groups, new Set(workspace.resources.map((r) => r.id)));
      const dimmed = softHiddenIds(state);
      const ids = workspace.resources.filter((r) => r.type === 'card' && !r.minimized && !hidden.has(r.id) && !dimmed.has(r.id)).map((r) => r.id);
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
      const surviving = new Set(previous.map((resource) => resource.id));
      updateActive((w) => ({
        ...w,
        resources: previous,
        connectors: (change.connectorsBefore ?? w.connectors).filter((c) => surviving.has(c.from) && surviving.has(c.to)),
        groups: change.groupsBefore ?? w.groups,
        regions: change.regionsBefore ?? w.regions,
        presentationStops: change.stopsBefore ?? w.presentationStops,
        stacks: change.stacksBefore ?? w.stacks,
        commentThreads: change.commentsBefore ?? w.commentThreads,
      }));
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
      const surviving = new Set(next.map((resource) => resource.id));
      updateActive((w) => ({
        ...w,
        resources: next,
        connectors: (change.connectorsAfter ?? w.connectors).filter((c) => surviving.has(c.from) && surviving.has(c.to)),
        groups: change.groupsAfter ?? w.groups,
        regions: change.regionsAfter ?? w.regions,
        presentationStops: change.stopsAfter ?? w.presentationStops,
        stacks: change.stacksAfter ?? w.stacks,
        commentThreads: change.commentsAfter ?? w.commentThreads,
      }));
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

function createWorkspacesSlice({ set, get, active, updateActive, commitResources, commitRegions, commitStops, commitStacks, commitComments, recordGroupChange, setViewInternal }: SliceContext): WorkspacesSlice {
  const snapshotBoards = (state: CanvasStore): Record<string, Board[]> => {
    const workspaceId = state.activeWorkspaceId;
    const workspace = activeWorkspace(state);
    const list = state.boards[workspaceId] ?? [];
    return {
      ...state.boards,
      [workspaceId]: list.map((board) =>
        board.id === state.activeBoardId
          ? {
              ...board,
              resources: workspace.resources,
              connectors: workspace.connectors,
              groups: workspace.groups,
              regions: workspace.regions,
              presentationStops: workspace.presentationStops,
              stacks: workspace.stacks,
              commentThreads: workspace.commentThreads,
              view: workspace.view,
            }
          : board,
      ),
    };
  };

  const applyBoard = (board: Board) =>
    updateActive((workspace) => ({
      ...workspace,
      resources: board.resources,
      connectors: board.connectors,
      groups: board.groups,
      regions: board.regions,
      presentationStops: board.presentationStops,
      stacks: board.stacks,
      commentThreads: board.commentThreads,
      view: board.view,
    }));

  return {
    workspaces: [newWorkspace('Default Workspace', 'default')],
    activeWorkspaceId: 'default',
    boards: {
      default: [{ id: 'main', name: 'Main canvas', resources: [], connectors: [], groups: [], regions: [], presentationStops: [], stacks: [], commentThreads: [], view: { ...DEFAULT_VIEW } }],
    },
    activeBoardId: 'main',
    boardByWorkspace: {},
    boardHistory: [],

    createBoard: (name) => {
      const state = get();
      const workspaceId = state.activeWorkspaceId;
      const boards = snapshotBoards(state);
      const id = uid();
      const board: Board = {
        id,
        name: name.trim().slice(0, 80) || 'Untitled canvas',
        resources: [], connectors: [], groups: [], regions: [], presentationStops: [], stacks: [], commentThreads: [], view: { ...DEFAULT_VIEW },
      };
      const list = [...(boards[workspaceId] ?? []), board];
      // Keep the workspace's icon/colour/description — only its canvas content is replaced.
      const empty: Workspace = {
        ...activeWorkspace(state),
        resources: [], connectors: [], groups: [], regions: [], presentationStops: [], stacks: [], commentThreads: [], view: { ...DEFAULT_VIEW },
      };
      set({
        boards: { ...boards, [workspaceId]: list },
        activeBoardId: id,
        boardByWorkspace: { ...state.boardByWorkspace, [workspaceId]: id },
        workspaces: state.workspaces.map((workspace) =>
          workspace.id === workspaceId ? { ...empty } : workspace,
        ),
        past: [], future: [], selectedId: null, selectedConnectorId: null, ...CLEARED_FILTER,
      });
      get().recordActivity('Created a canvas', []);
      return id;
    },
    renameBoard: (id, name) => {
      const trimmed = name.trim().slice(0, 80);
      if (!trimmed) return;
      const state = get();
      const workspaceId = state.activeWorkspaceId;
      set({
        boards: {
          ...state.boards,
          [workspaceId]: (state.boards[workspaceId] ?? []).map((board) =>
            board.id === id ? { ...board, name: trimmed } : board,
          ),
        },
      });
    },
    switchBoard: (id, targetWorkspaceId) => {
      const state = get();
      const workspaceId = targetWorkspaceId ?? state.activeWorkspaceId;
      if (workspaceId !== state.activeWorkspaceId) {
        // Cross-workspace navigation reuses workspace switching, which loads
        // that workspace's active board. Select the board afterwards.
        get().switchWorkspace(workspaceId);
        const current = get();
        const list = current.boards[workspaceId] ?? [];
        if (list.some((board) => board.id === id) && id !== current.activeBoardId) {
          get().switchBoard(id);
        }
        return;
      }
      const boards = snapshotBoards(state);
      const list = boards[workspaceId] ?? [];
      const target = list.find((board) => board.id === id);
      if (!target || id === state.activeBoardId) return;
      applyBoard(target);
      set({
        boards,
        activeBoardId: id,
        boardByWorkspace: { ...state.boardByWorkspace, [workspaceId]: id },
        boardHistory: [
          ...state.boardHistory.slice(-29),
          { workspaceId: state.activeWorkspaceId, boardId: state.activeBoardId },
        ],
        past: [], future: [], selectedId: null, selectedConnectorId: null, ...CLEARED_FILTER,
      });
    },
    goBackBoard: () => {
      const state = get();
      const previous = state.boardHistory[state.boardHistory.length - 1];
      if (!previous) return;
      set({ boardHistory: state.boardHistory.slice(0, -1) });
      if (previous.workspaceId !== state.activeWorkspaceId) {
        get().switchWorkspace(previous.workspaceId);
      }
      const current = get();
      const list = current.boards[previous.workspaceId] ?? [];
      if (list.some((board) => board.id === previous.boardId) && current.activeBoardId !== previous.boardId) {
        get().switchBoard(previous.boardId);
      }
    },
    moveBoard: (id, direction) => {
      const state = get();
      const workspaceId = state.activeWorkspaceId;
      const boards = snapshotBoards(state);
      const list = [...(boards[workspaceId] ?? [])];
      const index = list.findIndex((board) => board.id === id);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= list.length) return;
      [list[index], list[nextIndex]] = [list[nextIndex], list[index]];
      set({ boards: { ...boards, [workspaceId]: list } });
    },
    moveResourceToBoard: (resourceId, targetWorkspaceId, targetBoardId) => {
      const state = get();
      const sourceId = state.activeWorkspaceId;
      if (state.activeBoardId === targetBoardId && sourceId === targetWorkspaceId) return;
      const resource = activeWorkspace(state).resources.find((item) => item.id === resourceId);
      if (!resource) return;
      const boards = snapshotBoards(state);
      const moved = {
        ...resource,
        x: resource.x - activeWorkspace(state).view.x,
        y: resource.y - activeWorkspace(state).view.y,
        maximized: false,
      };
      const targetList = boards[targetWorkspaceId] ?? [];
      const nextTargets = targetList.map((board) =>
        board.id === targetBoardId
          ? { ...board, resources: [...board.resources, moved] }
          : board,
      );
      const nextBoards = {
        ...boards,
        [targetWorkspaceId]: nextTargets,
        [sourceId]: (boards[sourceId] ?? []).map((board) =>
          board.id === state.activeBoardId
            ? {
                ...board,
                resources: board.resources.filter((item) => item.id !== resourceId),
                connectors: board.connectors.filter((c) => c.from !== resourceId && c.to !== resourceId),
              }
            : board,
        ),
      };
      const workspaces = state.workspaces.map((workspace) =>
        workspace.id === sourceId
          ? { ...workspace, resources: workspace.resources.filter((item) => item.id !== resourceId) }
          : workspace,
      );
      set({
        workspaces,
        boards: nextBoards,
        past: [], future: [], selectedId: null, selectedConnectorId: null, ...CLEARED_FILTER,
      });
      get().recordActivity('Moved an item to another canvas', [resourceId]);
    },
    deleteBoard: (id) => {
      const state = get();
      const workspaceId = state.activeWorkspaceId;
      const boards = snapshotBoards(state);
      const list = boards[workspaceId] ?? [];
      if (list.length <= 1) return;
      const remaining = list.filter((board) => board.id !== id);
      const deleted = list.find((board) => board.id === id);
      if (deleted) {
        const entry: TrashEntry = {
          id: uid(), kind: 'board', name: deleted.name, workspaceId,
          at: Date.now(), data: deleted,
        };
        set((current) => ({ trash: [entry, ...current.trash].slice(0, 40) }));
      }
      // Remove links pointing at the deleted canvas so they cannot go stale.
      const workspaces = get().workspaces.map((workspace) => ({
        ...workspace,
        resources: workspace.resources.filter(
          (resource) => !(resource.type === 'board' && resource.boardId === id
            && (resource.boardWorkspaceId ?? workspaceId) === workspaceId),
        ),
      }));
      set({
        workspaces,
        boards: { ...boards, [workspaceId]: remaining },
        activeBoardId: state.activeBoardId === id ? remaining[0].id : state.activeBoardId,
        boardByWorkspace: state.activeBoardId === id
          ? { ...state.boardByWorkspace, [workspaceId]: remaining[0].id }
          : state.boardByWorkspace,
        past: [], future: [], selectedId: null,
      });
      if (state.activeBoardId === id) applyBoard(remaining[0]);
    },

    hydrate: async () => {
      if (get().hydrated) return;
      let migrated = migrateCanvasState(null);
      let loadFailed = false;
      try {
        migrated = migrateCanvasState(await loadCanvasState());
      } catch (error) {
        loadFailed = true;
        toast.error('Canvas layout could not be read', 'Changes will not be saved until restart. A copy of the unreadable file was kept.');
        console.warn('Canvas state load failed:', error);
      }
      set({ ...migrated, hydrated: true, loadFailed, past: [], future: [], selectedId: null, selectedConnectorId: null });
      setCurrentWorkspace(migrated.activeWorkspaceId);
    },

    switchWorkspace: (id) => {
      const state = get();
      if (id === state.activeWorkspaceId || !state.workspaces.some((w) => w.id === id && !w.archived)) return;
      const boards = snapshotBoards(state);
      const list = boards[id] ?? [];
      const preferred = state.boardByWorkspace[id] ?? state.activeBoardId;
      const board = list.find((entry) => entry.id === preferred) ?? list[0];
      set({
        boards,
        workspaces: state.workspaces.map((workspace) =>
          board && workspace.id === id
            ? { ...workspace, resources: board.resources, connectors: board.connectors, groups: board.groups, regions: board.regions, presentationStops: board.presentationStops, stacks: board.stacks, commentThreads: board.commentThreads, view: board.view }
            : workspace,
        ),
        activeWorkspaceId: id,
        activeBoardId: board?.id ?? 'main',
        selectedId: null, selectedConnectorId: null, past: [], future: [], ...CLEARED_FILTER, boardView: 'canvas', boardTableSort: { key: 'canvas', direction: 'asc' },
      });
      setCurrentWorkspace(id);
    },
    createWorkspace: (name) => {
      const state = get();
      const boards = snapshotBoards(state);
      const workspace = newWorkspace(name.trim().slice(0, 80) || 'Untitled Workspace');
      set({
        workspaces: [...state.workspaces, workspace],
        boards: {
          ...boards,
          [workspace.id]: [{ id: 'main', name: 'Main canvas', resources: [], connectors: [], groups: [], regions: [], presentationStops: [], stacks: [], commentThreads: [], view: { ...DEFAULT_VIEW } }],
        },
        activeWorkspaceId: workspace.id,
        activeBoardId: 'main',
        selectedId: null,
        selectedConnectorId: null,
        past: [],
        future: [],
        ...CLEARED_FILTER,
        boardView: 'canvas',
        boardTableSort: { key: 'canvas', direction: 'asc' },
      });
      setCurrentWorkspace(workspace.id);
    },
    renameWorkspace: (id, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      set((state) => ({ workspaces: state.workspaces.map((w) => (w.id === id ? { ...w, name: trimmed.slice(0, 80) } : w)) }));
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
      const boards = { ...get().boards };
      const workspace = workspaces.find((w) => w.id === id);
      if (workspace) {
        const entry: TrashEntry = {
          id: uid(), kind: 'workspace', name: workspace.name, workspaceId: id,
          at: Date.now(), data: { workspace, boards: boards[id] ?? [] },
        };
        set((current) => ({ trash: [entry, ...current.trash].slice(0, 40) }));
      }
      delete boards[id];
      const nextActive = activeWorkspaceId === id
        ? (remaining.find((workspace) => !workspace.archived)?.id ?? remaining[0].id)
        : activeWorkspaceId;
      set({
        workspaces: remaining,
        boards,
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
    fitToContent: (ids, rightInset = 0) => {
      const { viewport } = get();
      const usableWidth = Math.max(200, viewport.width - rightInset);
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
        Math.min((usableWidth - padding * 2) / width, (viewport.height - padding * 2) / height, 1),
        ZOOM_MIN,
        ZOOM_MAX,
      );
      setViewInternal({
        x: usableWidth / 2 - (minX + width / 2) * zoom,
        y: viewport.height / 2 - (minY + height / 2) * zoom,
        zoom,
      });
    },
    focusResource: (id) => {
      const resources = active().resources;
      const resource = resources.find((r) => r.id === id);
      if (!resource) return;
      if (resource.userHidden) {
        commitResources(resources.map((r) => (r.id === id ? { ...r, userHidden: false } : r)), false);
      }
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
        note: input.note,
        articleUrl: input.articleUrl,
        articleHighlights: input.articleHighlights,
        tracks: input.tracks,
        boardId: input.boardId,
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
    addComment: (options) => {
      const target = options?.linkedTo ? active().resources.find((resource) => resource.id === options.linkedTo) : undefined;
      if (options?.linkedTo && !target) return '';
      const opts: OpenOptions = target ? { near: target.id } : { at: options?.at };
      const id = get().openResource({ type: 'comment', title: 'Comment' }, opts);
      const created = active().resources.find((resource) => resource.id === id);
      get().updateResource(id, {
        commentBlocks: [{ id: uid(), text: '', createdAt: Date.now() }],
        linkedTo: target?.id,
        linkOffset: target && created ? { x: created.x - target.x, y: created.y - target.y } : undefined,
      }, false);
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
    groupByProperty: (propertyName, options) => {
      const state = get();
      const workspace = active();
      const cards = workspace.resources.filter((resource) => resource.type === 'card' && !resource.minimized);
      const buckets = new Map<string, string[]>();
      for (const option of options) buckets.set(option.value, []);
      buckets.set('', []);
      for (const card of cards) {
        const value = card.cardProps?.find((property) => property.name === propertyName)?.value ?? '';
        const key = buckets.has(value) ? value : '';
        buckets.get(key)!.push(card.id);
      }
      const groups: Group[] = [...options, { value: '', color: '#6B7280' }].map((option) => ({
        id: uid(),
        title: option.value || `No ${propertyName}`,
        color: option.color,
        members: buckets.get(option.value) ?? [],
        collapsed: false,
        sourceProperty: propertyName,
        sourceValue: option.value,
      })).filter((group) => group.members.length > 0);
      updateActive((current) => ({
        ...current,
        groups: [...current.groups.filter((group) => !group.sourceProperty), ...groups],
      }));
      const positions: Record<string, { x: number; y: number }> = {};
      const origin = active().view;
      groups.forEach((group, column) => {
        group.members.forEach((id, row) => {
          positions[id] = {
            x: Math.round(origin.x + 80 + column * 380),
            y: Math.round(origin.y + 80 + row * 240),
          };
        });
      });
      if (Object.keys(positions).length > 0) get().placeResources(positions, { reconcile: false });
    },
    groupCardsByField: (field, options) => {
      const state = get();
      const cards = active().resources.filter((resource) => resource.type === 'card' && !resource.minimized);
      const buckets = new Map<string, string[]>();
      for (const option of options) buckets.set(option.value, []);
      buckets.set('', []);
      for (const card of cards) {
        const value = field === 'tag'
          ? card.tags?.[0] ?? ''
          : card.source?.title ?? (card.filePath ? card.filePath.split(/[\\/]/).pop() ?? '' : '');
        const key = buckets.has(value) ? value : '';
        buckets.get(key)!.push(card.id);
      }
      const groups: Group[] = [...options, { value: '', color: '#6B7280' }].map((option) => ({
        id: uid(),
        title: option.value || (field === 'tag' ? 'Untagged' : 'No source'),
        color: option.color,
        members: buckets.get(option.value) ?? [],
        collapsed: false,
        sourceProperty: `__${field}`,
        sourceValue: option.value,
      })).filter((group) => group.members.length > 0);
      updateActive((current) => ({
        ...current,
        groups: [...current.groups.filter((group) => !group.sourceProperty), ...groups],
      }));
      const positions: Record<string, { x: number; y: number }> = {};
      const view = active().view;
      groups.forEach((group, column) => group.members.forEach((id, row) => {
        positions[id] = { x: Math.round(view.x + 80 + column * 380), y: Math.round(view.y + 80 + row * 240) };
      }));
      if (Object.keys(positions).length > 0) get().placeResources(positions, { reconcile: false });
    },
    groupByConnections: (seedId, withGroup = true) => {
      const workspace = active();
      const hidden = hiddenResourceIds(workspace);
      const ids = workspace.resources
        .filter((resource) => !resource.minimized && !resource.lockedByUser && !hidden.has(resource.id))
        .map((resource) => resource.id);
      if (ids.length === 0) return 0;
      const allowed = new Set(ids);
      const edges = workspace.connectors
        .filter((connector) => allowed.has(connector.from) && allowed.has(connector.to))
        .map((connector) => ({ from: connector.from, to: connector.to }));
      const allClusters = connectedClusters(ids, edges);
      const clusters = seedId ? allClusters.filter((members) => members.includes(seedId)) : allClusters;
      if (clusters.length === 0) return 0;
      const groups: Group[] = clusters.map((members, index) => ({
        id: uid(),
        title: seedId ? 'Connected group' : (members.length > 1 ? `Cluster ${index + 1}` : 'On its own'),
        color: CARD_COLORS[index % CARD_COLORS.length],
        members,
        collapsed: false,
        sourceProperty: '__connections',
        sourceValue: String(index),
      }));
      if (withGroup) {
        // Generated layouts replace one another, just like group-by-property/tag.
        const beforeGroups = workspace.groups;
        updateActive((current) => ({
          ...current,
          groups: [
            ...current.groups.filter((group) => seedId ? group.sourceProperty !== '__connections' : !group.sourceProperty),
            ...groups,
          ],
        }));
        recordGroupChange(beforeGroups, active().groups);
      }
      const positions = clusterPositions(clusters, active().view);
      get().placeResources(positions, { reconcile: false });
      get().recordActivity(seedId
        ? `${withGroup ? 'Grouped and arranged' : 'Arranged'} ${clusters[0].length} connected items`
        : `Clustered ${clusters.length} connected group${clusters.length === 1 ? '' : 's'}`, seedId ? clusters[0] : ids);
      return clusters.length;
    },
    arrangeCluster: (seedId, layout, withGroup) => {
      const workspace = active();
      const hidden = hiddenResourceIds(workspace);
      const candidates = workspace.resources.filter((resource) =>
        !resource.minimized && !resource.lockedByUser && !hidden.has(resource.id));
      const allowed = new Set(candidates.map((resource) => resource.id));
      if (!allowed.has(seedId)) return 0;
      const edges = workspace.connectors
        .filter((connector) => allowed.has(connector.from) && allowed.has(connector.to))
        .map((connector) => ({ from: connector.from, to: connector.to }));
      const cluster = connectedClusters([...allowed], edges).find((members) => members.includes(seedId));
      if (!cluster || cluster.length < 2) return 0;
      const members = new Set(cluster);
      const items = candidates.filter((resource) => members.has(resource.id)).map((resource) => ({
        id: resource.id, x: resource.x, y: resource.y, width: resource.width, height: resource.height,
        title: resource.title, color: resource.color, source: resource.source?.title, page: resource.source?.page,
      }));
      const others = candidates.filter((resource) => !members.has(resource.id)).map((resource) => ({
        x: resource.x, y: resource.y, width: resource.width, height: resource.height,
      }));
      let plan = planLayout(items, { layout, order: 'position', spacing: 'normal' });
      plan = clearOfOthers(plan, items, others);

      if (withGroup) {
        const beforeGroups = workspace.groups;
        const groups = [{
          id: uid(), title: 'Connected group', color: CARD_COLORS[0], members: cluster,
          collapsed: false, sourceProperty: '__connections', sourceValue: '0',
        }];
        updateActive((current) => ({
          ...current,
          groups: [...current.groups.filter((group) => group.sourceProperty !== '__connections'), ...groups],
        }));
        recordGroupChange(beforeGroups, active().groups);
      }
      get().placeResources(plan, { reconcile: false });
      get().recordActivity(`${withGroup ? 'Grouped and arranged' : 'Arranged'} ${cluster.length} connected items as ${layout}`, cluster);
      return cluster.length;
    },
    addRegion: (rect, category) => {
      const id = uid();
      const region: Region = {
        id,
        title: `Region ${active().regions.length + 1}`,
        ...(category ? { category, color: categoryColor(category) } : {}),
        rect: {
          x: Math.round(rect.x), y: Math.round(rect.y),
          width: Math.max(80, Math.round(rect.width)), height: Math.max(80, Math.round(rect.height)),
        },
        contain: true,
        autoGrow: false,
        folded: false,
        foldMode: 'chip',
      };
      commitRegions([...active().regions, region]);
      get().recordActivity('Mapped a canvas region', []);
      return id;
    },
    updateRegion: (id, patch) => {
      const regions = active().regions;
      if (!regions.some((region) => region.id === id)) return;
      commitRegions(regions.map((region) => (region.id === id ? { ...region, ...patch, id } : region)));
    },
    removeRegion: (id) => {
      const regions = active().regions;
      if (!regions.some((region) => region.id === id)) return;
      commitRegions(regions.filter((region) => region.id !== id));
    },
    renameRegionCategory: (from, to) => {
      const regions = active().regions;
      const name = to.trim().slice(0, 60);
      if (!name || !regions.some((region) => region.category === from)) return;
      const color = categoryColor(name);
      commitRegions(regions.map((region) => region.category === from ? { ...region, category: name, color } : region));
    },
    foldRegion: (id) => {
      const workspace = active();
      const region = workspace.regions.find((item) => item.id === id);
      if (!region || region.folded) return;
      const hidden = hiddenResourceIds(workspace);
      const boxes = workspace.resources
        .filter((resource) => !resource.minimized && !resource.lockedByUser && !hidden.has(resource.id))
        .map((resource) => ({ id: resource.id, x: resource.x, y: resource.y, width: resource.width, height: resource.height }));
      const members = new Set(itemsInRegion(region, boxes));
      const others = boxes.filter((box) => !members.has(box.id));
      const plan = region.foldMode === 'paper'
        ? planPaperFold(region, boxes, others, workspace.regions)
        : region.foldMode === 'reclaim'
          ? planSmartReclaim(region, others, workspace.regions)
          : { moves: {} };
      const moves: Record<string, { x: number; y: number }> = {};
      for (const [itemId] of Object.entries(plan.moves)) {
        const original = workspace.resources.find((resource) => resource.id === itemId);
        if (original) moves[itemId] = { x: original.x, y: original.y };
      }
      const nextResources = workspace.resources.map((resource) => {
        const target = plan.moves[resource.id];
        return target ? { ...resource, x: target.x, y: target.y } : resource;
      });
      const nextRegions = workspace.regions.map((item) => item.id === id
        ? { ...item, folded: true, foldSnapshot: { mode: item.foldMode, axis: plan.axis, moves, members: [...members] } }
        : item);
      const change = withHistory(
        resourcePatches(workspace.resources, nextResources),
        workspace.connectors, workspace.connectors,
        workspace.groups, workspace.groups,
        workspace.regions, nextRegions,
      );
      set((state) => ({
        workspaces: state.workspaces.map((w) => w.id === state.activeWorkspaceId ? { ...w, resources: nextResources, regions: nextRegions } : w),
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
        future: [],
      }));
    },
    unfoldRegion: (id) => {
      const workspace = active();
      const region = workspace.regions.find((item) => item.id === id);
      if (!region || !region.folded) return;
      const moves = region.foldSnapshot?.moves ?? {};
      const nextResources = workspace.resources.map((resource) => {
        const original = moves[resource.id];
        return original ? { ...resource, ...original } : resource;
      });
      const nextRegions = workspace.regions.map((item) => item.id === id
        ? { ...item, folded: false, foldSnapshot: undefined }
        : item);
      const change = withHistory(
        resourcePatches(workspace.resources, nextResources),
        workspace.connectors, workspace.connectors,
        workspace.groups, workspace.groups,
        workspace.regions, nextRegions,
      );
      set((state) => ({
        workspaces: state.workspaces.map((w) => w.id === state.activeWorkspaceId ? { ...w, resources: nextResources, regions: nextRegions } : w),
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
        future: [],
      }));
    },
    addPresentationStop: (stop) => {
      commitStops([...active().presentationStops, stop]);
    },
    updatePresentationStop: (id, patch) => {
      const stops = active().presentationStops;
      if (!stops.some((stop) => stop.id === id)) return;
      commitStops(stops.map((stop) => (stop.id === id ? { ...stop, ...patch, id } : stop)));
    },
    removePresentationStop: (id) => {
      const stops = active().presentationStops;
      if (!stops.some((stop) => stop.id === id)) return;
      commitStops(stops.filter((stop) => stop.id !== id));
    },
    movePresentationStop: (id, direction) => {
      const stops = [...active().presentationStops];
      const index = stops.findIndex((stop) => stop.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= stops.length) return;
      [stops[index], stops[target]] = [stops[target], stops[index]];
      commitStops(stops);
    },
    createStack: (ids) => {
      const workspace = active();
      const wanted = new Set(ids);
      const cards = workspace.resources.filter((resource) =>
        resource.type === 'card' && wanted.has(resource.id) && !resource.minimized && !resource.lockedByUser);
      if (cards.length < 2) return;
      const anchor = { x: cards[0].x, y: cards[0].y };
      const saved: CardStack['saved'] = {};
      const positions: Record<string, { x: number; y: number }> = {};
      for (const card of cards) {
        saved[card.id] = { x: card.x, y: card.y };
        positions[card.id] = anchor;
      }
      const stack: CardStack = { id: uid(), members: cards.map((card) => card.id), collapsed: true, anchor, saved };
      commitStacks([...workspace.stacks, stack], positions);
    },
    toggleStack: (id) => {
      const workspace = active();
      const stack = workspace.stacks.find((item) => item.id === id);
      if (!stack) return;
      const byId = new Map(workspace.resources.map((resource) => [resource.id, resource]));
      const members = stack.members.map((memberId) => byId.get(memberId)).filter((resource): resource is NonNullable<typeof resource> => !!resource);
      if (stack.collapsed) {
        const positions = fanPositions(members, stack.anchor, workspace.resources.filter((resource) => !stack.members.includes(resource.id)));
        commitStacks(workspace.stacks.map((item) => (item.id === id ? { ...item, collapsed: false, saved: { ...item.saved, ...Object.fromEntries(Object.entries(positions).map(([key, value]) => [key, value])) } } : item)), positions);
      } else {
        const positions: Record<string, { x: number; y: number }> = {};
        for (const member of members) positions[member.id] = stack.saved[member.id] ?? stack.anchor;
        commitStacks(workspace.stacks.map((item) => (item.id === id ? { ...item, collapsed: true } : item)), positions);
      }
    },
    removeStack: (id) => {
      const workspace = active();
      if (!workspace.stacks.some((stack) => stack.id === id)) return;
      const stack = workspace.stacks.find((item) => item.id === id)!;
      const positions: Record<string, { x: number; y: number }> = {};
      if (stack.collapsed) for (const member of stack.members) positions[member] = stack.saved[member] ?? stack.anchor;
      commitStacks(workspace.stacks.filter((item) => item.id !== id), positions);
    },
    stackOverlaps: (ids) => {
      const workspace = active();
      if (workspace.stacks.length > 0 || ids.length === 0) return;
      const boxes = workspace.resources
        .filter((resource) => resource.type === 'card' && !resource.minimized && !resource.lockedByUser)
        .map((resource) => ({ id: resource.id, x: resource.x, y: resource.y, width: resource.width, height: resource.height }));
      const clusters = overlapClusters(boxes, ids);
      if (clusters.length === 0) return;
      const wanted = new Set(ids);
      const stack = clusters[0].filter((id) => wanted.has(id) || ids.length === 0);
      if (stack.length < 2) return;
      const anchorBox = boxes.find((box) => box.id === stack[0])!;
      const anchor = { x: anchorBox.x, y: anchorBox.y };
      const saved: CardStack['saved'] = {};
      const positions: Record<string, { x: number; y: number }> = {};
      for (const id of stack) {
        const box = boxes.find((item) => item.id === id)!;
        saved[id] = { x: box.x, y: box.y };
        positions[id] = anchor;
      }
      commitStacks([...workspace.stacks, { id: uid(), members: stack, collapsed: true, anchor, saved }], positions);
    },
    addCommentThread: (anchor, text) => {
      const workspace = active();
      const cards = workspace.resources.map((resource) => ({ id: resource.id, title: resource.title }));
      const id = uid();
      const thread: CommentThread = {
        id,
        anchor,
        resolved: false,
        createdAt: Date.now(),
        messages: [{ id: uid(), text: text.trim().slice(0, 4000), createdAt: Date.now(), mentions: extractMentions(text, cards) }],
      };
      commitComments([...workspace.commentThreads, thread]);
      return id;
    },
    createCommentThread: (anchor) => {
      const workspace = active();
      const id = uid();
      commitComments([...workspace.commentThreads, { id, anchor, resolved: false, createdAt: Date.now(), messages: [] }]);
      return id;
    },
    updateCommentMessage: (id, messageId, text) => {
      const threads = active().commentThreads;
      const thread = threads.find((item) => item.id === id);
      if (!thread || !text.trim()) return;
      const cards = active().resources.map((resource) => ({ id: resource.id, title: resource.title }));
      commitComments(threads.map((item) => (item.id === id
        ? { ...item, messages: item.messages.map((message) => (message.id === messageId ? { ...message, text: text.trim().slice(0, 4000), mentions: extractMentions(text, cards) } : message)) }
        : item)));
    },
    addCommentReply: (id, text) => {
      const workspace = active();
      const thread = workspace.commentThreads.find((item) => item.id === id);
      if (!thread || !text.trim()) return;
      const cards = workspace.resources.map((resource) => ({ id: resource.id, title: resource.title }));
      commitComments(workspace.commentThreads.map((item) => item.id === id
        ? { ...item, messages: [...item.messages, { id: uid(), text: text.trim().slice(0, 4000), createdAt: Date.now(), mentions: extractMentions(text, cards) }] }
        : item));
    },
    resolveCommentThread: (id, resolved) => {
      const threads = active().commentThreads;
      if (!threads.some((thread) => thread.id === id)) return;
      commitComments(threads.map((thread) => (thread.id === id ? { ...thread, resolved } : thread)));
    },
    removeCommentThread: (id) => {
      const threads = active().commentThreads;
      if (!threads.some((thread) => thread.id === id)) return;
      commitComments(threads.filter((thread) => thread.id !== id));
    },
    clearPropertyGroups: () => {
      updateActive((workspace) => ({
        ...workspace,
        groups: workspace.groups.filter((group) => !group.sourceProperty),
      }));
    },
    setCardProperty: (id, propertyId, value, record = true) => {
      const resource = active().resources.find((item) => item.id === id);
      if (!resource || resource.type !== 'card') return;
      get().updateResource(id, {
        cardProps: (resource.cardProps ?? []).map((property) =>
          property.id === propertyId
            ? { ...property, value: normalizePropertyValue(property, value) }
            : property,
        ),
      }, record);
    },
    applyCardEdits: (id, edits) => {
      const resource = active().resources.find((item) => item.id === id);
      if (!resource || resource.type !== 'card') return;
      const patch: Partial<Resource> = {};
      if (edits.title !== undefined) patch.title = edits.title.trim().slice(0, 120) || 'Untitled card';
      if (edits.content !== undefined) patch.content = edits.content;
      if (edits.note !== undefined) patch.note = edits.note;
      if (edits.color !== undefined) patch.color = /^#[0-9a-fA-F]{6}$/.test(edits.color) ? edits.color : undefined;
      if (edits.source !== undefined) {
        patch.source = edits.source
          ? {
              filePath: edits.source.filePath.trim(),
              title: edits.source.title.trim() || 'PDF',
              page: Math.max(1, Math.round(edits.source.page)),
              cfi: edits.source.cfi,
              isExternal: edits.source.isExternal,
            }
          : undefined;
      }
      if (edits.cardProps) {
        patch.cardProps = sanitizeCardProperties(edits.cardProps.map((property, index) => ({
          ...property,
          name: property.name.trim() || `Property ${index + 1}`,
        })));
      }
      if (edits.tags) patch.tags = [...new Set(edits.tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 30);
      if (edits.starred !== undefined) patch.starred = edits.starred;
      if (Object.keys(patch).length > 0) get().updateResource(id, patch, true);
    },
    addCardProperty: (id, name, type) => {
      const resource = active().resources.find((item) => item.id === id);
      if (!resource || resource.type !== 'card') return;
      get().updateResource(id, {
        cardProps: [
          ...(resource.cardProps ?? []),
          {
            id: uid(),
            name: name.trim().slice(0, 60) || 'Property',
            type,
            options: type === 'select' ? ['To do', 'Done'] : [],
            colors: {},
            value: '',
          },
        ],
      }, true);
    },
    addSharedCardProperty: (ids, name, type, options) => {
      const clean = name.trim().slice(0, 60);
      if (!clean || ids.length === 0) return;
      const wanted = new Set(ids);
      const colors: Record<string, string> = {};
      options.forEach((option, index) => { colors[option] = SELECT_COLORS[index % SELECT_COLORS.length]; });
      let changed = false;
      const next = active().resources.map((resource) => {
        if (!wanted.has(resource.id) || resource.type !== 'card') return resource;
        if (resource.cardProps?.some((property) => property.name === clean)) return resource;
        changed = true;
        return {
          ...resource,
          cardProps: [...(resource.cardProps ?? []), { id: uid(), name: clean, type, options, colors, value: '' }],
        };
      });
      if (changed) commitResources(next);
    },
    updateCardProperty: (id, propertyId, patch) => {
      const resource = active().resources.find((item) => item.id === id);
      if (!resource || resource.type !== 'card') return;
      get().updateResource(id, {
        cardProps: (resource.cardProps ?? []).map((property) => {
          if (property.id !== propertyId) return property;
          const next = { ...property, ...patch };
          return { ...next, value: normalizePropertyValue(next, next.value) };
        }),
      }, false);
    },
    removeCardProperty: (id, propertyId) => {
      const resource = active().resources.find((item) => item.id === id);
      if (!resource || resource.type !== 'card') return;
      get().updateResource(id, {
        cardProps: (resource.cardProps ?? []).filter((property) => property.id !== propertyId),
      }, true);
    },
    toggleCardStar: (id) => {
      const resource = active().resources.find((item) => item.id === id);
      if (!resource || resource.type !== 'card') return;
      get().updateResource(id, { starred: !resource.starred }, true);
    },
    setCardTags: (id, tags) => {
      const resource = active().resources.find((item) => item.id === id);
      if (!resource || resource.type !== 'card') return;
      get().updateResource(id, { tags: [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 30) }, true);
    },
    addMindmapNode: (parentId, center, title, color) => {
      const workspace = active();
      const parent = workspace.resources.find((r) => r.id === parentId);
      if (!parent || parent.type !== 'card') return null;
      const size = { width: parent.width, height: parent.height };
      const id = uid();
      const card: Resource = {
        id,
        type: 'card',
        title,
        content: '',
        color: color ?? parent.color ?? CARD_COLORS[0],
        mindmap: {},
        x: Math.round(center.x - size.width / 2),
        y: Math.round(center.y - size.height / 2),
        ...size,
        z: topZ(workspace.resources) + 1,
        minimized: false,
        maximized: false,
      };
      const { fromSide, toSide } = mapAutoSides(parent, card);
      const connector: Connector = {
        id: uid(), from: parentId, to: id, fromSide, toSide, arrow: true,
      };
      const before = workspace.resources;
      const after = [...before, card];
      const change = withHistory(resourcePatches(before, after), workspace.connectors, [...workspace.connectors, connector], workspace.groups, workspace.groups);
      set((state) => ({
        workspaces: state.workspaces.map((w) =>
          w.id === state.activeWorkspaceId ? { ...w, resources: after, connectors: [...w.connectors, connector] } : w,
        ),
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
        future: [],
        selectedId: id,
        selectedConnectorId: null,
      }));
      get().recordActivity('Added a mind-map idea', [id]);
      return id;
    },
    applyOutlineChange: (change) => {
      const workspace = active();
      let resources = [...workspace.resources];
      let connectors = [...workspace.connectors];
      const byId = new Map(resources.map((resource, index) => [resource.id, index]));
      const deleted = new Set(change.deletes);

      // Create new nodes first so reparenting can target them. Track sibling
      // counts ourselves: the new connectors are not added until later, so
      // counting connectors here would stack every new child in one spot.
      const createdIds = new Set<string>();
      const siblingCounts = new Map<string, number>();
      const countSiblings = (parentId: string): number => {
        if (!siblingCounts.has(parentId)) {
          siblingCounts.set(parentId, connectors.filter((c) => c.from === parentId).length);
        }
        return siblingCounts.get(parentId)!;
      };
      for (const item of change.creates) {
        if (resources.some((r) => r.id === item.id)) continue;
        const parent = item.parentId ? resources[byId.get(item.parentId) ?? -1] : undefined;
        const siblings = item.parentId ? countSiblings(item.parentId) : 0;
        if (item.parentId) siblingCounts.set(item.parentId, siblings + 1);
        const width = parent?.width ?? 220;
        const height = parent?.height ?? 72;
        resources.push({
          id: item.id,
          type: 'card',
          title: item.title,
          content: '',
          color: parent?.color ?? CARD_COLORS[0],
          mindmap: {},
          x: parent ? Math.round(parent.x + parent.width + 140) : 120,
          y: parent ? Math.round(parent.y + siblings * (height + 40)) : 120,
          width,
          height,
          z: topZ(resources) + 1,
          minimized: false,
          maximized: false,
        });
        byId.set(item.id, resources.length - 1);
        createdIds.add(item.id);
      }

      for (const item of change.renames) {
        const index = byId.get(item.id);
        if (index === undefined) continue;
        resources[index] = { ...resources[index], title: item.title };
      }

      for (const item of change.reparents) {
        const child = resources[byId.get(item.id) ?? -1];
        if (!child) continue;
        const existing = connectors.find((connector) => connector.to === item.id);
        if (existing) {
          connectors = connectors.map((connector) =>
            connector.id === existing.id
              ? { ...connector, from: item.parentId ?? connector.from, fromSide: item.fromSide, toSide: item.toSide }
              : connector,
          );
        } else if (item.parentId) {
          connectors.push({
            id: uid(), from: item.parentId, to: item.id,
            fromSide: item.fromSide, toSide: item.toSide, arrow: true,
          });
        }
      }

      if (deleted.size > 0) {
        for (const id of deleted) byId.delete(id);
        const removed = resources.filter((resource) => deleted.has(resource.id));
        resources = resources.filter((resource) => !deleted.has(resource.id));
        connectors = connectors.filter((connector) => !deleted.has(connector.from) && !deleted.has(connector.to));
        get().recordActivity('Deleted mind-map ideas', removed.map((resource) => resource.id));
      }

      const before = workspace.resources;
      const patch = withHistory(resourcePatches(before, resources), workspace.connectors, connectors, workspace.groups, workspace.groups);
      set((state) => ({
        workspaces: state.workspaces.map((w) =>
          w.id === state.activeWorkspaceId ? { ...w, resources, connectors } : w,
        ),
        past: patch.length > 0 ? [...state.past.slice(-(HISTORY_LIMIT - 1)), patch] : state.past,
        future: patch.length > 0 ? [] : state.future,
      }));
      get().recordActivity('Edited a mind-map outline', [...createdIds]);
    },
    addConnector: (input) => {
      const workspace = active();
      if (input.from === input.to) return null;
      const ids = new Set(workspace.resources.map((r) => r.id));
      if (!ids.has(input.from) || !ids.has(input.to)) return null;
      const connector: Connector = { id: uid(), ...input, arrow: true };
      if (workspace.connectors.some((existing) => sameConnection(existing, connector))) return null;
      const connectors = [...workspace.connectors, connector];
      const change = withHistory([], workspace.connectors, connectors, workspace.groups, workspace.groups);
      set((state) => ({
        workspaces: state.workspaces.map((w) =>
          w.id === state.activeWorkspaceId ? { ...w, connectors } : w,
        ),
        selectedConnectorId: connector.id,
        selectedId: null,
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
        future: [],
      }));
      return connector.id;
    },
    updateConnector: (id, patch) => {
      const workspace = active();
      if (!workspace.connectors.some((c) => c.id === id)) return;
      const connectors = workspace.connectors.map((c) => (c.id === id ? { ...c, ...patch, id } : c));
      const change = withHistory([], workspace.connectors, connectors, workspace.groups, workspace.groups);
      set((state) => ({
        workspaces: state.workspaces.map((w) => w.id === state.activeWorkspaceId ? { ...w, connectors } : w),
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
        future: [],
      }));
    },
    removeConnector: (id) => {
      const workspace = active();
      if (!workspace.connectors.some((c) => c.id === id)) return;
      const connectors = workspace.connectors.filter((c) => c.id !== id);
      const change = withHistory([], workspace.connectors, connectors, workspace.groups, workspace.groups);
      set((state) => ({
        workspaces: state.workspaces.map((w) => w.id === state.activeWorkspaceId ? { ...w, connectors } : w),
        selectedConnectorId: state.selectedConnectorId === id ? null : state.selectedConnectorId,
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
        future: [],
      }));
    },

    placeResources: (positions, options) => {
      const resources = active().resources;
      const regions = active().regions;
      const grown = new Map<string, Region['rect']>();
      let changed = false;
      const next = resources.map((r) => {
        const target = positions[r.id];
        if (!target || r.lockedByUser) return r;
        let resolved = target;
        if (options?.respectRegions && regions.length > 0) {
          const result = resolveMove(regions, r, target);
          resolved = result.position;
          if (result.grown) grown.set(result.grown.id, result.grown.rect);
        }
        if (resolved.x === r.x && resolved.y === r.y) return r;
        changed = true;
        return { ...r, x: Math.round(resolved.x), y: Math.round(resolved.y) };
      });
      if (!changed) return;
      commitResources(syncLinkedComments(next, new Set(Object.keys(positions))), options?.record !== false);
      if (grown.size > 0) {
        // Drag frames fire many times: grow without stacking history entries.
        commitRegions(regions.map((region) => (grown.has(region.id) ? { ...region, rect: grown.get(region.id)! } : region)), false);
      }
      if (options?.stack) get().stackOverlaps(Object.keys(positions));
      get().recordActivity(`Moved ${Object.keys(positions).length} item${Object.keys(positions).length === 1 ? '' : 's'}`, Object.keys(positions));
      if (options?.reconcile) {
        const boxes = new Map(next.filter((r) => !r.minimized).map((r) => [r.id, { x: r.x, y: r.y, width: r.width, height: r.height }]));
        const beforeGroups = active().groups;
        const groups = reconcileMembership(beforeGroups, boxes, new Set(Object.keys(positions)));
        if (groups !== beforeGroups) {
          updateActive((w) => ({ ...w, groups }));
          // Dropping a card into a generated group updates its property value.
          for (const group of groups) {
            if (!group.sourceProperty) continue;
            const previous = beforeGroups.find((item) => item.id === group.id);
            for (const id of group.members) {
              if (previous?.members.includes(id)) continue;
              if (group.sourceProperty === '__tag') {
                const tags = group.sourceValue ? [group.sourceValue] : [];
                get().updateResource(id, { tags }, false);
              } else if (!group.sourceProperty.startsWith('__')) {
                const target = active().resources.find((item) => item.id === id)?.cardProps
                  ?.find((property) => property.name === group.sourceProperty);
                if (target) get().setCardProperty(id, target.id, group.sourceValue ?? '', false);
              }
            }
          }
        }
      }
    },
    duplicateResources: (ids) => {
      const workspace = active();
      const byId = new Map(workspace.resources.map((resource) => [resource.id, resource]));
      const originals = [...new Set(ids)].map((id) => byId.get(id)).filter((resource): resource is Resource => !!resource);
      if (originals.length === 0) return [];
      const copies = originals.map((resource, index) => ({
        ...resource,
        id: uid(),
        title: `${resource.title} copy`,
        x: resource.x + 32,
        y: resource.y + 32,
        z: topZ(workspace.resources) + index + 1,
        minimized: false,
        maximized: false,
        cardProps: resource.cardProps?.map((property) => ({ ...property, id: uid() })),
      }));
      commitResources([...workspace.resources, ...copies]);
      const copyIds = copies.map((copy) => copy.id);
      set({ selectedIds: copyIds, selectedId: copyIds[copyIds.length - 1], selectedConnectorId: null });
      get().recordActivity(`Duplicated ${copies.length} item${copies.length === 1 ? '' : 's'}`, copyIds);
      return copyIds;
    },
    closeResources: (ids) => {
      const closing = new Set(ids);
      const resources = active().resources;
      if (!resources.some((r) => closing.has(r.id) && !r.lockedByUser)) return;
      commitResources(resources.filter((r) => !closing.has(r.id) || r.lockedByUser));
      const removed = ids.filter((id) => !resources.find((r) => r.id === id)?.lockedByUser).length;
      get().recordActivity(`Removed ${removed} item${removed === 1 ? '' : 's'}`, []);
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
      const groups = [...removeMembers(workspace.groups, members), group];
      updateActive((w) => ({ ...w, groups }));
      recordGroupChange(workspace.groups, groups);
      get().recordActivity(`Grouped ${members.length} items`, members);
      return group.id;
    },
    toggleGroupSection: (groupId) => {
      const workspace = active();
      const group = workspace.groups.find((candidate) => candidate.id === groupId);
      if (!group) return;
      const groups = workspace.groups.map((candidate) =>
        candidate.id === groupId ? { ...candidate, section: !candidate.section } : candidate,
      );
      updateActive((current) => ({ ...current, groups }));
      recordGroupChange(workspace.groups, groups);
      get().recordActivity(group.section ? 'Removed a canvas section' : 'Created a canvas section', group.members);
    },
    createSection: (ids, title) => {
      const id = get().createGroup(ids, title);
      if (!id) return null;
      get().toggleGroupSection(id);
      return id;
    },
    ungroup: (groupId) => {
      const workspace = active();
      const group = workspace.groups.find((candidate) => candidate.id === groupId);
      const groups = workspace.groups.filter((candidate) => candidate.id !== groupId);
      updateActive((w) => ({ ...w, groups }));
      recordGroupChange(workspace.groups, groups);
      if (group) get().recordActivity(`Ungrouped ${group.title}`, group.members);
    },
    renameGroup: (groupId, title) => {
      const clean = title.trim().slice(0, 80);
      if (!clean) return;
      const workspace = active();
      const groups = workspace.groups.map((group) => (group.id === groupId ? { ...group, title: clean } : group));
      updateActive((w) => ({ ...w, groups }));
      recordGroupChange(workspace.groups, groups);
      const group = active().groups.find((candidate) => candidate.id === groupId);
      if (group) get().recordActivity(`Renamed group to ${clean}`, group.members);
    },
    setGroupColor: (groupId, color) => {
      const workspace = active();
      const groups = workspace.groups.map((group) => (group.id === groupId ? { ...group, color } : group));
      updateActive((w) => ({ ...w, groups }));
      recordGroupChange(workspace.groups, groups);
    },
    toggleGroupCollapsed: (groupId) => {
      const group = active().groups.find((candidate) => candidate.id === groupId);
      if (!group) return;
      const workspace = active();
      const groups = workspace.groups.map((candidate) => (candidate.id === groupId ? { ...candidate, collapsed: !candidate.collapsed } : candidate));
      updateActive((w) => ({ ...w, groups }));
      recordGroupChange(workspace.groups, groups);
      if (!group.collapsed) {
        const hiding = new Set(group.members);
        const remaining = get().selectedIds.filter((id) => !hiding.has(id));
        set({ selectedIds: remaining, selectedId: remaining.length > 0 ? remaining[remaining.length - 1] : null });
      }
    },
    addToGroup: (groupId, ids) => {
      const workspace = active();
      if (!workspace.groups.some((group) => group.id === groupId)) return;
      const existing = new Set(workspace.resources.map((r) => r.id));
      const groups = addMembers(workspace.groups, groupId, ids.filter((id) => existing.has(id)));
      updateActive((w) => ({ ...w, groups }));
      recordGroupChange(workspace.groups, groups);
    },
    removeFromGroups: (ids) => {
      const workspace = active();
      const groups = removeMembers(workspace.groups, ids);
      updateActive((w) => ({ ...w, groups }));
      recordGroupChange(workspace.groups, groups);
    },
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
      if (!target || target.lockedByUser) return;
      const next = {
        x: Math.round(rect.x ?? target.x),
        y: Math.round(rect.y ?? target.y),
        width: Math.max(minSizeFor(target.type).width, Math.round(rect.width ?? target.width)),
        height: Math.max(minSizeFor(target.type).height, Math.round(rect.height ?? target.height)),
      };
      if ((next.x !== target.x || next.y !== target.y) && active().regions.length > 0) {
        const resolved = resolveMove(active().regions, target, next);
        next.x = Math.round(resolved.position.x);
        next.y = Math.round(resolved.position.y);
      }
      if (next.x === target.x && next.y === target.y && next.width === target.width && next.height === target.height) return;
      const movedResources = resources.map((r) => (r.id === id ? { ...r, ...next } : r));
      commitResources(syncLinkedComments(movedResources, new Set([id])));
    },
    bringToFront: (id) => {
      const resources = active().resources;
      const next = withFrontZ(resources, id);
      if (next !== resources) commitResources(next, false);
    },
    toggleItemFlag: (id, flag) => {
      const resources = active().resources;
      const target = resources.find((resource) => resource.id === id);
      if (!target) return;
      const becomingHidden = flag === 'userHidden' && !target.userHidden;
      commitResources(resources.map((resource) =>
        resource.id === id ? { ...resource, [flag]: !resource[flag] } : resource,
      ));
      if (becomingHidden) set((state) => ({
        selectedIds: state.selectedIds.filter((other) => other !== id),
        selectedId: state.selectedId === id ? null : state.selectedId,
      }));
    },

    closeResource: (id) => {
      const resources = active().resources;
      const target = resources.find((r) => r.id === id);
      if (!target || target.lockedByUser) return;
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
    const currentState = get();
    const currentWs = activeWorkspace(currentState);
    const change = record ? withHistory(
      resourcePatches(current, next),
      currentWs.connectors, currentWs.connectors,
      currentWs.groups, currentWs.groups,
      currentWs.regions, currentWs.regions,
    ) : null;
    if (record && (change?.length ?? 0) === 0) return;
    set((state) => ({
      workspaces: state.workspaces.map((w) => (w.id === state.activeWorkspaceId ? { ...w, resources: next } : w)),
      past: record ? [...state.past.slice(-(HISTORY_LIMIT - 1)), change!] : state.past,
      future: record ? [] : state.future,
    }));
  };

  const commitRegions = (next: Region[], record = true) => {
    const current = active().regions;
    if (next === current) return;
    if (record) {
      const ws = active();
      const change = withHistory([], ws.connectors, ws.connectors, ws.groups, ws.groups, current, next);
      set((state) => ({
        workspaces: state.workspaces.map((w) => (w.id === state.activeWorkspaceId ? { ...w, regions: next } : w)),
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
        future: [],
      }));
    } else {
      updateActive((w) => ({ ...w, regions: next }));
    }
  };

  const commitStops = (next: PresentationStop[]) => {
    const current = active().presentationStops;
    if (next === current) return;
    const ws = active();
    const change = withHistory([], ws.connectors, ws.connectors, ws.groups, ws.groups, ws.regions, ws.regions, current, next);
    set((state) => ({
      workspaces: state.workspaces.map((w) => (w.id === state.activeWorkspaceId ? { ...w, presentationStops: next } : w)),
      past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
      future: [],
    }));
  };

  const commitStacks = (next: CardStack[], positions?: Record<string, { x: number; y: number }>) => {
    const ws = active();
    if (next === ws.stacks && !positions) return;
    const nextResources = positions
      ? ws.resources.map((resource) => (positions[resource.id] ? { ...resource, ...positions[resource.id] } : resource))
      : ws.resources;
    const change = withHistory(
      resourcePatches(ws.resources, nextResources),
      ws.connectors, ws.connectors,
      ws.groups, ws.groups,
      ws.regions, ws.regions,
      ws.presentationStops, ws.presentationStops,
      ws.stacks, next,
    );
    set((state) => ({
      workspaces: state.workspaces.map((w) => (w.id === state.activeWorkspaceId ? { ...w, resources: nextResources, stacks: next } : w)),
      past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
      future: [],
    }));
  };

  const commitComments = (next: CommentThread[]) => {
    const ws = active();
    if (next === ws.commentThreads) return;
    const change = withHistory([], ws.connectors, ws.connectors, ws.groups, ws.groups, ws.regions, ws.regions,
      ws.presentationStops, ws.presentationStops, ws.stacks, ws.stacks, ws.commentThreads, next);
    set((state) => ({
      workspaces: state.workspaces.map((w) => (w.id === state.activeWorkspaceId ? { ...w, commentThreads: next } : w)),
      past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
      future: [],
    }));
  };

  const setViewInternal = (view: CanvasView) => {
    const next = { x: view.x, y: view.y, zoom: clamp(view.zoom, ZOOM_MIN, ZOOM_MAX) };
    const current = active().view;
    if (current.x === next.x && current.y === next.y && current.zoom === next.zoom) return;
    updateActive((w) => ({ ...w, view: next }));
  };

  const recordGroupChange = (before: Group[], after: Group[]) => {
    if (before === after) return;
    const ws = active();
    const change = withHistory([], ws.connectors, ws.connectors, before, after);
    set((state) => ({
      past: [...state.past.slice(-(HISTORY_LIMIT - 1)), change],
      future: [],
    }));
  };

  const ctx: SliceContext = { set, get, active, updateActive, commitResources, commitRegions, commitStops, commitStacks, commitComments, recordGroupChange, setViewInternal };

  return {
    hydrated: false,
    loadFailed: false,
    templates: [],
    snapshots: [],
    trash: [],
    ...createUiSlice(ctx),
    ...createSelectionSlice(ctx),
    ...createHistorySlice(ctx),
    ...createViewsSlice(ctx),
    ...createWorkspacesSlice(ctx),
    saveTemplate: (template) => set((state) => ({
      templates: [...state.templates.filter((item) => item.id !== template.id), template].slice(0, 60),
    })),
    removeTemplate: (id) => set((state) => ({ templates: state.templates.filter((item) => item.id !== id) })),
    saveSnapshot: (name) => {
      const state = get();
      const workspace = activeWorkspace(state);
      const snapshot: BoardSnapshot = {
        id: uid(),
        workspaceId: state.activeWorkspaceId,
        boardId: state.activeBoardId,
        name: name.trim().slice(0, 80) || `Snapshot ${new Date().toLocaleString()}`,
        at: Date.now(),
        resources: workspace.resources,
        connectors: workspace.connectors,
        groups: workspace.groups,
        regions: workspace.regions,
        presentationStops: workspace.presentationStops,
        stacks: workspace.stacks,
        commentThreads: workspace.commentThreads,
      };
      set((current) => ({ snapshots: [snapshot, ...current.snapshots].slice(0, 40) }));
      get().recordActivity('Saved a canvas snapshot', []);
    },
    restoreSnapshot: (id) => {
      const state = get();
      const snapshot = state.snapshots.find((item) => item.id === id);
      if (!snapshot || snapshot.workspaceId !== state.activeWorkspaceId) return;
      const board = (state.boards[snapshot.workspaceId] ?? []).find((item) => item.id === snapshot.boardId);
      if (!board) return;
      const resources = snapshot.resources as Resource[];
      const connectors = snapshot.connectors as Connector[];
      const groups = snapshot.groups as Group[];
      const regions = migrateRegions(snapshot.regions, uid);
      const presentationStops = migratePresentationStops(snapshot.presentationStops, uid);
      const stacks = migrateStacks(snapshot.stacks, uid);
      const commentThreads = migrateCommentThreads(snapshot.commentThreads, uid);
      const list = (state.boards[snapshot.workspaceId] ?? []).map((item) => item.id === snapshot.boardId
        ? { ...item, resources, connectors, groups, regions, presentationStops, stacks, commentThreads }
        : item);
      set({
        boards: { ...state.boards, [snapshot.workspaceId]: list },
        workspaces: state.workspaces.map((workspace) => workspace.id === snapshot.workspaceId
          ? { ...workspace, resources, connectors, groups, regions, presentationStops, stacks, commentThreads }
          : workspace),
        past: [], future: [], selectedId: null, selectedConnectorId: null, ...CLEARED_FILTER,
      });
      get().recordActivity(`Restored “${snapshot.name}”`, []);
    },
    removeSnapshot: (id) => set((state) => ({ snapshots: state.snapshots.filter((item) => item.id !== id) })),
    restoreTrash: (id) => {
      const state = get();
      const entry = state.trash.find((item) => item.id === id);
      if (!entry) return;
      const data = entry.data as Record<string, unknown>;
      if (entry.kind === 'board') {
        const board = data as unknown as Board;
        if (!board?.id) return;
        set((current) => ({
          boards: { ...current.boards, [entry.workspaceId]: [...(current.boards[entry.workspaceId] ?? []), board] },
          trash: current.trash.filter((item) => item.id !== id),
        }));
      } else {
        const workspace = data as unknown as Workspace;
        if (!workspace?.id) return;
        set((current) => ({
          workspaces: [...current.workspaces, workspace],
          boards: { ...current.boards, [workspace.id]: (data.boards as Board[]) ?? [] },
          trash: current.trash.filter((item) => item.id !== id),
        }));
      }
      get().recordActivity(`Restored “${entry.name}”`, []);
    },
    removeTrash: (id) => set((state) => ({ trash: state.trash.filter((item) => item.id !== id) })),
    emptyTrash: () => set({ trash: [] }),
    replaceBoardContent: (id, resources, connectors, groups, regions, presentationStops, stacks, commentThreads) => {
      const state = get();
      const workspaceId = state.activeWorkspaceId;
      // Single entry point for board import and template restore: run the same
      // sanitize/migrate pass used when loading from disk, so untrusted JSON
      // can never enter the store shape unchecked.
      const cleanResources = migrateResources(resources);
      const validIds = new Set(cleanResources.map((resource) => resource.id));
      const cleanConnectors = migrateConnectors(connectors, validIds, uid);
      const cleanGroups = migrateGroups(groups, validIds, uid);
      const cleanRegions = regions === undefined ? undefined : migrateRegions(regions, uid);
      const cleanStops = presentationStops === undefined ? undefined : migratePresentationStops(presentationStops, uid);
      const cleanStacks = stacks === undefined ? undefined : migrateStacks(stacks, uid);
      const cleanThreads = commentThreads === undefined ? undefined : migrateCommentThreads(commentThreads, uid);
      const list = (state.boards[workspaceId] ?? []).map((board) =>
        board.id === id ? { ...board, resources: cleanResources, connectors: cleanConnectors, groups: cleanGroups, regions: cleanRegions ?? board.regions, presentationStops: cleanStops ?? board.presentationStops, stacks: cleanStacks ?? board.stacks, commentThreads: cleanThreads ?? board.commentThreads } : board,
      );
      const target = list.find((board) => board.id === id);
      set({
        boards: { ...state.boards, [workspaceId]: list },
        workspaces: state.workspaces.map((workspace) => workspace.id === workspaceId && target
          ? { ...workspace, resources: target.resources, connectors: target.connectors, groups: target.groups, regions: target.regions, presentationStops: target.presentationStops, stacks: target.stacks, commentThreads: target.commentThreads }
          : workspace),
        past: [], future: [], selectedId: null, selectedConnectorId: null, ...CLEARED_FILTER,
      });
    },
  };
});

useCanvas.subscribe((state, previous) => {
  if (!state.hydrated || !previous.hydrated) return;
  if (
    state.workspaces === previous.workspaces &&
    state.activeWorkspaceId === previous.activeWorkspaceId &&
    state.boards === previous.boards &&
    state.activeBoardId === previous.activeBoardId &&
    state.boardHistory === previous.boardHistory &&
    state.pdfViews === previous.pdfViews &&
    state.bookViews === previous.bookViews &&
    state.activity === previous.activity
  )
    return;
  if (!state.loadFailed) saver.schedule({
    workspaces: state.workspaces,
    activeWorkspaceId: state.activeWorkspaceId,
    boards: boardsForSave(state),
    activeBoardId: state.activeBoardId,
    boardByWorkspace: state.boardByWorkspace,
    boardHistory: state.boardHistory,
    templates: state.templates,
    snapshots: state.snapshots,
    trash: state.trash,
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
let hiddenCache: {
  resources: Workspace['resources'];
  connectors: Workspace['connectors'];
  groups: Workspace['groups'];
  stacks: Workspace['stacks'];
  regions: Workspace['regions'];
  result: Set<string>;
} | null = null;

export function hiddenResourceIds(
  workspace: Pick<Workspace, 'resources' | 'connectors' | 'groups' | 'stacks' | 'regions'>,
): Set<string> {
  const cached = hiddenCache;
  if (cached
    && cached.resources === workspace.resources
    && cached.connectors === workspace.connectors
    && cached.groups === workspace.groups
    && cached.stacks === workspace.stacks
    && cached.regions === workspace.regions) return cached.result;
  const hidden = hiddenIds(workspace.groups, new Set(workspace.resources.map((r) => r.id)));
  // Mind-map collapse is derived from the current tree: a child added to a
  // collapsed branch is hidden too, and expanding always un-hides everything.
  // Only mind-map → mind-map links describe a collapsible branch. Ordinary
  // connectors to PDFs/notes must not hide those windows.
  const mindmapIds = new Set(workspace.resources.filter((resource) => resource.mindmap).map((resource) => resource.id));
  const edges = workspace.connectors
    .filter((connector) => mindmapIds.has(connector.from) && mindmapIds.has(connector.to))
    .map((connector) => ({
      from: connector.from,
      to: connector.to,
      fromSide: connector.fromSide,
      toSide: connector.toSide,
    }));
  for (const resource of workspace.resources) {
    if (resource.mindmap?.collapsed) {
      for (const id of mapDescendants(edges, resource.id)) if (mindmapIds.has(id)) hidden.add(id);
    }
    // User-hidden items use the same exclusion path as collapsed groups, so
    // selection, connectors, alignment and the minimap stay consistent.
    if (resource.userHidden) hidden.add(resource.id);
  }
  for (const stack of workspace.stacks) {
    if (stack.collapsed) for (const id of stack.members) hidden.add(id);
  }
  for (const region of workspace.regions) {
    if (!region.folded) continue;
    // Use the membership captured at fold time: items packed into the freed
    // area must stay visible, only the region's original contents are hidden.
    if (region.foldSnapshot) {
      const moved = new Set(Object.keys(region.foldSnapshot.moves));
      for (const id of region.foldSnapshot.members) if (!moved.has(id)) hidden.add(id);
    }
    else for (const id of itemsInRegion(region, workspace.resources)) hidden.add(id);
  }
  return hidden;  hiddenCache = {
    resources: workspace.resources,
    connectors: workspace.connectors,
    groups: workspace.groups,
    stacks: workspace.stacks,
    regions: workspace.regions,
    result: hidden,
  };
  return hidden;
}
