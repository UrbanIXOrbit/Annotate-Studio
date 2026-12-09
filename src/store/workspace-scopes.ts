import { create } from 'zustand';
import { createSaver } from '@/lib/persist';
import { toast } from '@/store/toast';
import { useSettings } from '@/store/settings';
import { ALL_GROUPS, type KindGroup } from '@/lib/annotations';
import { isTauri, loadWorkspaceScopes, saveWorkspaceScopes } from '@/lib/tauri-commands';
import type { FileMeta, SavedCollection } from '@/lib/library-metadata';
import type { BookState } from '@/store/annotations';
export { workspaceFileReferences } from '@/lib/workspace-references';

export interface LibraryScope {
  folders: string[];
  tags: string[];
  enabled: boolean;
}

export interface LibraryView {
  query: string;
  filter: string;
  sort: string;
  tagFilter: string[];
  starredOnly: boolean;
  activeCollectionId: string | null;
}

export interface AnnotationView {
  selected: string;
  groups: Record<KindGroup, boolean>;
  query: string;
  hideEmpty: boolean;
}

/** Everything a workspace owns. Physical files stay where the user keeps them. */
export interface WorkspaceScope {
  library: LibraryScope;
  libraryView: LibraryView;
  annotations: AnnotationView;
  /** Absolute paths registered in this workspace's library. */
  externalFiles: string[];
  /** Tags, stars and private notes for this workspace's files. */
  fileMeta: Record<string, FileMeta>;
  /** Saved library searches for this workspace. */
  collections: SavedCollection[];
  /** Recently opened times for this workspace. */
  recentFiles: Record<string, number>;
  /** Annotation scan results for this workspace's books. */
  books: Record<string, BookState>;
  /** Paths of files owned by this workspace (relative or absolute). */
  files: string[];
  /** Whether the legacy library has been seeded into this workspace. */
  seeded: boolean;
}

function blank(): WorkspaceScope {
  return {
    library: { folders: [], tags: [], enabled: false },
    libraryView: {
      query: '',
      filter: 'all',
      sort: 'recent',
      tagFilter: [],
      starredOnly: false,
      activeCollectionId: null,
    },
    annotations: { selected: 'all', groups: { ...ALL_GROUPS }, query: '', hideEmpty: true },
    externalFiles: [],
    fileMeta: {},
    collections: [],
    recentFiles: {},
    books: {},
    files: [],
    seeded: false,
  };
}

interface ScopeStore {
  hydrated: boolean;
  /** Saved scopes could not be read; writes are suspended to protect the file. */
  loadFailed: boolean;
  allWorkspaces: boolean;
  setAllWorkspaces: (value: boolean) => void;
  scopes: Record<string, WorkspaceScope>;
  hydrate: () => Promise<void>;
  get: (workspaceId: string) => WorkspaceScope;
  set: (workspaceId: string, patch: Partial<WorkspaceScope>) => void;
  setLibrary: (workspaceId: string, patch: Partial<LibraryScope>) => void;
  setLibraryView: (workspaceId: string, patch: Partial<LibraryView>) => void;
  setAnnotations: (workspaceId: string, patch: Partial<AnnotationView>) => void;
  forget: (workspaceId: string) => void;
  /** Move a file's ownership and its metadata/annotations to another workspace. */
  moveFile: (path: string, fromId: string, toId: string) => void;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;
const bool = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;
const strList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
const numMap = (value: unknown): Record<string, number> => {
  if (!isObject(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] =>
      typeof entry[1] === 'number' && Number.isFinite(entry[1]),
    ),
  );
};

/** Validate nested persisted data so a corrupt scope file cannot crash views. */
function sanitizeScope(data: Record<string, unknown>, base: WorkspaceScope): WorkspaceScope {
  const library = isObject(data.library) ? data.library : {};
  const libraryView = isObject(data.libraryView) ? data.libraryView : {};
  const annotations = isObject(data.annotations) ? data.annotations : {};
  const groups = isObject(annotations.groups) ? annotations.groups : {};
  const fileMeta = isObject(data.fileMeta) ? data.fileMeta : {};
  const books = isObject(data.books) ? data.books : {};
  const meta: WorkspaceScope['fileMeta'] = {};
  for (const [path, raw] of Object.entries(fileMeta)) {
    if (!isObject(raw)) continue;
    meta[path] = {
      tags: strList(raw.tags),
      ...(typeof raw.starred === 'boolean' ? { starred: raw.starred } : {}),
      ...(typeof raw.note === 'string' ? { note: raw.note } : {}),
    };
  }
  const scanned: WorkspaceScope['books'] = {};
  for (const [path, raw] of Object.entries(books)) {
    if (!isObject(raw) || typeof raw.key !== 'string') continue;
    const status = raw.status === 'scanning' || raw.status === 'done' || raw.status === 'error'
      ? raw.status
      : 'error';
    const item: WorkspaceScope['books'][string] = { key: raw.key, status };
    if (isObject(raw.data) && typeof raw.data.path === 'string' && Array.isArray(raw.data.entries)) {
      item.data = raw.data as unknown as NonNullable<typeof item.data>;
    }
    if (typeof raw.error === 'string') item.error = raw.error;
    scanned[path] = item;
  }
  const collectionList: WorkspaceScope['collections'] = [];
  if (Array.isArray(data.collections)) {
    for (const raw of data.collections) {
      if (isObject(raw) && typeof raw.id === 'string' && typeof raw.name === 'string' && isObject(raw.criteria)) {
        collectionList.push(raw as unknown as SavedCollection);
      }
    }
  }
  return {
    library: {
      folders: strList(library.folders),
      tags: strList(library.tags),
      enabled: bool(library.enabled, base.library.enabled),
    },
    libraryView: {
      query: str(libraryView.query, base.libraryView.query),
      filter: str(libraryView.filter, base.libraryView.filter),
      sort: str(libraryView.sort, base.libraryView.sort),
      tagFilter: strList(libraryView.tagFilter),
      starredOnly: bool(libraryView.starredOnly, base.libraryView.starredOnly),
      activeCollectionId: typeof libraryView.activeCollectionId === 'string' ? libraryView.activeCollectionId : null,
    },
    annotations: {
      selected: str(annotations.selected, base.annotations.selected),
      groups: Object.fromEntries(
        Object.keys(ALL_GROUPS).map((key) => [key, bool(groups[key], ALL_GROUPS[key as KindGroup])]),
      ) as Record<KindGroup, boolean>,
      // Search text is transient UI state; never restore it from disk.
      query: '',
      hideEmpty: bool(annotations.hideEmpty, base.annotations.hideEmpty),
    },
    externalFiles: strList(data.externalFiles),
    fileMeta: meta,
    collections: collectionList,
    recentFiles: numMap(data.recentFiles),
    books: scanned,
    files: strList(data.files),
    seeded: data.seeded === true,
  };
}

