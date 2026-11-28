import { create } from 'zustand';

export type LibraryMode = 'cards' | 'kanban' | 'groups';
export type LibraryGroupKind = `tag` | `book` | `prop:${string}`;
export type LibrarySort = 'title' | 'starred' | 'source';

interface LibraryState {
  /** Workspace the id-bound fields below belong to. */
  workspaceId: string | null;
  mode: LibraryMode;
  query: string;
  sort: LibrarySort;
  starredOnly: boolean;
  groupBy: LibraryGroupKind;
  selected: string[];
  groupFilter: string | null;
}

interface LibraryActions {
  /** Reset id-bound state when the active workspace changes; keep view preferences. */
  syncWorkspace: (workspaceId: string) => void;
  setMode: (mode: LibraryMode) => void;
  setQuery: (query: string) => void;
  setSort: (sort: LibrarySort) => void;
  setStarredOnly: (value: boolean) => void;
  setGroupBy: (kind: LibraryGroupKind) => void;
  setSelected: (ids: string[]) => void;
  toggleSelected: (id: string) => void;
  toggleMany: (ids: string[]) => void;
  setGroupFilter: (id: string | null) => void;
  clearFilters: () => void;
}

export type CardLibraryStore = LibraryState & LibraryActions;

const DEFAULTS: Omit<LibraryState, 'workspaceId'> = {
  mode: 'cards',
  query: '',
  sort: 'title',
  starredOnly: false,
  groupBy: 'prop:Status',
  selected: [],
  groupFilter: null,
};

export const useCardLibrary = create<CardLibraryStore>((set) => ({
  workspaceId: null,
  ...DEFAULTS,
  syncWorkspace: (workspaceId) => set((state) =>
    state.workspaceId === workspaceId
      ? state
      : { ...state, workspaceId, selected: [], groupFilter: null },
  ),
  setMode: (mode) => set({ mode }),
  setQuery: (query) => set({ query }),
  setSort: (sort) => set({ sort }),
  setStarredOnly: (starredOnly) => set({ starredOnly }),
  setGroupBy: (groupBy) => set({ groupBy }),
  setSelected: (selected) => set({ selected }),
  toggleSelected: (id) => set((state) => ({
    selected: state.selected.includes(id)
      ? state.selected.filter((item) => item !== id)
      : [...state.selected, id],
  })),
  toggleMany: (ids) => set((state) => {
    const allSelected = ids.length > 0 && ids.every((id) => state.selected.includes(id));
    return {
      selected: allSelected
        ? state.selected.filter((id) => !ids.includes(id))
        : [...new Set([...state.selected, ...ids])],
    };
  }),
  setGroupFilter: (groupFilter) => set({ groupFilter }),
  clearFilters: () => set({ query: '', starredOnly: false, groupFilter: null }),
}));
