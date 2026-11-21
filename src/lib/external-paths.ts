/** Join a user-chosen folder and a file name using the platform's separator. */
export function joinExternalPath(folder: string, name: string): string {
  const clean = folder.replace(/[\\/]+$/, '');
  const separator = /\\/.test(clean) && !clean.includes('/') ? '\\' : '/';
  return `${clean}${separator}${name}`;
}

/** Strip characters that are unsafe in file names on common filesystems. */
export function safeExternalName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 180) || 'Untitled';
}

/**
 * Recover real file paths from an HTML5 drop when the drag carried a `file://`
 * URI (e.g. a local file page or a file manager that reached the webview).
 * Browser-origin blobs carry no URI — those must be materialized instead.
 */
export function filePathsFromDataTransfer(data: DataTransfer | null): string[] {
  if (!data) return [];
  const paths: string[] = [];
  for (const type of ['text/uri-list', 'text/plain']) {
    let text = '';
    try {
      text = data.getData(type);
    } catch {
      continue;
    }
    for (const line of text.split(/\r?\n/)) {
      const value = line.trim();
      if (!value || value.startsWith('#') || !/^file:\/\//i.test(value)) continue;
      try {
        const url = new URL(value);
        let path = decodeURIComponent(url.pathname);
        if (/^\/[A-Za-z]:/.test(path)) path = path.slice(1).replace(/\//g, '\\');
        if (path && !paths.includes(path)) paths.push(path);
      } catch {
        // Ignore malformed URIs.
      }
    }
  }
  return paths;
}
