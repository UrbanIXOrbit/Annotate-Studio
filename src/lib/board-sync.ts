/** Board snapshot written to disk. Kept here so the save path can be tested in isolation. */
export interface BoardShape<R> {
  id: string;
  name: string;
  resources: R[];
  connectors: unknown[];
  groups: unknown[];
  regions?: unknown[];
  presentationStops?: unknown[];
  stacks?: unknown[];
  commentThreads?: unknown[];
  view: unknown;
}

export interface BoardSyncState<R, B extends BoardShape<R>> {
  boards: Record<string, B[]>;
  activeWorkspaceId: string;
  activeBoardId: string;
  workspaces: Array<{
    id: string;
    resources: R[];
    connectors: unknown[];
    groups: unknown[];
    regions?: unknown[];
    presentationStops?: unknown[];
    stacks?: unknown[];
    commentThreads?: unknown[];
    view: unknown;
  }>;
}

/**
 * Refresh every workspace's board snapshot from its live workspace before saving.
 * Actions like relinking a file can edit workspaces that are not currently active;
 * without this, visiting (or reloading) that workspace restores the stale snapshot
 * and silently discards the edit.
 */
export function boardsForSave<R, B extends BoardShape<R>>(state: BoardSyncState<R, B>): Record<string, B[]> {
  const boards = { ...state.boards };
  for (const workspace of state.workspaces) {
    const list = boards[workspace.id] ?? [];
    if (list.length === 0) continue;
    // Same board `switchWorkspace` would load for this workspace.
    const board = list.find((entry) => entry.id === state.activeBoardId) ?? list[0];
    boards[workspace.id] = list.map((entry) => entry.id === board.id
      ? {
          ...entry,
          resources: workspace.resources,
          connectors: workspace.connectors,
          groups: workspace.groups,
          ...(workspace.regions === undefined ? {} : { regions: workspace.regions }),
          ...(workspace.presentationStops === undefined ? {} : { presentationStops: workspace.presentationStops }),
          ...(workspace.stacks === undefined ? {} : { stacks: workspace.stacks }),
          ...(workspace.commentThreads === undefined ? {} : { commentThreads: workspace.commentThreads }),
          view: workspace.view,
        }
      : entry);
  }
  return boards;
}
