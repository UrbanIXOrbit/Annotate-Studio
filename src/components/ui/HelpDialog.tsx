'use client';

import React, { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Database, FileText, FolderOpen, Highlighter, Layers, ShieldCheck, Sparkles } from 'lucide-react';
import Dialog from './Dialog';
import { APP_SHORTCUTS } from '@/lib/view-shortcuts';
import { openHelp, type HelpTopic } from '@/lib/help';
import { useApp } from '@/store/app';
import { useSettings } from '@/store/settings';
import { cn } from '@/lib/utils';

const TOPICS: { id: HelpTopic; label: string; icon: React.ReactNode }[] = [
  { id: 'start', label: 'Getting started', icon: <Sparkles size={14} /> },
  { id: 'files', label: 'External files', icon: <FolderOpen size={14} /> },
  { id: 'workspaces', label: 'Workspaces', icon: <Layers size={14} /> },
  { id: 'annotations', label: 'Annotations', icon: <Highlighter size={14} /> },
  { id: 'backup', label: 'Backup & restore', icon: <Database size={14} /> },
  { id: 'privacy', label: 'AI & privacy', icon: <ShieldCheck size={14} /> },
  { id: 'keys', label: 'Shortcuts', icon: <FileText size={14} /> },
];

/** In-app help, opened from the native Help menu, ? or any "Learn more" link. */
export default function HelpDialog() {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState<HelpTopic>('start');
  const setView = useApp((state) => state.setView);
  const firstRunSeen = useSettings((state) => state.firstRunSeen);

  useEffect(() => {
    const show = (detail?: string) => {
      if (detail === 'show_shortcuts') setTopic('keys');
      else if (detail && TOPICS.some((entry) => entry.id === detail)) setTopic(detail as HelpTopic);
      else setTopic('start');
      setOpen(true);
    };
    const onWindowEvent = (event: Event) => show((event as CustomEvent<string>).detail);
    window.addEventListener('annotate:show-shortcuts', onWindowEvent);
    window.addEventListener('annotate:show-help', onWindowEvent);

    // The native macOS menu emits through Tauri's IPC, not the DOM event bus.
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<string>('annotate:menu-help', (event) => {
      if (!disposed) show(event.payload);
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener('annotate:show-shortcuts', onWindowEvent);
      window.removeEventListener('annotate:show-help', onWindowEvent);
    };
  }, []);

  const go = (view: Parameters<typeof setView>[0]) => {
    setOpen(false);
    setView(view);
  };

  return (
    <Dialog open={open} onClose={() => setOpen(false)} title="Annotate Studio Help" width={720} className="help-dialog">
      <div className="help-layout">
        <div className="help-topics" role="tablist" aria-label="Help topics">
          {TOPICS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={topic === entry.id}
              className={cn('help-topic', topic === entry.id && 'active')}
              onClick={() => setTopic(entry.id)}
            >
              {entry.icon}
              {entry.label}
            </button>
          ))}
        </div>
        <div className="help-content">
          {topic === 'start' && (
            <div className="help-guide">
              <h3>Welcome</h3>
              <p>Annotate Studio keeps your study material in your own folders and brings it onto a visual canvas. Here are the five things worth knowing first.</p>
              <p><button type="button" className="link-btn" onClick={() => setTopic('files')}>1. Your files stay where they are</button></p>
              <p><button type="button" className="link-btn" onClick={() => setTopic('workspaces')}>2. Workspaces keep projects separate</button></p>
              <p><button type="button" className="link-btn" onClick={() => setTopic('annotations')}>3. Annotations are collected for you</button></p>
              <p><button type="button" className="link-btn" onClick={() => setTopic('backup')}>4. Back up your work</button></p>
              <p><button type="button" className="link-btn" onClick={() => setTopic('privacy')}>5. AI is optional and private by default</button></p>
              <h3>Get around</h3>
              <p>Double-click the canvas for a note, or use the toolbar to open a PDF, add a book or record audio. Drag a window's title bar to move it, its edges to resize, and the handles on hover to connect windows. The History button lists recent items if you lose something.</p>
              <h3>Need a shortcut?</h3>
              <p>Press <kbd>?</kbd> anywhere, or choose Help → Keyboard Shortcuts in the menu bar. Most controls also have tooltips.</p>
              {firstRunSeen && <p className="muted"><button type="button" className="link-btn" onClick={() => window.dispatchEvent(new Event('annotate:replay-tour'))}>Replay the first-run tour</button></p>}
            </div>
          )}

          {topic === 'files' && (
            <div className="help-guide">
              <h3>Open in place, never copy</h3>
              <p>Picking a PDF, book, image or audio file opens the original where it lives. The app stores only a reference and your annotations — the file itself is never copied into app storage, and other programs can keep editing it.</p>
              <h3>What about files without a path?</h3>
              <p>Files pasted or dropped from a web page have no original location, so the app asks once for a folder to keep them in. The same folder is used for PDF captures. Change it in Settings → Data &amp; backup → "Captures &amp; generated files".</p>
              <h3>Notes and folders</h3>
              <p>New notes are created in a folder you choose, not in app storage. Set it in Library or Settings → Data &amp; backup. Use <kbd>Ctrl/Cmd + Alt + I</kbd> anywhere to capture a thought into it.</p>
              <h3>If a file moves</h3>
              <p>Settings → Data &amp; backup → "Find missing files" reconnects references whose originals were moved or renamed.</p>
              <p><button type="button" className="link-btn" onClick={() => go('library')}>Go to Library</button></p>
            </div>
          )}

          {topic === 'workspaces' && (
            <div className="help-guide">
              <h3>One canvas per project</h3>
              <p>Each workspace has its own canvas windows, library references, notes, collections and recent files. Physical files can be shared between workspaces — only the references are separate.</p>
              <h3>Create a workspace</h3>
              <p>Use the workspace switcher in the top bar → "New workspace". Give it a name, icon, colour and description with the settings button. "New workspace with current files" copies your library <em>references</em>, not the files.</p>
              <h3>Archive instead of delete</h3>
              <p>Archiving hides a workspace from the switcher but keeps everything intact. Find it under "Archived" and restore it at any time. Permanent delete is a separate, explicit action.</p>
              <h3>All workspaces</h3>
              <p>The top bar can show every workspace at once. That view is read-only — open a file to jump to the workspace that owns it. Check a workspace's references with "Workspace health…" in the switcher.</p>
              <p><button type="button" className="link-btn" onClick={() => go('canvas')}>Go to canvas</button></p>
            </div>
          )}

          {topic === 'annotations' && (
            <div className="help-guide">
              <h3>A three-step workflow</h3>
              <ol className="help-steps">
                <li><strong>Open a source.</strong> Add a PDF or book from the Library, or open one already on your canvas.</li>
                <li><strong>Mark it up.</strong> Drag over text in a PDF to highlight, or select text in a book and choose a highlight style. Notes can be captured into your notes folder.</li>
                <li><strong>Review everything.</strong> The Annotations tab collects highlights from all your books and PDFs, grouped by file and page. Click one to jump back to its exact location.</li>
              </ol>
              <h3>Export</h3>
              <p>Use the export buttons in the Annotations tab to save a report as Markdown, DOCX, PDF or BibTeX.</p>
              <p><button type="button" className="link-btn" onClick={() => go('annotations')}>Open Annotations</button></p>
            </div>
          )}

          {topic === 'backup' && (
            <div className="help-guide">
              <h3>Create a backup</h3>
              <p>Settings → Data &amp; backup → "Create backup" saves app-owned data as a <code>.anos</code> file. Tick "Include external files" for a complete backup that also gathers the PDFs, books and notes your workspace references.</p>
              <h3>Automatic snapshots</h3>
              <p>Turn on daily snapshots for local safety copies in the backups folder; the last five are kept. These are not a substitute for a full backup stored somewhere else.</p>
              <h3>Restore</h3>
              <p>Choose "Restore from backup" and pick the <code>.anos</code> file. A safety copy of your current data is saved first. If files have moved since the backup, use "Find missing files" to relink them.</p>
              <p><button type="button" className="link-btn" onClick={() => go('settings')}>Open Settings → Data &amp; backup</button></p>
            </div>
          )}

          {topic === 'privacy' && (
            <div className="help-guide">
              <h3>AI is optional</h3>
              <p>Annotate Studio works fully without AI. If you add a provider, its API key is stored only on this computer and requests go directly from the app to that provider. Ollama, if installed, runs locally. The app does not upload your files itself.</p>
              <h3>Where things live</h3>
              <table className="help-location-table">
                <tbody>
                  <tr><th>Original PDFs, books, media</th><td>Where you put them — referenced in place</td></tr>
                  <tr><th>Notes &amp; captures</th><td>The folders you chose in Settings</td></tr>
                  <tr><th>Canvas, annotations, books, settings</th><td>App data folder on this computer</td></tr>
                  <tr><th>Backups &amp; recovery copies</th><td>App data folder on this computer</td></tr>
                  <tr><th>AI provider keys</th><td>Stored locally; sent only to your chosen provider</td></tr>
                </tbody>
              </table>
              <p><button type="button" className="link-btn" onClick={() => go('settings')}>Review AI providers</button></p>
            </div>
          )}

          {topic === 'keys' && (
            <div className="shortcut-list-scroll">
              <table className="shortcut-table">
                <tbody>
                  {APP_SHORTCUTS.map((shortcut) => (
                    <tr key={shortcut.keys}>
                      <td><kbd>{shortcut.keys}</kbd></td>
                      <td>{shortcut.action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
