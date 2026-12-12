import { discardPdfSaves, flushPdfSaves, waitForPdfSaves } from './pdf-saves';
import {
  createExternalNote,
  createNote,
  fileFingerprint,
  deleteWorkspaceFile,
  getDataDir,
  grantExternalPath,
  isTauri,
  readExternalFileBytes,
  readFileBytes,
  statExternalFile,
  readTextFile,
  renameExternalFile,
  renameWorkspaceFile,
  writeExternalCopy,
  writeFileBytes,
  writeTextFile,
  type StudyFile,
} from './tauri-commands';
import { extractPdfText, type ExtractedPdfText } from './pdf-engine';
import { BOOK_EXTENSIONS, extractBookText } from './book-engine';
import { baseName, extensionOf, isExternalPath, stripExtension } from './utils';
import { joinExternalPath, safeExternalName } from './external-paths';
import { useApp } from '@/store/app';
import { useCanvas, type AudioTrack, type OpenOptions, type OpenResourceInput, type ResourceType } from '@/store/canvas';
import { currentWorkspace } from '@/store/workspace-context';
import { useWorkspaceScopes, workspaceFileReferences } from '@/store/workspace-scopes';
import { confirmDialog, promptDialog } from '@/store/dialogs';
import { resolveWikiLink, useLibrary } from '@/store/library';
import { useNotes } from '@/store/notes';
import { useSettings } from '@/store/settings';
import { getTextEntry, setTextEntry } from './text-cache';
import { toast } from '@/store/toast';

export { BOOK_EXTENSIONS };
export { filePathsFromDataTransfer, joinExternalPath } from './external-paths';
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'];
export const NOTE_EXTENSIONS = ['md', 'markdown', 'mdx', 'txt', 'text'];
export const AUDIO_EXTENSIONS = ['mp3', 'mp4', 'm4a', 'm4b', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac', 'webm', 'aiff', 'aif', 'wma'];
export const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'mov', 'webm', 'ogv', 'avi', 'mkv', '3gp', 'wmv', 'flv', 'mpeg', 'mpg'];

const AUDIO_MEDIA_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg', mp4: 'audio/mp4', m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac',
  wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg; codecs=opus', flac: 'audio/flac',
  webm: 'audio/webm', aiff: 'audio/aiff', aif: 'audio/aiff', wma: 'audio/x-ms-wma',
};

/** The MIME type to hand an audio element for a file name, from its extension. */
export function audioMediaType(name: string): string {
  return AUDIO_MEDIA_TYPES[extensionOf(name)] ?? 'audio/mpeg';
}

export function resourceTypeFor(file: Pick<StudyFile, 'file_type' | 'name'>): ResourceType | null {
  switch (file.file_type) {
    case 'Pdf':
      return 'pdf';
    case 'Image':
      return 'image';
    case 'Book':
      return 'book';
    case 'Audio':
      return 'audiobook';
    case 'Markdown':
    case 'Text':
      return 'note';
    default: {
      const ext = extensionOf(file.name);
      if (ext === 'pdf') return 'pdf';
      if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
      if (NOTE_EXTENSIONS.includes(ext)) return 'note';
      if (BOOK_EXTENSIONS.includes(ext)) return 'book';
      if (VIDEO_EXTENSIONS.includes(ext)) return 'video';
      if (AUDIO_EXTENSIONS.includes(ext)) return 'audiobook';
      return null;
    }
  }
}

export function displayTitle(file: Pick<StudyFile, 'name' | 'file_type'>): string {
  return file.file_type === 'Markdown' || file.file_type === 'Audio' ? stripExtension(file.name) : file.name;
}

export function openFileOnCanvas(file: StudyFile, options: OpenOptions = {}): string | null {
  const type = resourceTypeFor(file);
  if (!type) {
    toast.warning('This file type cannot be opened on the canvas', file.name);
    return null;
  }
  const id = useCanvas.getState().openResource(
    {
      type,
      title: displayTitle(file),
      filePath: file.path,
      ...(type === 'audiobook'
        ? { tracks: [{ path: file.path, title: file.name, mediaType: audioMediaType(file.name) }] }
        : {}),
    },
    // Files kept outside the workspace are read in place through the external
    // file commands; workspace files go through the workspace ones.
    { ...options, isExternal: options.isExternal ?? isExternalPath(file.path) },
  );
  useSettings.getState().touchRecent(file.path);
  return id;
}

