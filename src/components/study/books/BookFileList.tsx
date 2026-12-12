'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useBooks, type BookFile } from '@/store/books';
import { toast } from '@/store/toast';
import { RowMenu } from './RowMenu';
import {
  beginBooksDrag,
  booksClickSuppressed,
  isBooksDragBlockedTarget,
  isFolderInSubtree,
  useBooksDropTarget,
} from './dnd';
import {
  Upload,
  Plus,
  FileText,
  File,
  Image as ImageIcon,
  Trash2,
  Pencil,
  ExternalLink,
  FolderOpen,
  LayoutGrid,
  FileSearch,
  FileQuestion,
  Copy,
  Scissors,
  ClipboardPaste,
  BookMarked,
  RefreshCw,
  LibraryBig,
  AlertTriangle,
  CheckCircle2,
  X,
} from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { grantExternalPath, openExternalFile, revealExternalFile } from '@/lib/tauri-commands';
import { appConfirm } from '@/lib/ui-dialogs';
import { isCitationCapable } from '@/lib/book-citations';
import { CitationsDialog } from './CitationsDialog';
import { BibliographyDialog } from './BibliographyDialog';
import { AddCitationDialog } from './AddCitationDialog';
import ImportBibtexDialog from './ImportBibtexDialog';
import ZoteroSyncDialog from './ZoteroSyncDialog';
import { openBookFileOnCanvas } from './canvas-open';
import { useBooksVirtualRows } from './useVirtualRows';
import { IMAGE_EXTENSIONS, NOTE_EXTENSIONS } from '@/lib/workspace-actions';
import { cn, formatBytes, isExternalPath } from '@/lib/utils';

const DOC_EXTENSIONS = ['docx', 'doc', 'odt', 'epub', 'mobi', 'rtf'];

function toneForExtension(extension: string): string {
  const ext = extension.toLowerCase();
  if (ext === 'pdf') return 'tone-red';
  if (NOTE_EXTENSIONS.includes(ext)) return 'tone-blue';
  if (IMAGE_EXTENSIONS.includes(ext)) return 'tone-green';
  if (DOC_EXTENSIONS.includes(ext)) return 'tone-violet';
  return 'tone-slate';
}

function FileIcon({ extension }: { extension: string }) {
  const ext = extension.toLowerCase();
  if (IMAGE_EXTENSIONS.includes(ext)) return <ImageIcon size={16} />;
  if (ext === 'pdf' || NOTE_EXTENSIONS.includes(ext) || DOC_EXTENSIONS.includes(ext)) return <FileText size={16} />;
  return <File size={16} />;
}

