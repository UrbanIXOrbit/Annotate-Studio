import { create } from 'zustand';
import { buildHit, foldForSearch, hitWithoutSnippet, scoreDocs, tokenize, type ScoredDoc, type SearchDoc, type SearchHit, type SearchKind } from '@/lib/global-search';
import { openBookAtCfi, openPdfAtPage } from '@/lib/card-actions';
import { isTauri, loadTextCache, saveTextCache, type StudyFile, type TextCacheEntry } from '@/lib/tauri-commands';
import { isExternalPath, stripExtension } from '@/lib/utils';
import { fileKey, useAnnotations, type AnnotationFile } from '@/store/annotations';
import { useApp } from '@/store/app';
import { softHiddenIds, useCanvas, type ResourceType } from '@/store/canvas';
import { useLibrary } from '@/store/library';
import { useNotes } from '@/store/notes';
import { useSettings } from '@/store/settings';
import { useWorkspaceScopes } from '@/store/workspace-scopes';
import { currentWorkspace } from '@/store/workspace-context';
import { openFileOnCanvas, readDocumentText } from '@/lib/workspace-actions';
import { deleteTextEntry, getTextEntry, setTextEntry, sharedTextEntries } from '@/lib/text-cache';

export type SearchScope = 'all' | SearchKind;

interface SearchState {
  open: boolean;
  query: string;
  scope: SearchScope;
  hits: SearchHit[];
  /** Progress of the background text index, like the Annotations tab shows. */
  indexing: { done: number; total: number };
  show: () => void;
  hide: () => void;
  setQuery: (query: string) => void;
  setScope: (scope: SearchScope) => void;
}

/** Extracted file text lives in the shared cache (src/lib/text-cache.ts),
 * keyed like the Annotations store so a changed file is re-read and a deleted
 * one is dropped. The graph store reads the same entries instead of holding a
 * second copy of every note. Mirrored to disk on desktop. */
let chain: Promise<void> = Promise.resolve();
let indexed = false;

function withLower(doc: SearchDoc): SearchDoc {
  return { ...doc, searchText: foldForSearch(doc.text), searchMeta: foldForSearch(doc.meta ?? '') };
}

/* ---- Persistent text cache (desktop only) -------------------------------
 * Extracting a PDF/EPUB is slow, so keep the extracted text on disk between
 * launches. Entries carry the same fileKey the in-memory cache uses, so a
 * changed or deleted file is re-read or dropped without a manual clear. */

let persistedLoaded = false;
let persistTimer: ReturnType<typeof setTimeout> | undefined;

function serializeCache(): Record<string, TextCacheEntry> {
  const out: Record<string, TextCacheEntry> = {};
  for (const [path, entry] of sharedTextEntries()) {
    if (!entry.kind || !entry.title) continue;
    // Tags/private notes are not stored: they are re-read from the scopes store
    // on load so editing them does not require re-extracting the file.
    out[path] = { key: entry.key, doc: { path, kind: entry.kind, title: entry.title, text: entry.text } };
  }
  return out;
}

function schedulePersist(): void {
  if (!isTauri()) return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = undefined;
    void saveTextCache(serializeCache()).catch(() => undefined);
  }, 600);
}

async function loadPersistedCache(): Promise<void> {
  if (persistedLoaded || !isTauri()) return;
  persistedLoaded = true;
  try {
    const stored = await loadTextCache();
    if (!stored || typeof stored !== 'object') return;
    for (const [path, entry] of Object.entries(stored)) {
      if (!entry || typeof entry.key !== 'string' || !entry.doc || typeof entry.doc.text !== 'string') continue;
      const doc = entry.doc;
      setTextEntry(path, entry.key, doc.text, {
        kind: doc.kind,
        title: typeof doc.title === 'string' ? doc.title : path,
      });
    }
  } catch {
    // A missing or unreadable cache is fine: extraction repopulates it.
  }
}