export async function addWebArticle(at?: { x: number; y: number }): Promise<string | null> {
  const url = await promptDialog({
    title: 'Add web article',
    label: 'Article URL',
    placeholder: 'https://example.com/article',
    confirmLabel: 'Open article',
    validate: (value) => {
      try {
        const parsed = new URL(value.trim());
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? null : 'Enter an HTTP or HTTPS web address.';
      } catch {
        return 'Enter a valid web address.';
      }
    },
  });
  if (!url?.trim()) return null;
  const parsed = new URL(url.trim());
  const id = useCanvas.getState().openResource(
    { type: 'article', title: parsed.hostname, articleUrl: parsed.href },
    { at, focusExisting: true },
  );
  return id;
}

function openImported(files: StudyFile[], at?: { x: number; y: number }) {
  files.forEach((file, index) => {
    const offset = index * 40;
    openFileOnCanvas(file, at ? { at: { x: at.x + offset, y: at.y + offset } } : {});
  });
}

/** Open a resource and record it in Recent files, whichever path opened it. */
function touchAndOpen(input: OpenResourceInput, options: OpenOptions): string {
  const id = useCanvas.getState().openResource(input, options);
  if (input.filePath) useSettings.getState().touchRecent(input.filePath);
  return id;
}

/**
 * Opens dragged/picked files at their original paths — nothing is copied into
 * app storage. Each file is referenced in place on the canvas and, via
 * `openResource`, in the library.
 */
export async function importPaths(paths: string[], at?: { x: number; y: number }): Promise<void> {
  if (paths.length === 0) return;
  await Promise.all(paths.map((path) => grantExternalPath(path).catch(() => undefined)));
  let skipped = 0;
  paths.forEach((path, index) => {
    const name = baseName(path);
    const type = resourceTypeFor({ file_type: 'Unknown', name });
    if (!type) {
      skipped += 1;
      return;
    }
    const title = type === 'note' || type === 'audiobook' ? stripExtension(name) : name;
    touchAndOpen(
      {
        type,
        title,
        filePath: path,
        ...(type === 'audiobook'
          ? { tracks: [{ path, title: name, mediaType: audioMediaType(name) }] }
          : {}),
      },
      { at: at ? { x: at.x + index * 40, y: at.y + index * 40 } : undefined, isExternal: true, focusExisting: false },
    );
  });
  if (skipped > 0) {
    toast.warning(
      `${skipped} file${skipped > 1 ? 's were' : ' was'} skipped`,
      'Only PDFs, e-books, images, videos, audio and text notes are supported.',
    );
  }
}

/**
 * Ensure files that have no original path (browser drops/pastes, generated
 * captures) land in a folder the user chose instead of app storage. Asked once;
 * if the user declines, app storage remains the fallback.
 */
export async function ensureCaptureFolder(options: { title: string; message: string }): Promise<string | null> {
  let settings = useSettings.getState();
  if (!settings.captureFolder && !settings.captureFolderAsked) {
    settings.update({ captureFolderAsked: true });
    const choose = await confirmDialog({
      title: options.title,
      message: options.message,
      confirmLabel: 'Choose folder',
      cancelLabel: 'Use app storage',
    });
    if (choose) {
      try {
        const { open: pickFolder } = await import('@tauri-apps/plugin-dialog');
        const folder = await pickFolder({ directory: true, multiple: false });
        if (typeof folder === 'string') {
          const clean = folder.replace(/[\\/]+$/, '');
          await grantExternalPath(clean).catch(() => undefined);
          useSettings.getState().update({ captureFolder: clean });
          toast.success('Folder saved', 'Files with no original path will go there from now on.');
        }
      } catch (error) {
        toast.error('Could not choose a folder', error);
      }
    }
    settings = useSettings.getState();
  }
  return settings.captureFolder || null;
}