function FileRow({
  file,
  selected,
  cut,
  missing,
  searching,
  dropLocation,
  wantRename,
  onRenameOpened,
  onAddCitation,
  onSelectRow,
  onToggleCheck,
  measureRef,
}: {
  file: BookFile;
  selected: boolean;
  cut: boolean;
  /** Path failed the last disk verification */
  missing?: boolean;
  /** True while a scoped search is displayed */
  searching: boolean;
  /** Where a drop onto this row lands (the file's own location while searching) */
  dropLocation: { projectId: string; folderId: string | null } | null;
  /** Keyboard rename request (F2) */
  wantRename?: boolean;
  onRenameOpened?: () => void;
  /** Open the Add citation dialog for this file — only set for citatable formats */
  onAddCitation?: () => void;
  /** Row click — receives the event so Shift/⌘/Ctrl modifiers can extend the selection */
  onSelectRow: (event: React.MouseEvent) => void;
  onToggleCheck: () => void;
  /** Virtualizer measurement — receives the row element on mount */
  measureRef?: (el: HTMLElement | null) => void;
}) {
  const {
    updateFile,
    removeFiles,
    selectedFileIds,
    setSelectedFiles,
    copyToClipboard,
    cutToClipboard,
    moveFiles,
    copyFiles,
    moveFolder,
    projects,
    folders,
  } = useBooks(useShallow((state) => ({
    updateFile: state.updateFile,
    removeFiles: state.removeFiles,
    selectedFileIds: state.selectedFileIds,
    setSelectedFiles: state.setSelectedFiles,
    copyToClipboard: state.copyToClipboard,
    cutToClipboard: state.cutToClipboard,
    moveFiles: state.moveFiles,
    copyFiles: state.copyFiles,
    moveFolder: state.moveFolder,
    projects: state.projects,
    folders: state.folders,
  })));
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  /** What the row shows: the renamed display name, or the original import filename */
  const label = file.displayName || file.name;

  // F2 from the panel: jump straight into editing, then release the request
  useEffect(() => {
    if (!wantRename) return;
    setEditName(label);
    setEditing(true);
    onRenameOpened?.();
  }, [wantRename]); // eslint-disable-line react-hooks/exhaustive-deps

  // Row-scoped actions operate on the whole selection when this row is part of it
  const effectiveIds = selected && selectedFileIds.includes(file.id) ? selectedFileIds : [file.id];

  // The row itself is a drop target: dropping files moves (Alt/Option copies)
  // them into this row's own location — the viewed folder normally, or the row
  // file's home folder in search results, so results accept drops again.
  const dropRef = useBooksDropTarget<HTMLDivElement>({
    accepts: (payload) => {
      const loc = dropLocation;
      if (!loc) return false;
      if (payload.kind === 'files') {
        const targetIds = loc.folderId
          ? folders[loc.folderId]?.fileIds ?? []
          : projects.find((p) => p.id === loc.projectId)?.fileIds ?? [];
        // Nothing would change if every dragged file is already at the target
        return !payload.fileIds.every((id) => targetIds.includes(id));
      }
      // Folder drops make no sense across scattered search results
      if (searching) return false;
      if (payload.folderId === loc.folderId) return false;
      if (loc.folderId && isFolderInSubtree(folders, loc.folderId, payload.folderId)) return false;
      return true;
    },
    onDrop: (payload, mode) => {
      const loc = dropLocation;
      if (!loc) return;
      if (payload.kind === 'files') {
        if (mode === 'copy') {
          const copied = copyFiles(payload.fileIds, loc.projectId, loc.folderId);
          if (copied === 0) toast.info('Those files are already in this location.');
        } else {
          moveFiles(payload.fileIds, loc.projectId, loc.folderId);
        }
      } else {
        moveFolder(payload.folderId, loc.folderId, loc.projectId);
      }
    },
  });

  // The row is both a registered drop target and a measured virtual row
  const setRowRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      dropRef.current = el;
      measureRef?.(el);
    },
    [measureRef],
  );

  const handleDragStart = (event: React.PointerEvent<HTMLElement>) => {
    if (isBooksDragBlockedTarget(event.target as Element)) return;
    const ids = selected && selectedFileIds.length > 1 ? selectedFileIds : [file.id];
    if (!selected) setSelectedFiles([file.id]);
    beginBooksDrag(
      event,
      { kind: 'files', fileIds: ids },
      ids.length > 1 ? `${ids.length} files` : label,
    );
  };

  const handleRename = () => {
    if (editName.trim()) {
      // Only the display name moves; the original `name` and filePath never change.
      updateFile(file.id, { displayName: editName.trim() === file.name ? undefined : editName.trim() });
    }
    setEditing(false);
  };

  const handleOpen = async () => {
    try {
      await openExternalFile(file.filePath);
    } catch (error) {
      toast.error('Failed to open file', error);
    }
  };

  const handleReveal = async () => {
    try {
      await revealExternalFile(file.filePath);
      // When the file is missing this opens the containing folder instead of
      // failing (the Rust command falls back to the parent) — handy for
      // spotting where the file went after a move.
    } catch (error) {
      toast.error('Failed to reveal file', error);
    }
  };

  const handleOpenOnCanvas = () => openBookFileOnCanvas(file);

  const handleRemove = async () => {
    if (await appConfirm(`Remove "${label}" from the library? The actual file will not be deleted.`)) {
      removeFiles([file.id]);
    }
  };

  return (
    <div
      ref={setRowRef}
      data-books-drop=""
      data-file-id={file.id}
      role="option"
      aria-selected={selected}
      tabIndex={0}
      className={cn('book-file', selected && 'selected', cut && 'cut', missing && 'missing')}
      onPointerDown={editing ? undefined : handleDragStart}
      onKeyDown={(event) => {
        if (editing) return;
        // Enter opens on canvas, Space toggles the row in the selection —
        // the same actions as double-click and the checkbox
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          void handleOpenOnCanvas();
        } else if (event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          onToggleCheck();
        }
      }}
      title={searching ? undefined : dropLocation ? `Drop files here to add them to this location` : undefined}
    >
      {editing ? (
        <input
          type="text"
          className="input input-sm book-file-edit"
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleRename();
            if (e.key === 'Escape') setEditing(false);
          }}
          onBlur={handleRename}
          autoFocus
          dir="auto"
        />
      ) : (
        <>
          <label className="book-file-checkbox" onClick={(e) => e.stopPropagation()}>
            <input type="checkbox" checked={selected} onChange={onToggleCheck} />
          </label>

          <div className={cn('book-file-icon', toneForExtension(file.extension))}>
            <FileIcon extension={file.extension} />
          </div>

          <div className="book-file-main" onClick={onSelectRow} onDoubleClick={handleOpenOnCanvas} title={file.filePath}>
            <div className="book-file-name">
              {label}
              <span
                className={cn('book-origin', isExternalPath(file.filePath) ? 'book-origin-external' : 'book-origin-managed')}
                title={isExternalPath(file.filePath)
                  ? 'External file — edits are saved back to the original'
                  : 'Managed by Annotate Studio in its own storage'}
              >
                {isExternalPath(file.filePath) ? 'External' : 'Managed'}
              </span>
            </div>
            <div className="book-file-meta">
              {missing && (
                <button
                  type="button"
                  className="book-file-missing-badge"
                  title={`Not found on disk: ${file.filePath}\nClick to open the folder it was in`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleReveal();
                  }}
                >
                  <FileQuestion size={11} />
                  Missing
                </button>
              )}
              <span>{formatBytes(file.size)}</span>
              {file.extension && <span className="book-file-ext">{file.extension}</span>}
              {file.tags.map((tag) => (
                <span key={tag} className="book-file-tag">
                  #{tag}
                </span>
              ))}
            </div>
          </div>

          <div className="book-file-actions">
            <button type="button" className="icon-btn icon-btn-sm" onClick={handleOpenOnCanvas} title="Open on canvas" aria-label="Open on canvas">
              <LayoutGrid size={15} />
            </button>
            <button type="button" className="icon-btn icon-btn-sm" onClick={handleOpen} title="Open file" aria-label="Open file">
              <ExternalLink size={15} />
            </button>
            <RowMenu
              items={[
                {
                  label: 'Open on canvas',
                  icon: <LayoutGrid size={14} />,
                  onClick: handleOpenOnCanvas,
                },
                {
                  label: 'Open file',
                  icon: <ExternalLink size={14} />,
                  onClick: handleOpen,
                },
                {
                  label: 'Show in folder',
                  icon: <FolderOpen size={14} />,
                  onClick: handleReveal,
                },
                ...(onAddCitation
                  ? [
                      {
                        label: 'Add citation',
                        icon: <BookMarked size={14} />,
                        onClick: onAddCitation,
                      },
                    ]
                  : []),
                {
                  label: effectiveIds.length > 1 ? `Copy ${effectiveIds.length} files` : 'Copy',
                  icon: <Copy size={14} />,
                  dividerBefore: true,
                  onClick: () => copyToClipboard(effectiveIds),
                },
                {
                  label: effectiveIds.length > 1 ? `Cut ${effectiveIds.length} files` : 'Cut',
                  icon: <Scissors size={14} />,
                  onClick: () => cutToClipboard(effectiveIds),
                },
                {
                  label: 'Rename',
                  icon: <Pencil size={14} />,
                  dividerBefore: true,
                  onClick: () => {
                    setEditName(label);
                    setEditing(true);
                  },
                },
                {
                  label: 'Remove',
                  icon: <Trash2 size={14} />,
                  danger: true,
                  onClick: handleRemove,
                },
              ]}
            />
          </div>
        </>
      )}
    </div>
  );
}