/** Canvas windows that carry their own text (cards, web articles). */
function resourceDocs(workspaceId?: string): SearchDoc[] {
  const { workspaces } = useCanvas.getState();
  return workspaces.filter((workspace) => !workspaceId || workspace.id === workspaceId).flatMap((workspace) =>
    workspace.resources.flatMap((resource): SearchDoc[] => {
      if (resource.type === 'card') {
        const source = resource.source;
        return [{
          path: `resource:${resource.id}`,
          kind: 'card',
          title: resource.title,
          text: resource.content ?? '',
          meta: source ? `${source.title}${source.page ? ` · page ${source.page}` : ''}` : undefined,
          locator: source ? { page: source.page, cfi: source.cfi } : undefined,
          resourceId: resource.id,
        }];
      }
      if (resource.type === 'article') {
        const highlights = (resource.articleHighlights ?? []).map((highlight) => highlight.text).join(' ');
        return [{
          path: `resource:${resource.id}`,
          kind: 'article',
          title: resource.title,
          text: [resource.content ?? '', highlights].filter(Boolean).join('\n'),
          resourceId: resource.id,
        }];
      }
      if (resource.type === 'board') {
        const list = useCanvas.getState().boards[resource.boardWorkspaceId ?? workspace.id] ?? [];
        const target = list.find((board) => board.id === resource.boardId);
        return [{
          path: `resource:${resource.id}`,
          kind: 'board',
          title: resource.title,
          text: [resource.title, target?.name, ...(target?.resources.map((item) => item.title) ?? [])].filter(Boolean).join(' '),
          resourceId: resource.id,
        }];
      }
      // Notes kept inline (pre-migration) are searchable through their content.
      if (resource.type === 'note' && resource.content) {
        return [{ path: `resource:${resource.id}`, kind: 'note', title: resource.title, text: resource.content, resourceId: resource.id }];
      }
      return [];
    }),
  );
}

/** Annotation quotes with page/CFI locations, from the Annotations store's scans. */
function quoteDocs(paths?: ReadonlySet<string>): SearchDoc[] {
  const { books } = useAnnotations.getState();
  return Object.entries(books).flatMap(([path, state]) => {
    if (state.status !== 'done' || !state.data || (paths && !paths.has(path))) return [];
    return state.data.entries.map((entry) => ({
      // Keep the real file path: the synthetic `#quote-…` suffix made every
      // jump fail the library lookup. The locator already carries the spot.
      path,
      kind: 'quote' as const,
      title: state.data!.title,
      text: entry.text,
      meta: entry.comment,
      locator: { page: entry.page, cfi: entry.cfi },
    }));
  });
}

/** Cached file documents, with live note buffers taking precedence. Search
 * docs reference the shared entry's text/lowercase strings directly, and tags
 * or private notes are read fresh from the scopes store each query. */
function fileDocs(paths?: ReadonlySet<string>): SearchDoc[] {
  const buffers = useNotes.getState().buffers;
  const docs: SearchDoc[] = [];
  for (const [path, entry] of sharedTextEntries()) {
    if (paths && !paths.has(path)) continue;
    if (!entry.kind || !entry.title) continue;
    const buffer = buffers[path];
    const live = buffer && buffer.status === 'ready' && buffer.content !== entry.text ? buffer.content : null;
    const meta = fileMetaText(path);
    docs.push({
      path,
      kind: entry.kind as SearchKind,
      title: entry.title,
      text: live ?? entry.text,
      searchText: live ? foldForSearch(live) : entry.lower,
      ...(meta ? { meta, searchMeta: foldForSearch(meta) } : {}),
    });
  }
  return docs;
}

/** Source documents behind hits whose snippets have not been built yet, plus
 * the built snippets once a row is displayed. Weak keys let stale hits from a
 * previous query be collected instead of lingering in the registry. */
const hitSources = new WeakMap<SearchHit, ScoredDoc>();
const hitTerms = new WeakMap<SearchHit, string[]>();
const builtSnippets = new WeakMap<SearchHit, { snippet: string; highlight: SearchHit['highlight'] }>();

/** Snippet for a displayed hit, built on first use and then cached. Falls back
 * to whatever the hit already carries (e.g. hits built by other callers). */
export function snippetForHit(hit: SearchHit): { snippet: string; highlight: SearchHit['highlight'] } {
  const built = builtSnippets.get(hit);
  if (built) return built;
  const entry = hitSources.get(hit);
  if (!entry) return { snippet: hit.snippet, highlight: hit.highlight };
  const full = buildHit(entry, hitTerms.get(hit) ?? []);
  const snippet = { snippet: full.snippet, highlight: full.highlight };
  builtSnippets.set(hit, snippet);
  return snippet;
}

function computeHits() {
  const { query, scope } = useSearch.getState();
  const docs = [...resourceDocs().map(withLower), ...fileDocs(), ...quoteDocs().map(withLower)];
  const filtered = scope === 'all' ? docs : docs.filter((doc) => doc.kind === scope);
  // Score everything (cheap, exhaustive), but build snippets only for rows the
  // dialog actually displays — see snippetForHit.
  const terms = tokenize(query);
  const scored = scoreDocs(filtered, query);
  const hits = scored.map((entry) => {
    const hit = hitWithoutSnippet(entry);
    hitSources.set(hit, entry);
    hitTerms.set(hit, terms);
    return hit;
  });
  useSearch.setState({ hits });
}