export async function importBrowserFiles(files: File[], at?: { x: number; y: number }): Promise<StudyFile[]> {
  const imported: StudyFile[] = [];
  const folder = await ensureCaptureFolder({
    title: 'Where should dropped files be saved?',
    message: 'Files dropped or pasted from a browser have no original path on disk. Choose a folder to keep them in, or keep them in app storage.',
  });
  for (const file of files) {
    const ext = extensionOf(file.name);
    const isNote = NOTE_EXTENSIONS.includes(ext);
    const isBook = BOOK_EXTENSIONS.includes(ext);
    const isAudio = AUDIO_EXTENSIONS.includes(ext) || file.type.startsWith('audio/');
    const supported = ext === 'pdf' || isBook || IMAGE_EXTENSIONS.includes(ext) || isNote || isAudio || file.type.startsWith('image/');
    if (!supported) {
      toast.warning('Unsupported file', file.name);
      continue;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const baseName = file.name || `Pasted ${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
      let saved: StudyFile | null = null;
      if (folder) {
        const name = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${safeExternalName(baseName)}`;
        const target = joinExternalPath(folder, name);
        await writeExternalCopy(target, bytes);
        saved = await statExternalFile(target);
        if (saved) toast.success('Saved to your folder', saved.path);
      } else {
        saved = await writeFileBytes({ dir: isNote ? 'notes' : 'documents', name: baseName, unique: true }, bytes);
      }
      if (saved) {
        useLibrary.getState().upsert(saved);
        imported.push(saved);
      }
    } catch (error) {
      toast.error(`Could not import ${file.name}`, error);
    }
  }
  openImported(imported, at);
  return imported;
}

