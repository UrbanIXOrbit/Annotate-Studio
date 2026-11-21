/** The small subset of workspace scope data used to decide whether a file is shared. */
export interface WorkspacePathScope {
  files: string[];
  externalFiles: string[];
}

/** Return every logical workspace that owns or references a path. */
export function workspaceFileReferences<T extends WorkspacePathScope>(scopes: Record<string, T>, path: string): string[] {
  return Object.entries(scopes)
    .filter(([, scope]) => scope.files.includes(path) || scope.externalFiles.includes(path))
    .map(([id]) => id);
}