/** Kick off the annotations scan so quote hits carry page/CFI locations. */
function scanAnnotations() {
  const library = useLibrary.getState();
  const files = library.loaded ? library.files : [];
  const { workspaces } = useCanvas.getState();
  const external: AnnotationFile[] = workspaces.flatMap((workspace) =>
    workspace.resources
      .filter((resource) => (resource.type === 'pdf' || resource.type === 'book') && resource.isExternal && !!resource.filePath)
      .map((resource) => ({
        id: `external:${resource.filePath}`,
        name: resource.filePath!.split(/[\\/]/).pop() ?? '',
        path: resource.filePath!,
        file_type: resource.type === 'book' ? ('Book' as const) : ('Pdf' as const),
        size: 0,
        created_at: '',
        modified_at: '',
        isExternal: true,
      })),
  );
  const scannable = [
    ...files.filter((file) => file.file_type === 'Pdf' || file.file_type === 'Book'),
    ...external,
  ];
  if (scannable.length === 0) return;
  void useAnnotations.getState().scan(scannable).then(() => computeHits());
}

/** Tags and the private file note are searchable alongside the content. */
function fileMetaText(path: string): string | undefined {
  const meta = useWorkspaceScopes.getState().get(currentWorkspace()).fileMeta[path];
  if (!meta || (meta.tags.length === 0 && !meta.note)) return undefined;
  return [...meta.tags, meta.note ?? ''].filter(Boolean).join(' ');
}

function searchKindFor(file: StudyFile): SearchKind {
  return file.file_type === 'Pdf' ? 'pdf' : file.file_type === 'Book' ? 'book' : 'note';
}

/** Read one file's text and cache it. Skips files whose text is already current. */
async function indexFile(file: StudyFile, done: number, total: number): Promise<boolean> {
  const searchable = file.file_type === 'Pdf' || file.file_type === 'Book' || file.file_type === 'Markdown' || file.file_type === 'Text';
  const key = fileKey({ ...file, isExternal: isExternalPath(file.path) });
  const existing = getTextEntry(file.path);
  if (!searchable || (existing && existing.key === key)) return false;
  try {
    // Notes that are open are already in memory; readDocumentText would read
    // the file again, so take the buffer and let it fall back to the file.
    const buffer = useNotes.getState().buffers[file.path];
    const text = buffer && buffer.status === 'ready' ? buffer.content : (await readDocumentText(file.path, 120_000)).text;
    setTextEntry(file.path, key, text, { kind: searchKindFor(file), title: stripExtension(file.name) });
  } catch {
    // Unreadable files (gone, unsupported) are simply left out of the index.
  }
  useSearch.setState({ indexing: { done: done + 1, total } });
  // Hits are recomputed once after the indexing pass, not once per file.
  return true;
}

async function runIndex() {
  if (!isTauri()) {
    indexed = true;
    return;
  }
  const library = useLibrary.getState();
  const files = library.loaded ? library.files : await library.refresh();

  // Priority: what is on the canvas now, then recent files, then the rest.
  const { workspaces } = useCanvas.getState();
  const opened = new Set(
    workspaces.flatMap((workspace) => workspace.resources.map((resource) => resource.filePath).filter((path): path is string => !!path)),
  );

  // Restore cached text before counting what needs extracting, then drop
  // entries for files that are gone (or no longer on any canvas).
  await loadPersistedCache();
  const validPaths = new Set([...files.map((file) => file.path), ...opened]);
  let pruned = false;
  for (const [path] of sharedTextEntries()) {
    if (!validPaths.has(path)) {
      deleteTextEntry(path);
      pruned = true;
    }
  }

  const recent = Object.keys(useWorkspaceScopes.getState().get(currentWorkspace()).recentFiles);
  const rank = (path: string) => (opened.has(path) ? 0 : recent.includes(path) ? 1 : 2);
  const ordered = [...files].sort((a, b) => rank(a.path) - rank(b.path));

  const pending = ordered.filter((file) => {
    const existing = getTextEntry(file.path);
    return !existing || existing.key !== fileKey({ ...file, isExternal: isExternalPath(file.path) });
  }).length;
  useSearch.setState({ indexing: { done: 0, total: pending } });

  let done = 0;
  for (const file of ordered) {
    const added = await indexFile(file, done, pending);
    if (added) done += 1;
  }
  indexed = true;
  useSearch.setState({ indexing: { done: pending, total: pending } });
  // One write at the end of the pass, not one per file: the cache can be large.
  if (done > 0 || pruned) schedulePersist();
  computeHits();
}