export async function pickAndImport(kind: 'pdf' | 'image' | 'note' | 'audiobook' | 'video' | 'any', at?: { x: number; y: number }) {
  if (!isTauri()) {
    toast.warning('Importing files requires the desktop app');
    return;
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  const filters =
    kind === 'pdf'
      ? [{ name: 'PDF', extensions: ['pdf'] }]
      : kind === 'image'
        ? [{ name: 'Images', extensions: IMAGE_EXTENSIONS }]
        : kind === 'note'
          ? [{ name: 'Notes', extensions: NOTE_EXTENSIONS }]
          : kind === 'audiobook'
            ? [{ name: 'Audio files', extensions: AUDIO_EXTENSIONS }]
            : kind === 'video'
              ? [{ name: 'Video files', extensions: VIDEO_EXTENSIONS }]
            : [{ name: 'Study files', extensions: ['pdf', ...BOOK_EXTENSIONS, ...IMAGE_EXTENSIONS, ...NOTE_EXTENSIONS, ...AUDIO_EXTENSIONS, ...VIDEO_EXTENSIONS] }];
  const selection = await open({ multiple: true, filters });
  if (!selection) return;
  const paths = Array.isArray(selection) ? selection : [selection];
  await Promise.all(paths.map((path) => grantExternalPath(path).catch(() => undefined)));
  if (kind === 'pdf') {
    for (const path of paths) {
      const title = baseName(path);
      touchAndOpen(
        { type: 'pdf', title, filePath: path },
        { at, isExternal: true, focusExisting: false },
      );
    }
    return;
  }
  if (kind === 'audiobook') {
    const tracks: AudioTrack[] = paths.map((path) => {
      const title = path.split(/[\\/]/).pop() || 'Audio track';
      const ext = extensionOf(title);
      return { path, title, mediaType: AUDIO_MEDIA_TYPES[ext] ?? 'application/octet-stream' };
    });
    if (tracks.length > 0) {
      touchAndOpen(
        { type: 'audiobook', title: tracks.length === 1 ? tracks[0].title : stripExtension(tracks[0].title), filePath: tracks[0].path, tracks },
        { at, isExternal: true, focusExisting: false },
      );
    }
    return;
  }
  if (kind === 'video') {
    for (const path of paths) {
      const title = path.split(/[\\/]/).pop() || 'Video';
      touchAndOpen({ type: 'video', title, filePath: path }, { at, isExternal: true, focusExisting: false });
    }
    return;
  }
  await importPaths(paths, at);
}

/**
 * The folder new notes go to: the user's chosen notes folder, or a one-time
 * folder picker (persisted afterwards) exactly like the recording flow. The
 * picker defaults to the workspace notes folder but may be anywhere on disk.
 */
export async function resolveNoteFolder(): Promise<string | null> {
  const settings = useSettings.getState();
  if (settings.noteFolder) return settings.noteFolder;
  if (!isTauri()) {
    toast.warning('Creating notes requires the desktop app');
    return null;
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  let defaultPath: string | undefined;
  try {
    defaultPath = `${(await getDataDir()).replace(/[\\/]+$/, '')}/notes`;
  } catch {
    defaultPath = undefined;
  }
  const picked = await open({
    directory: true,
    multiple: false,
    title: 'Choose where new notes are saved',
    defaultPath,
  });
  if (typeof picked !== 'string') return null;
  await grantExternalPath(picked).catch(() => undefined);
  settings.update({ noteFolder: picked });
  return picked;
}

export async function createNewNote(
  options: { at?: { x: number; y: number }; content?: string; title?: string; near?: string; directory?: string } = {},
) {
  try {
    const title = options.title?.trim() || 'Untitled';
    const content = options.content ?? `# ${title}\n\n`;
    const directory = options.directory ?? await resolveNoteFolder();
    if (!directory) return null;
    // The note is created in the chosen folder — never copied into the
    // workspace — and referenced there by the library and the canvas.
    const file = await createExternalNote(directory, title, content);
    useCanvas.getState().openResource(
      { type: 'note', title: displayTitle(file), filePath: file.path },
      { at: options.at, near: options.near, focusExisting: false, isExternal: true },
    );
    return file;
  } catch (error) {
    toast.error('Could not create the note', error);
    return null;
  }
}

export async function openWikiLink(target: string, near?: string) {
  const library = useLibrary.getState();
  const files = library.loaded ? library.files : await library.refresh();
  const file = resolveWikiLink(files, target);
  useApp.getState().setView('canvas');
  if (file) {
    openFileOnCanvas(file, near ? { near } : {});
    return;
  }
  const create = await confirmDialog({
    title: `Create “${target}”?`,
    message: 'There is no note with this name yet. Create it now?',
    confirmLabel: 'Create note',
  });
  if (create) await createNewNote({ title: target, near });
}

export async function renameFile(path: string, newName: string): Promise<StudyFile | null> {
  const trimmed = newName.trim();
  if (!trimmed) return null;
  try {
    const notes = useNotes.getState();
    if (notes.buffers[path]?.dirty) await notes.save(path);
    await flushPdfSaves(path);
    // Prevent a late save from re-adding the old path after the rename.
    notes.invalidate(path);
    const file = isExternalPath(path)
      ? await renameExternalFile(path, trimmed)
      : await renameWorkspaceFile(path, trimmed);
    if (file.path !== path) {
      discardPdfSaves(path);
      notes.move(path, file.path);
      if (isExternalPath(file.path)) {
        useLibrary.getState().replaceExternal(path, file);
      } else {
        useLibrary.getState().replace(path, file);
      }
      const settings = useSettings.getState();
      const scope = useWorkspaceScopes.getState().get(currentWorkspace());
      const opened = scope.recentFiles[path];
      settings.forgetRecent(path);
      if (opened) settings.touchRecent(file.path);
      if (settings.noteClip.lastNote === path) settings.updateNoteClip({ lastNote: file.path });
      // Tags, star and private note follow the file; so do capture-note refs.
      settings.moveFileMeta(path, file.path);
      if (settings.inboxNotePath === path || settings.captureNotes.some((note) => note.path === path)) {
        settings.update({
          inboxNotePath: settings.inboxNotePath === path ? file.path : settings.inboxNotePath,
          captureNotes: settings.captureNotes.map((note) => (note.path === path ? { ...note, path: file.path } : note)),
        });
      }
    } else {
      useLibrary.getState().upsert(file);
    }
    useCanvas.getState().replaceFilePath(path, file.path, displayTitle(file));
    return file;
  } catch (error) {
    toast.error('Rename failed', error);
    return null;
  }
}

/** Keep tag facets and star counts in sync with the remaining library files. */
function pruneMetadata(): void {
  const settings = useSettings.getState();
  settings.pruneFileMeta([...useLibrary.getState().files.map((file) => file.path), ...settings.externalFiles]);
}

export async function deleteFile(path: string): Promise<boolean> {
  try {
    discardPdfSaves(path);
    await waitForPdfSaves(path);
    const workspaceId = currentWorkspace();
    const scopes = useWorkspaceScopes.getState();
    const referencedBy = new Set([
      ...workspaceFileReferences(scopes.scopes, path),
      ...useCanvas
        .getState()
        .workspaces.filter((workspace) => workspace.resources.some((resource) => resource.filePath === path || resource.source?.filePath === path))
        .map((workspace) => workspace.id),
    ]);
    const shared = [...referencedBy].filter((id) => id !== workspaceId);
    if (isExternalPath(path)) {
      // Files outside the workspace stay on the user's device; only the
      // library reference to them is removed.
      useCanvas.getState().closeByFilePathInWorkspace(workspaceId, path);
      useLibrary.getState().removeExternal(path);
      useNotes.getState().drop(path);
      useSettings.getState().forgetRecent(path);
      pruneMetadata();
      return true;
    }
    if (shared.length > 0) {
      // A managed file is still physically shared by the app. Removing the
      // active workspace's reference is safe; deleting it would break the
      // other projects that still use it.
      useCanvas.getState().closeByFilePathInWorkspace(workspaceId, path);
      useLibrary.getState().remove(path);
      useNotes.getState().drop(path);
      useSettings.getState().forgetRecent(path);
      pruneMetadata();
      toast.info('Removed from this workspace', `The file is still used by ${shared.length} other workspace${shared.length === 1 ? '' : 's'}.`);
      return true;
    }
    await deleteWorkspaceFile(path);
    useCanvas.getState().closeByFilePathInWorkspace(workspaceId, path);
    useLibrary.getState().remove(path);
    useNotes.getState().drop(path);
    useSettings.getState().forgetRecent(path);
    pruneMetadata();
    return true;
  } catch (error) {
    toast.error('Delete failed', error);
    return false;
  }
}

function parentDirectoryOf(path: string): string {
  const cleaned = path.replace(/[\\/]+$/, '');
  const index = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
  return index > 0 ? cleaned.slice(0, index) : cleaned;
}

export async function revealInExplorer(path: string): Promise<void> {
  if (!isTauri()) return;
  try {
    const { open } = await import('@tauri-apps/plugin-shell');
    await open(parentDirectoryOf(path));
  } catch (error) {
    toast.error('Could not open the file location', error);
  }
}

export async function migrateInlineNotes(): Promise<void> {
  const { workspaces } = useCanvas.getState();
  for (const workspace of workspaces) {
    for (const resource of workspace.resources) {
      if (resource.type !== 'note' || resource.content === undefined) continue;
      try {
        let path = resource.filePath;
        if (path) {
          const saved = await writeTextFile(path, resource.content);
          const scopes = useWorkspaceScopes.getState();
          const scope = scopes.get(workspace.id);
          if (!scope.files.includes(saved.path)) scopes.set(workspace.id, { files: [...scope.files, saved.path] });
          useNotes.getState().reset(path, resource.content);
        } else {
          const file = await createNote(stripExtension(resource.title) || 'Untitled', resource.content);
          const scopes = useWorkspaceScopes.getState();
          const scope = scopes.get(workspace.id);
          if (!scope.files.includes(file.path)) scopes.set(workspace.id, { files: [...scope.files, file.path] });
          path = file.path;
        }
        useCanvas.getState().patchResourceIn(workspace.id, resource.id, {
          filePath: path,
          content: undefined,
          title: stripExtension(baseName(path)),
        });
      } catch {
        continue;
      }
    }
  }
  await useLibrary.getState().reloadForWorkspace();
}

/**
 * Catch-up for external files opened before the library referenced them in
 * place: every canvas resource whose file lives outside the workspace is
 * registered in the library at its own path — nothing is copied — so it shows
 * up in the library like everything opened from now on.
 */
export async function registerExternalResources(): Promise<void> {
  const { workspaces } = useCanvas.getState();
  for (const workspace of workspaces) {
    const scopes = useWorkspaceScopes.getState();
    const scope = scopes.get(workspace.id);
    const paths = new Set(scope.externalFiles);
    for (const resource of workspace.resources) {
      if (!resource.isExternal || !resource.filePath || !isExternalPath(resource.filePath)) continue;
      try {
        if (await statExternalFile(resource.filePath)) paths.add(resource.filePath);
      } catch {
        continue;
      }
    }
    const externalFiles = [...paths];
    const files = [...new Set([...scope.files, ...externalFiles])];
    if (externalFiles.length !== scope.externalFiles.length || files.length !== scope.files.length) {
      scopes.set(workspace.id, { externalFiles, files });
    }
  }
  // The active library refreshes after registration, without temporarily
  // changing the global workspace context during asynchronous work.
  await useLibrary.getState().reloadForWorkspace();
}

export interface DocumentText {
  name: string;
  text: string;
  pageCount?: number;
  truncated: boolean;
}

export interface ReadDocumentTextOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  languages?: string;
}

async function fingerprintHash(path: string): Promise<string | null> {
  try {
    return (await fileFingerprint(path)).hash;
  } catch {
    return null;
  }
}

/** OCR an image file's bytes (full text, uncapped); failures degrade to ''. */
async function ocrImageBytes(
  bytes: Uint8Array,
  ext: string,
  options: ReadDocumentTextOptions,
): Promise<string> {
  try {
    const { ocrImage, imageMimeForExtension } = await import('./ocr');
    const blob = new Blob([bytes as BlobPart], { type: imageMimeForExtension(ext) });
    return await ocrImage(blob, { languages: options.languages, signal: options.signal });
  } catch {
    return '';
  }
}

export async function readDocumentText(
  path: string,
  maxChars = 40_000,
  options: ReadDocumentTextOptions = {},
): Promise<DocumentText> {
  const name = baseName(path);
  const ext = extensionOf(name);
  const languages = options.languages ?? useSettings.getState().ocrLanguage ?? 'eng';
  const ocrOptions = { languages, signal: options.signal, onProgress: options.onProgress };
  const cacheable = ext === 'pdf' || IMAGE_EXTENSIONS.includes(ext) || BOOK_EXTENSIONS.includes(ext);
  const fp = cacheable ? await fingerprintHash(path) : null;

  // A complete extraction cached under this exact file hash (e.g. from an
  // earlier OCR pass) is reused instead of re-reading/re-OCRing the file.
  if (fp) {
    const cached = getTextEntry(path);
    if (cached?.complete && cached.fp === fp && cached.text) {
      return { name, text: cached.text.slice(0, maxChars), pageCount: cached.pageCount, truncated: cached.text.length > maxChars };
    }
  }
  const storeComplete = (text: string, meta: { kind: string; title: string; pageCount?: number }) => {
    if (fp) setTextEntry(path, `${path}|${fp}`, text, { ...meta, fp, complete: true });
  };

  if (isExternalPath(path)) {
    // Files referenced in place are read through the external file commands,
    // extracted exactly like their workspace counterparts.
    const bytes = await readExternalFileBytes(path);
    if (ext === 'pdf') {
      const extracted: ExtractedPdfText = await extractPdfText(bytes, maxChars, ocrOptions);
      if (!extracted.truncated) storeComplete(extracted.text, { kind: 'pdf', title: stripExtension(name), pageCount: extracted.pageCount });
      return { name, text: extracted.text, pageCount: extracted.pageCount, truncated: extracted.truncated };
    }
    if (BOOK_EXTENSIONS.includes(ext)) {
      const extracted = await extractBookText(bytes, name, maxChars, ocrOptions);
      if (!extracted.truncated) storeComplete(extracted.text, { kind: 'book', title: stripExtension(name) });
      return { name, text: extracted.text, truncated: extracted.truncated };
    }
    if (IMAGE_EXTENSIONS.includes(ext)) {
      const full = await ocrImageBytes(bytes, ext, ocrOptions);
      storeComplete(full, { kind: 'note', title: stripExtension(name) });
      return { name, text: full.slice(0, maxChars), truncated: full.length > maxChars };
    }
    const text = new TextDecoder().decode(bytes).replace(/\r\n?/g, '\n');
    return { name, text: text.slice(0, maxChars), truncated: text.length > maxChars };
  }
  if (ext === 'pdf') {
    const bytes = await readFileBytes(path);
    const extracted: ExtractedPdfText = await extractPdfText(bytes, maxChars, ocrOptions);
    if (!extracted.truncated) storeComplete(extracted.text, { kind: 'pdf', title: stripExtension(name), pageCount: extracted.pageCount });
    return { name, text: extracted.text, pageCount: extracted.pageCount, truncated: extracted.truncated };
  }
  if (BOOK_EXTENSIONS.includes(ext)) {
    const bytes = await readFileBytes(path);
    const extracted = await extractBookText(bytes, name, maxChars, ocrOptions);
    if (!extracted.truncated) storeComplete(extracted.text, { kind: 'book', title: stripExtension(name) });
    return { name, text: extracted.text, truncated: extracted.truncated };
  }
  if (IMAGE_EXTENSIONS.includes(ext)) {
    const bytes = await readFileBytes(path);
    const full = await ocrImageBytes(bytes, ext, ocrOptions);
    storeComplete(full, { kind: 'note', title: stripExtension(name) });
    return { name, text: full.slice(0, maxChars), truncated: full.length > maxChars };
  }
  const buffer = useNotes.getState().buffers[path];
  const text = buffer && buffer.status === 'ready' ? buffer.content : await readTextFile(path);
  return { name, text: text.slice(0, maxChars), truncated: text.length > maxChars };
}