interface BookFileListProps {
  projectId: string;
  searchQuery: string;
  /** Project ids the search spans; null searches this list's project only. */
  searchProjectIds: string[] | null;
}

/**
 * Outcome of an import or a disk verification, kept as a dismissible banner
 * instead of a modal alert so the numbers stay on screen and the per-file
 * details can be opened on demand.
 */
interface ActionNotice {
  tone: 'success' | 'warning';
  summary: string;
  details: string[];
}

export function BookFileList({ projectId, searchQuery, searchProjectIds }: BookFileListProps) {
  const {
    projects,
    folders,
    files: libraryFiles,
    selectedFolderId,
    selectedFileIds,
    setSelectedFiles,
    toggleFileSelection,
    getProjectFiles,
    searchFiles,
    getFileLocation,
    importFiles,
    verifyLibrary,
    missingFileIds,
    removeFiles,
    moveFiles,
    copyFiles,
    moveFolder,
    clipboard,
    copyToClipboard,
    cutToClipboard,
    pasteFromClipboard,
  } = useBooks(useShallow((state) => ({
    projects: state.projects,
    folders: state.folders,
    files: state.files,
    selectedFolderId: state.selectedFolderId,
    selectedFileIds: state.selectedFileIds,
    setSelectedFiles: state.setSelectedFiles,
    toggleFileSelection: state.toggleFileSelection,
    getProjectFiles: state.getProjectFiles,
    searchFiles: state.searchFiles,
    getFileLocation: state.getFileLocation,
    importFiles: state.importFiles,
    verifyLibrary: state.verifyLibrary,
    missingFileIds: state.missingFileIds,
    removeFiles: state.removeFiles,
    moveFiles: state.moveFiles,
    copyFiles: state.copyFiles,
    moveFolder: state.moveFolder,
    clipboard: state.clipboard,
    copyToClipboard: state.copyToClipboard,
    cutToClipboard: state.cutToClipboard,
    pasteFromClipboard: state.pasteFromClipboard,
  })));

  const [importing, setImporting] = useState(false);
  /** Path of a Zotero .bib file awaiting review in the import dialog */
  const [bibtexPath, setBibtexPath] = useState<string | null>(null);
  const [zoteroOpen, setZoteroOpen] = useState(false);
  const [verifying, setVerifying] = useState(false);
  /** Outcome of the last import/verify — a dismissible banner, cleared when the view changes */
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [noticeExpanded, setNoticeExpanded] = useState(false);
  /** Row id that a keyboard F2 requested to rename */
  const [renameId, setRenameId] = useState<string | null>(null);
  /**
   * Anchor row for range selection: Shift-click / Shift-arrow extend from
   * here, plain clicks and ⌘-clicks move it. View-scoped, so it resets with
   * the component.
   */
  const selectionAnchorRef = useRef<string | null>(null);
  /** Batch citations dialog, with the file scope frozen at open time */
  const [citationsOpen, setCitationsOpen] = useState(false);
  const [citationScope, setCitationScope] = useState<string[]>([]);
  /** Saved bibliographies dialog, seeded with the same view selection */
  const [bibliographiesOpen, setBibliographiesOpen] = useState(false);
  const [bibliographySeed, setBibliographySeed] = useState<string[] | undefined>(undefined);
  /** Per-book Add citation dialog, opened from a row's "…" menu */
  const [addCitationFileId, setAddCitationFileId] = useState<string | null>(null);
  const openCitations = (ids: string[]) => {
    setCitationScope(ids);
    setCitationsOpen(true);
  };
  const openBibliographies = (ids: string[]) => {
    setBibliographySeed(ids);
    setBibliographiesOpen(true);
  };

  const files = searchQuery
    ? searchFiles(searchQuery, searchProjectIds ?? projectId)
    : getProjectFiles(projectId, selectedFolderId);

  // Windowed rendering: only the visible slice of rows mounts. The ref is
  // read through a stable handle because the panel's key listener binds once.
  const virtual = useBooksVirtualRows(files.map((f) => f.id));
  const virtualRef = useRef(virtual);
  virtualRef.current = virtual;

  // Banners describe the view they were produced for — swap folder/project or
  // start another search and the stale report would only confuse.
  useEffect(() => {
    setNotice(null);
    setNoticeExpanded(false);
    setRenameId(null);
  }, [projectId, selectedFolderId, searchQuery, searchProjectIds?.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Selections belong to a view. Keeping ids from a previous folder/search
  // makes "Select all" and the bulk action buttons act on an invisible set.
  const filesKey = files.map((file) => file.id).join('|');
  useEffect(() => {
    const visible = new Set(files.map((file) => file.id));
    const stale = selectedFileIds.filter((id) => !visible.has(id));
    if (stale.length > 0) setSelectedFiles(selectedFileIds.filter((id) => visible.has(id)));
  }, [filesKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeFolder = selectedFolderId ? folders[selectedFolderId] : null;
  const activeProjectName = projects.find((p) => p.id === projectId)?.name ?? 'Search results';
  // The search header names its scope so it's obvious what results belong to.
  const scopeName = (scopeIds: string[] | null): string => {
    if (scopeIds === null) return activeProjectName;
    if (scopeIds.length === 1) {
      return projects.find((p) => p.id === scopeIds[0])?.name ?? 'Search results';
    }
    const isEveryProject = scopeIds.length > 0 && scopeIds.length === projects.length;
    if (isEveryProject) return 'All projects';
    return `${scopeIds.length} projects`;
  };
  const title = searchQuery
    ? searchProjectIds === null
      ? `Search · ${activeProjectName}`
      : `Search · ${scopeName(searchProjectIds)}`
    : activeFolder
      ? activeFolder.name
      : 'All files';
  const allSelected = files.length > 0 && files.every((file) => selectedFileIds.includes(file.id));
  const cutIds = clipboard?.mode === 'cut' ? new Set(clipboard.fileIds) : null;

  // The files panel is itself a drop target: dropping here moves (or, with
  // Alt/Option, copies) into the folder currently being viewed. Search
  // results span folders, so drops are disabled while searching.
  const bodyDropRef = useBooksDropTarget<HTMLDivElement>({
    accepts: () => !searchQuery,
    onDrop: (payload, mode) => {
      if (payload.kind === 'files') {
        if (mode === 'copy') {
          const copied = copyFiles(payload.fileIds, projectId, selectedFolderId);
          if (copied === 0) toast.info('Those files are already in this location.');
        } else {
          moveFiles(payload.fileIds, projectId, selectedFolderId);
        }
      } else {
        moveFolder(payload.folderId, selectedFolderId, projectId);
      }
    },
  });

  const handlePaste = () => {
    const count = pasteFromClipboard(projectId, selectedFolderId);
    if (count === 0) toast.info('Those files are already in this location.');
  };

  const handleImportBibtex = async () => {
    try {
      const picked = await open({
        multiple: false,
        directory: false,
        filters: [
          { name: 'BibTeX', extensions: ['bib', 'txt'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      });
      if (!picked) return;
      setBibtexPath(Array.isArray(picked) ? picked[0] : picked);
    } catch (error) {
      toast.error('Could not choose a BibTeX file', error);
    }
  };

  const handleImport = async () => {
    try {
      setImporting(true);
      const selected = await open({
        multiple: true,
        directory: false,
        filters: [
          {
            name: 'Documents',
            extensions: ['pdf', 'md', 'txt', 'docx', 'doc', 'odt', 'epub', 'mobi'],
          },
          {
            name: 'Images',
            extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'],
          },
          {
            name: 'All Files',
            extensions: ['*'],
          },
        ],
      });

      if (selected) {
        const paths = Array.isArray(selected) ? selected : [selected];
        await Promise.all(paths.map((path) => grantExternalPath(path).catch(() => undefined)));
        const result = await importFiles(projectId, selectedFolderId, paths);

        // Successful adds are visible in the list immediately; the banner
        // reports the counts and holds the skipped/failed names until dismissed
        const details: string[] = [];
        if (result.duplicates.length > 0) {
          details.push(`Already in this location (skipped): ${result.duplicates.join(', ')}`);
        }
        if (result.failures.length > 0) {
          details.push(`Could not add: ${result.failures.join(', ')}`);
        }
        const parts: string[] = [];
        if (result.added.length > 0) {
          parts.push(`Added ${result.added.length} file${result.added.length === 1 ? '' : 's'}`);
        }
        if (result.duplicates.length > 0) {
          parts.push(`${result.duplicates.length} skipped`);
        }
        if (result.failures.length > 0) {
          parts.push(`${result.failures.length} failed`);
        }
        setNotice({
          tone: result.failures.length > 0 || result.duplicates.length > 0 ? 'warning' : 'success',
          summary: parts.length > 0 ? `${parts.join(' · ')}.` : 'Nothing to add.',
          details,
        });
      }
    } catch (error) {
      toast.error('Failed to add files', error);
    } finally {
      setImporting(false);
    }
  };

  const handleVerify = async () => {
    try {
      setVerifying(true);
      const missing = await verifyLibrary();
      const totalFiles = Object.keys(libraryFiles).length;
      if (missing.length === 0) {
        setNotice({
          tone: 'success',
          summary: `All ${totalFiles} library files were found on disk.`,
          details: [],
        });
      } else {
        setNotice({
          tone: 'warning',
          summary: `${missing.length} of ${totalFiles} library files could not be found on disk.`,
          details: missing.map((id) => {
            const target = libraryFiles[id];
            if (!target) return id;
            return target.filePath || target.name;
          }),
        });
      }
    } catch (error) {
      toast.error('Could not check files on disk', error);
    } finally {
      setVerifying(false);
    }
  };

  // Panel keyboard shortcuts: ⌘A select all in view, ⌫/Delete remove, F2 rename.
  // Reads live state through getState()/refs so the listener never re-binds.
  const visibleRef = useRef<{ fileIds: string[]; hasVisible: boolean }>({ fileIds: [], hasVisible: false });
  useEffect(() => {
    visibleRef.current = { fileIds: files.map((f) => f.id), hasVisible: files.length > 0 };
  }, [files]);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      const store = useBooks.getState();
      if (!store.activeProjectId) return;

      // The library tree handles its own arrow/space/enter keys (expand,
      // collapse, select) — never double-handle them here
      const inTree = !!(event.target as HTMLElement | null)?.closest?.('.folder-tree-list');

      // ⌘/Ctrl+A — select every file in the current view (native text-select
      // still works while typing: the guard above returns first)
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
        const { fileIds, hasVisible } = visibleRef.current;
        if (!hasVisible) return;
        event.preventDefault();
        store.setSelectedFiles(fileIds);
        return;
      }

      // ⌫ / Delete — remove the selection (same confirm as the button)
      if (event.key === 'Backspace' || event.key === 'Delete') {
        const ids = store.selectedFileIds;
        if (ids.length === 0) return;
        event.preventDefault();
        void (async () => {
          if (
            await appConfirm(
              `Remove ${ids.length} file(s) from the library? Actual files will not be deleted.`
            )
          ) {
            store.removeFiles(ids);
          }
        })();
        return;
      }

      // F2 — rename the single selected file, if it's in this view
      if (event.key === 'F2') {
        if (store.selectedFileIds.length !== 1) return;
        const [onlyId] = store.selectedFileIds;
        if (!visibleRef.current.fileIds.includes(onlyId)) return;
        event.preventDefault();
        // The selected row may be outside the virtualized window: scroll it in
        // first, then let its `wantRename` effect start editing once mounted.
        virtualRef.current.scrollToId(onlyId);
        setRenameId(onlyId);
      }

      // ↑/↓ — move the selection through the visible list; Shift extends the
      // range from the anchor instead of collapsing to one row. Focus follows
      // the selection so keyboard users stay oriented.
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (inTree) return;
        const { fileIds } = visibleRef.current;
        if (fileIds.length === 0) return;
        event.preventDefault();
        const anchorId = selectionAnchorRef.current;
        const anchor = anchorId && fileIds.includes(anchorId) ? fileIds.indexOf(anchorId) : -1;
        const current =
          anchor !== -1
            ? anchor
            : store.selectedFileIds.length > 0
              ? fileIds.indexOf(store.selectedFileIds[store.selectedFileIds.length - 1])
              : -1;
        const next =
          event.key === 'ArrowDown'
            ? Math.min(current + 1, fileIds.length - 1)
            : Math.max(current === -1 ? 0 : current - 1, 0);
        const nextId = fileIds[next];
        if (!nextId) return;
        if (event.shiftKey && anchor !== -1) {
          const [start, end] = anchor <= next ? [anchor, next] : [next, anchor];
          store.setSelectedFiles(fileIds.slice(start, end + 1));
        } else {
          store.setSelectedFiles([nextId]);
        }
        selectionAnchorRef.current = nextId;
        // Route through the virtualizer: if the row is outside the rendered
        // window it is scrolled into view and focused after it mounts
        virtualRef.current.scrollToId(nextId);
        return;
      }

      // Enter — open the single selected file on the canvas
      if (event.key === 'Enter') {
        if (inTree) return;
        if (store.selectedFileIds.length !== 1) return;
        const [onlyId] = store.selectedFileIds;
        const target = store.files[onlyId];
        if (!target || !visibleRef.current.fileIds.includes(onlyId)) return;
        event.preventDefault();
        void openBookFileOnCanvas(target);
        return;
      }

      // Space — toggle the focused file in or out of the selection (skipped
      // when a button/checkbox has focus: Space must keep activating it)
      if (event.key === ' ') {
        if (inTree) return;
        const el = event.target as HTMLElement | null;
        if (el?.closest?.('button, input, textarea, select, a, label')) return;
        if (store.selectedFileIds.length !== 1) return;
        const [onlyId] = store.selectedFileIds;
        if (!visibleRef.current.fileIds.includes(onlyId)) return;
        event.preventDefault();
        store.toggleFileSelection(onlyId);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="book-file-list">
      <div className="books-panel-header">
        <div className="books-panel-title">
          <span>{title}</span>
          {files.length > 0 && <span className="folder-count">{files.length}</span>}
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {!searchQuery && clipboard && clipboard.fileIds.length > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={handlePaste}
              title={`Paste ${clipboard.fileIds.length} file${clipboard.fileIds.length === 1 ? '' : 's'} into "${title}"`}
            >
              <ClipboardPaste size={14} />
              Paste {clipboard.fileIds.length}
            </button>
          )}
          {files.length > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setSelectedFiles(allSelected ? [] : files.map((f) => f.id))}
              title={allSelected ? 'Clear selection' : 'Select all files (⌘A)'}
            >
              {allSelected ? 'Clear' : 'Select all'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() =>
              openCitations(
                (selectedFileIds.length > 0 ? selectedFileIds : files.map((f) => f.id)).filter((id) => {
                  const target = libraryFiles[id];
                  return !!target && isCitationCapable(target.extension);
                }),
              )
            }
            disabled={files.length === 0}
            title={
              selectedFileIds.length > 0
                ? 'Get citations for the selected books'
                : 'Get citations for every book in this view'
            }
          >
            <BookMarked size={14} />
            Citations
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => openBibliographies(
              (selectedFileIds.length > 0 ? selectedFileIds : files.map((f) => f.id)).filter((id) => {
                const target = libraryFiles[id];
                return !!target && isCitationCapable(target.extension);
              }),
            )}
            disabled={files.length === 0}
            title={
              selectedFileIds.length > 0
                ? 'Start or open a saved bibliography with the selected books'
                : 'Start or open a saved bibliography for every book in this view'
            }
          >
            <LibraryBig size={14} />
            Bibliography
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={handleVerify}
            disabled={verifying || Object.keys(libraryFiles).length === 0}
            title="Check every referenced file against the disk and flag the missing ones" aria-label="Check every referenced file against the disk and flag the missing ones"
          >
            <FileQuestion size={14} className={verifying ? 'btn-spin' : undefined} />
            {verifying ? 'Checking…' : 'Verify'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => void handleImportBibtex()}
            title="Import a Zotero-exported .bib file and match its entries to files in this project" aria-label="Import a Zotero-exported .bib file and match its entries to files in this project"
          >
            <BookMarked size={14} />
            Import .bib
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setZoteroOpen(true)}
            title="Sync items from your Zotero library" aria-label="Sync from Zotero"
          >
            <RefreshCw size={14} />
            Sync Zotero
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={handleImport}
            disabled={importing}
            title="Add files to this project — they are referenced in place, never copied" aria-label="Add files to this project — they are referenced in place, never copied"
          >
            {importing ? <Upload size={14} className="btn-spin" /> : <Plus size={14} />}
            {importing ? 'Adding…' : 'Add files'}
          </button>
        </div>
      </div>

      {selectedFileIds.length > 0 && (
        <div className="book-file-selection">
          {/* key restarts the bump animation on every count change; the hidden
              status node announces the count to screen readers */}
          <span key={selectedFileIds.length} className="books-selection-count" aria-hidden="true">
            {selectedFileIds.length} selected
          </span>
          <span className="sr-only" role="status">{selectedFileIds.length} file{selectedFileIds.length === 1 ? '' : 's'} selected</span>
          <span className="book-file-selection-spacer" />
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => copyToClipboard(selectedFileIds)}
            title="Copy — then paste (⌘/Ctrl+V) or drop with Alt into any folder or project" aria-label="Copy — then paste (⌘/Ctrl+V) or drop with Alt into any folder or project"
          >
            <Copy size={14} />
            Copy
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => cutToClipboard(selectedFileIds)}
            title="Cut — then paste (⌘/Ctrl+V) or drop into any folder or project" aria-label="Cut — then paste (⌘/Ctrl+V) or drop into any folder or project"
          >
            <Scissors size={14} />
            Cut
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() =>
              openCitations(
                selectedFileIds.filter((id) => {
                  const target = libraryFiles[id];
                  return !!target && isCitationCapable(target.extension);
                }),
              )
            }
            title="Get and export citations for the selected books" aria-label="Get and export citations for the selected books"
          >
            <BookMarked size={14} />
            Citations
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger-text"
            title="Remove selection (⌫)" aria-label="Remove selection (⌫)"
            onClick={async () => {
              if (
                await appConfirm(
                  `Remove ${selectedFileIds.length} file(s) from the library? Actual files will not be deleted.`
                )
              ) {
                removeFiles(selectedFileIds);
              }
            }}
          >
            <Trash2 size={14} />
            Remove
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelectedFiles([])}>
            Clear
          </button>
        </div>
      )}

      {notice && (
        <div className={cn('books-notice', `books-notice-${notice.tone}`)} role="status">
          {notice.tone === 'success' ? (
            <CheckCircle2 size={15} className="books-notice-icon" />
          ) : (
            <AlertTriangle size={15} className="books-notice-icon" />
          )}
          <div className="books-notice-main">
            <div className="books-notice-line">
              <span className="books-notice-summary">{notice.summary}</span>
              {notice.details.length > 0 && (
                <button
                  type="button"
                  className="books-notice-toggle"
                  onClick={() => setNoticeExpanded((v) => !v)}
                >
                  {noticeExpanded ? 'Hide details' : `Details (${notice.details.length})`}
                </button>
              )}
            </div>
            {noticeExpanded && notice.details.length > 0 && (
              <ul className="books-notice-details">
                {notice.details.map((detail, index) => (
                  <li key={index} title={detail}>
                    {detail}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            onClick={() => {
              setNotice(null);
              setNoticeExpanded(false);
            }}
            aria-label="Dismiss notification"
          >
            <X size={13} />
          </button>
        </div>
      )}

      <div
        ref={(el) => {
          bodyDropRef.current = el;
          virtual.scrollRef.current = el;
        }}
        data-books-drop=""
        className="book-file-body"
        {...(files.length > 0
          ? { role: 'listbox', 'aria-multiselectable': true, 'aria-label': 'Files in view' }
          : {})}
      >
        {files.length === 0 && !searchQuery && (
          <div className="books-panel-empty">
            <Plus size={36} strokeWidth={1.4} />
            <h4>{activeFolder ? 'This folder is empty' : 'No files yet'}</h4>
            <p>Add files to start building your library — they are referenced in place, never copied.</p>
            <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 8 }} onClick={handleImport}>
              <Plus size={14} />
              Add files
            </button>
          </div>
        )}

        {files.length === 0 && searchQuery && (
          <div className="books-panel-empty">
            <FileSearch size={36} strokeWidth={1.4} />
            <h4>No files found</h4>
            <p>
              Nothing matches “{searchQuery}” in{' '}
              {searchProjectIds === null ? 'this project' : 'the selected search scope'}.
            </p>
          </div>
        )}

        {files.length > 0 && (
          <>
            {/* Window spacers: each is one flex-gap shorter than the virtual
                padding it represents, because the gap itself adds the rest */}
            {virtual.padTop > 0 && (
              <div style={{ height: Math.max(0, virtual.padTop - 6) }} aria-hidden="true" />
            )}
            {files.slice(virtual.range.start, virtual.range.end).map((file) => {
          const selected = selectedFileIds.includes(file.id);
          // The row's drop target: the viewed folder normally; in search
          // results, the file's own home so results accept drops again
          const dropLocation = searchQuery
            ? getFileLocation(file.id)
            : { projectId, folderId: selectedFolderId };
          return (
            <FileRow
              key={file.id}
              file={file}
              selected={selected}
              cut={!!cutIds && cutIds.has(file.id)}
              missing={missingFileIds.includes(file.id)}
              searching={!!searchQuery}
              dropLocation={dropLocation}
              wantRename={renameId === file.id}
              onRenameOpened={() => setRenameId(null)}
              onAddCitation={
                isCitationCapable(file.extension) ? () => setAddCitationFileId(file.id) : undefined
              }
              onSelectRow={(event) => {
                if (booksClickSuppressed()) return;
                const ids = files.map((f) => f.id);
                const index = ids.indexOf(file.id);

                // Shift-click — select the range from the anchor to this row
                if (event.shiftKey && selectionAnchorRef.current) {
                  const from = ids.indexOf(selectionAnchorRef.current);
                  if (from !== -1) {
                    const [start, end] = from <= index ? [from, index] : [index, from];
                    setSelectedFiles(ids.slice(start, end + 1));
                    return;
                  }
                }

                // ⌘/Ctrl-click — add or remove just this row from the selection
                if (event.metaKey || event.ctrlKey) {
                  toggleFileSelection(file.id);
                  selectionAnchorRef.current = file.id;
                  return;
                }

                // Plain click — this row only, and it becomes the new anchor
                setSelectedFiles([file.id]);
                selectionAnchorRef.current = file.id;
              }}
              onToggleCheck={() => toggleFileSelection(file.id)}
              measureRef={virtual.measureFor(file.id)}
            />
          );
            })}
            {virtual.padBottom > 0 && (
              <div style={{ height: Math.max(0, virtual.padBottom - 6) }} aria-hidden="true" />
            )}
          </>
        )}
      </div>

      <CitationsDialog open={citationsOpen} onClose={() => setCitationsOpen(false)} fileIds={citationScope} />
      <BibliographyDialog open={bibliographiesOpen} onClose={() => setBibliographiesOpen(false)} seedFileIds={bibliographySeed} />

      <AddCitationDialog
        key={addCitationFileId ?? 'none'}
        open={addCitationFileId !== null}
        onClose={() => setAddCitationFileId(null)}
        fileId={addCitationFileId}
      />

      {bibtexPath && <ImportBibtexDialog path={bibtexPath} onClose={() => setBibtexPath(null)} />}
      {zoteroOpen && <ZoteroSyncDialog onClose={() => setZoteroOpen(false)} />}
    </div>
  );
}