function ensureIndex() {
  if (indexed) return;
  scanAnnotations();
  chain = chain.then(runIndex).catch(() => undefined);
}

/** Drop one path from the text index (file deleted or renamed away). */
export function forgetSearchPath(path: string): void {
  // The shared entry may already be gone if the graph store forgot it first;
  // recomputing hits regardless keeps this store's results correct either way.
  deleteTextEntry(path);
  schedulePersist();
  computeHits();
}

/** Rebuild the text index when the library's set of files changes. */
export function invalidateSearchIndex(): void {
  indexed = false;
  // Prune first so a deleted file cannot keep showing up as a live hit.
  const valid = new Set(useLibrary.getState().files.map((file) => file.path));
  let pruned = false;
  for (const [path] of sharedTextEntries()) {
    if (!valid.has(path)) {
      deleteTextEntry(path);
      pruned = true;
    }
  }
  if (pruned) schedulePersist();
  chain = chain.then(runIndex).catch(() => undefined);
  computeHits();
}

let debounce: ReturnType<typeof setTimeout> | undefined;

export const useSearch = create<SearchState>((set) => ({
  open: false,
  query: '',
  scope: 'all',
  hits: [],
  indexing: { done: 0, total: 0 },
  show: () => {
    set({ open: true });
    ensureIndex();
    computeHits();
  },
  hide: () => set({ open: false }),
  setQuery: (query) => {
    set({ query });
    ensureIndex();
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(computeHits, 120);
  },
  setScope: (scope) => {
    set({ scope });
    computeHits();
  },
}));

/** Jump from a hit to its source on the canvas; shared by the search dialog. */
export function openSearchHit(hit: SearchHit): boolean {
  const setView = useApp.getState().setView;
  const canvas = useCanvas.getState();

  if (hit.resourceId) {
    const exists = canvas.workspaces.some((workspace) => workspace.resources.some((resource) => resource.id === hit.resourceId));
    if (exists) {
      // A search jump must land on a visible window, not a ghosted one.
      if (softHiddenIds(useCanvas.getState()).has(hit.resourceId)) useCanvas.getState().clearFilter();
      canvas.focusResource(hit.resourceId);
      setView('canvas');
      return true;
    }
  }
  if (hit.locator?.cfi && (hit.kind === 'book' || hit.kind === 'quote')) {
    if (openBookAtCfi(hit.path, hit.locator.cfi, hit.title, isExternalPath(hit.path))) {
      setView('canvas');
      return true;
    }
  }
  if (hit.locator?.page && (hit.kind === 'pdf' || hit.kind === 'quote')) {
    if (openPdfAtPage(hit.path, hit.locator.page, hit.title, isExternalPath(hit.path))) {
      setView('canvas');
      return true;
    }
  }
  const file = useLibrary.getState().files.find((candidate) => candidate.path === hit.path);
  if (file) {
    openFileOnCanvas(file);
    setView('canvas');
    return true;
  }
  // External files are usually registered in the library already; fall back to
  // opening them straight from their path when they are not listed yet.
  if ((hit.kind === 'pdf' || hit.kind === 'book' || hit.kind === 'note' || hit.kind === 'quote') && !hit.path.startsWith('resource:')) {
    const type: ResourceType = hit.kind === 'quote' ? (hit.locator?.cfi ? 'book' : 'pdf') : hit.kind;
    canvas.openResource({ type, title: hit.title, filePath: hit.path }, { isExternal: isExternalPath(hit.path) });
    setView('canvas');
    return true;
  }
  return false;
}


/** Ensure the file-text index has been built (desktop only; safe to call repeatedly). */
export function ensureSearchIndex(): void { ensureIndex(); }

/**
 * Searchable documents for the resources currently on one board: their own
 * text, cached extracted file text, and annotations for those files.
 */
export function canvasSearchDocs(workspaceId: string): SearchDoc[] {
  const workspace = useCanvas.getState().workspaces.find((item) => item.id === workspaceId);
  if (!workspace) return [];
  const paths = new Set(workspace.resources.map((resource) => resource.filePath).filter((path): path is string => !!path));
  return [
    ...resourceDocs(workspaceId).map(withLower),
    ...fileDocs(paths),
    ...quoteDocs(paths).map(withLower),
  ];
}