const load = async (): Promise<Record<string, WorkspaceScope> | null> => {
  if (!isTauri()) return {};
  try {
    const raw = await loadWorkspaceScopes();
    if (!raw || typeof raw !== 'object') return {};
    const result: Record<string, WorkspaceScope> = {};
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      result[id] = sanitizeScope(value as Record<string, unknown>, blank());
    }
    return result;
  } catch {
    return null;
  }
};

const saver = createSaver<Record<string, WorkspaceScope>>(
  (value) => saveWorkspaceScopes(value),
  400,
);

export const useWorkspaceScopes = create<ScopeStore>((set, getState) => ({
  hydrated: false,
  loadFailed: false,
  allWorkspaces: false,
  setAllWorkspaces: (allWorkspaces) => set({ allWorkspaces }),
  scopes: {},
  hydrate: async () => {
    if (getState().hydrated) return;
    const loaded = await load();
    if (loaded === null) {
      set({ scopes: {}, hydrated: true, loadFailed: true });
      toast.error(
        'Workspace data could not be read',
        'Workspace organisation changes will not be saved until restart. Your original data was kept on disk.',
      );
      return;
    }
    // Migrate the legacy global library data into the default workspace once.
    if (Object.keys(loaded).length === 0) {
      const settings = useSettings.getState();
      loaded['default'] = {
        ...blank(),
        externalFiles: [...settings.externalFiles],
        fileMeta: { ...settings.fileMeta },
        collections: [...settings.collections],
        recentFiles: { ...settings.recentFiles },
      };
    }
    set({ scopes: loaded, hydrated: true, loadFailed: false });
  },
  get: (workspaceId) => getState().scopes[workspaceId] ?? blank(),
  set: (workspaceId, patch) =>
    set((state) => {
      const current = state.scopes[workspaceId] ?? blank();
      const scopes = { ...state.scopes, [workspaceId]: { ...current, ...patch } };
      if (!state.loadFailed) saver.schedule(scopes);
      return { scopes };
    }),
  setLibrary: (workspaceId, patch) =>
    getState().set(workspaceId, { library: { ...getState().get(workspaceId).library, ...patch } }),
  setLibraryView: (workspaceId, patch) =>
    getState().set(workspaceId, { libraryView: { ...getState().get(workspaceId).libraryView, ...patch } }),
  setAnnotations: (workspaceId, patch) =>
    getState().set(workspaceId, { annotations: { ...getState().get(workspaceId).annotations, ...patch } }),
  moveFile: (path, fromId, toId) =>
    set((state) => {
      if (fromId === toId || !state.scopes[fromId] || !state.scopes[toId]) return state;
      const from = state.scopes[fromId];
      const to = state.scopes[toId];
      if (!from.files.includes(path) && !from.externalFiles.includes(path)) return state;
      const nextFrom = {
        ...from,
        files: from.files.filter((entry) => entry !== path),
        externalFiles: from.externalFiles.filter((entry) => entry !== path),
        fileMeta: Object.fromEntries(Object.entries(from.fileMeta).filter(([key]) => key !== path)),
        books: Object.fromEntries(Object.entries(from.books).filter(([key]) => key !== path)),
        recentFiles: Object.fromEntries(Object.entries(from.recentFiles).filter(([key]) => key !== path)),
      };
      const nextTo = {
        ...to,
        files: [...to.files.filter((entry) => entry !== path), path],
        externalFiles: [...to.externalFiles.filter((entry) => entry !== path), ...(from.externalFiles.includes(path) ? [path] : [])],
        fileMeta: { ...to.fileMeta, ...(from.fileMeta[path] ? { [path]: from.fileMeta[path] } : {}) },
        books: { ...to.books, ...(from.books[path] ? { [path]: from.books[path] } : {}) },
        recentFiles: { ...to.recentFiles, ...(from.recentFiles[path] !== undefined ? { [path]: from.recentFiles[path] } : {}) },
      };
      const scopes = { ...state.scopes, [fromId]: nextFrom, [toId]: nextTo };
      if (!state.loadFailed) saver.schedule(scopes);
      return { scopes };
    }),
  forget: (workspaceId) =>
    set((state) => {
      if (!(workspaceId in state.scopes)) return state;
      const scopes = { ...state.scopes };
      delete scopes[workspaceId];
      if (!state.loadFailed) saver.schedule(scopes);
      return { scopes };
    }),
}));
