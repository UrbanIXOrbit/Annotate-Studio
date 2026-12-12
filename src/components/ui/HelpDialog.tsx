'use client';

import React, { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Database, FileText, FolderOpen, Highlighter, Layers, LibraryBig, Link2, Network, ShieldCheck, Sparkles } from 'lucide-react';
import Dialog from './Dialog';
import { APP_SHORTCUTS, MOD } from '@/lib/view-shortcuts';
import { openHelp, type HelpTopic } from '@/lib/help';
import { useApp } from '@/store/app';
import { useSettings } from '@/store/settings';
import { cn } from '@/lib/utils';

const TOPICS: { id: HelpTopic; label: string; icon: React.ReactNode }[] = [
  { id: 'start', label: 'Getting started', icon: <Sparkles size={14} /> },
  { id: 'files', label: 'External files', icon: <FolderOpen size={14} /> },
  { id: 'workspaces', label: 'Workspaces', icon: <Layers size={14} /> },
  { id: 'annotations', label: 'Annotations', icon: <Highlighter size={14} /> },
  { id: 'cards', label: 'Card Library', icon: <LibraryBig size={14} /> },
  { id: 'mindmap', label: 'Mind maps', icon: <Network size={14} /> },
  { id: 'concepts', label: 'Concept links', icon: <Link2 size={14} /> },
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
    // Tauri IPC is unavailable in a plain browser; DOM events still work there.
    try {
      void listen<string>('annotate:menu-help', (event) => {
        if (!disposed) show(event.payload);
      }).then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      }).catch(() => {});
    } catch {
      // Browser-only mode: skip native menu events.
    }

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
              <p><button type="button" className="link-btn" onClick={() => setTopic('mindmap')}>4. Build a mind map from notes</button></p>
              <p><button type="button" className="link-btn" onClick={() => setTopic('concepts')}>5. Let your titles link themselves</button></p>
              <p><button type="button" className="link-btn" onClick={() => setTopic('backup')}>6. Back up your work</button></p>
              <p><button type="button" className="link-btn" onClick={() => setTopic('privacy')}>7. AI is optional and private by default</button></p>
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
              <p>New notes are created in a folder you choose, not in app storage. Set it in Library or Settings → Data &amp; backup. Use <kbd>{MOD} + Alt + I</kbd> anywhere to capture a thought into it.</p>
              <h3>If a file moves</h3>
              <p>Settings → Data &amp; backup → "Find missing files" reconnects references whose originals were moved or renamed.</p>
              <p><button type="button" className="link-btn" onClick={() => go('library')}>Go to Library</button></p>
            </div>
          )}

          {topic === 'workspaces' && (
            <div className="help-guide">
              <h3>One canvas per project</h3>
              <p>Each workspace has its own canvas windows, library references, notes, collections and recent files. Physical files can be shared between workspaces — only the references are separate.</p>
              <h3>Canvases inside a workspace</h3>
              <p>A workspace can hold several canvases. Use the canvas switcher at the left of the canvas toolbar to switch, rename, create or delete a canvas. Each canvas has its own windows and connections but shares the workspace's library, notes, tags and settings.</p>
              <p>To include another canvas on the one you are viewing, choose <strong>Place canvas link…</strong> in the canvas switcher and pick from the list of other canvases — including canvases in other workspaces, shown as "Workspace / Canvas". The active canvas is not listed, so you cannot link a canvas to itself.</p>
              <p>A placed link shows a small preview, the target's name, and the workspaces that link back to it. Clicking "Open canvas" switches to the target; the switcher also has a Back button for your recent canvases.</p>
              <p>Drag a window onto a board link to move that window into the linked canvas. Canvas names and their contents are searchable and appear in the knowledge graph.</p>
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

          {topic === 'cards' && (
            <div className="help-guide">
              <h3>One library per workspace</h3>
              <p>The Card Library (sidebar, shortcut <kbd>0</kbd>) belongs to the active workspace, just like the main Library. Switch workspaces to see their cards. Undo and redo buttons sit beside the view switcher, or use <kbd>Ctrl</kbd>+<kbd>Z</kbd> and <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd>.</p>
              <h3>Cards, not rows</h3>
              <p>Cards appear as tiles showing their text, tags and source book. Right-click a tile (or use the ⋯ button) for actions: open on canvas, edit card, star, or delete. Double-click a tile to open it on the canvas. The card can be fully edited here — the canvas window stays clean.</p>
              <h3>Three views</h3>
              <p><strong>Cards</strong> shows a simple grid. <strong>Kanban</strong> groups by a shared select property — <strong>Status</strong> by default — by <strong>Tag</strong>, or by source book. A card with several tags appears in each matching column. Drag a tile into a Status column to change just that value; drag into a Tag column to <strong>add</strong> that tag while keeping the others. The Untagged and source-book columns are read-only — dragging never removes a tag. Use "Add Status to N cards" to seed the property in one step. <strong>Groups</strong> is a layout of your canvas groups: each group gets its own section with its cards, plus an Ungrouped section.</p>
              <h3>Select cards and make groups</h3>
              <p>Every card tile has a checkbox, and the toolbar has <strong>Select all</strong>. <strong>Group on canvas</strong> creates a canvas group, arranges those cards together and opens the canvas so you can see it. The action bar also lets you add the selection to an existing group or free them. In a group section, the eye button shows only that group's cards in the grid; the pencil renames it and the last button ungroups it. Deleting a card asks for confirmation first.</p>
              <h3>Properties</h3>
              <p>Choose <strong>Edit card…</strong> from a card's context menu to edit everything without returning to the canvas: title, captured quote, personal note, colour, star, tags, and the card's own properties. Select fields use a dropdown, dates a date picker and numbers a numeric field; values are checked before saving.</p>
              <h3>Source documents</h3>
              <p>The same dialog shows where a captured quote came from. <strong>Open source</strong> jumps to the page (and exact paragraph for e-books), <strong>Relink source…</strong> points the card at a moved or replaced file, and <strong>Remove</strong> clears the reference. Relinking asks for the desktop file picker and grants access to the chosen file. All edits are saved together with <strong>Save changes</strong>, as one undo step.</p>
              <h3>Minimap</h3>
              <p>Enlarge the minimap with its corner button for a bigger, scrollable overview: wheel zooms the map, clicking a window jumps the canvas to it, and larger windows show their titles. The ruler below the map measures the horizontal axis; the slim ruler on its left measures the vertical axis. Both show item marks and a highlighted visible band, and you can drag either ruler to scrub. The toggle in the minimap corner switches axes between Independent (each ruler stays global and moves one axis) and Linked: selecting a position on one ruler scopes the other ruler to the items that lie at that position, so it rescales to their extent and updates as you scrub. A crosshair shows the shared focus. The blue viewport rectangle itself can be dragged in both directions to pan the canvas. With the minimap enlarged, the ruler beneath it measures canvas space: graduations are spaced by world distance, coloured marks sit at each item's real horizontal position, and a highlighted band shows the visible slice. Drag the ruler to scrub the canvas, hover a mark for its title, or use arrow keys when the ruler is focused. Fit all may leave a small zoom; mouse wheel panning now keeps a consistent on-screen speed at any zoom.</p>
              <p>Press <strong>/</strong> or use the <strong>Filter</strong> button in the canvas toolbar to focus on a subset of items without moving anything. Filter by text (quoted phrases supported), tag, Status or item type; categories combine together. Non-matches dim in place, so PDF pages, scroll positions and in-progress edits survive — turn on <strong>Isolate</strong> to hide them completely instead. The minimap, rulers and connectors follow the same match set, and search jumps clear the filter automatically so a result is never hidden. <strong>Esc</strong> in the filter field clears it; board switches always start unfiltered.</p>
                            <p>The <strong>Map / Table</strong> switch in the canvas toolbar gives the same board a second lens. Table view lists every item as a row, with per-card properties as sortable columns. You can edit titles and property values in place, add a shared property column to the selected cards, open the full card editor, and use <strong>Show on canvas</strong> (or double-click a row) to jump back to the item. Tags can be edited in place, and clicking a link count lists the connected items so you can jump to either one. Everything writes through the same canvas store, so undo/redo, the Card Library, Kanban and snapshots stay in sync — Ctrl+Z, Ctrl+D, Ctrl+A and / work in the table too. Sort order survives switching back to the map. The soft filter and selection are shared between the two views; table view is temporarily unavailable while a window is maximized or in focus mode.</p>
                                                        <p>A folded region can behave in three ways, chosen per region in the Regions panel: <strong>Chip</strong> shrinks it to a label, <strong>Smart reclaim</strong> packs nearby items into the freed area, and <strong>Paper fold</strong> closes the area like a page so items on the trailing side slide closer. Each mode saves positions and expands back exactly, with one undo step.</p>
                                                                      <p><strong>Comments.</strong> The <strong>Comment</strong> toolbar button opens a small trigger panel. Choose <strong>Place on canvas</strong> and click anywhere to drop a movable comment window, or choose an item to attach a comment to it. A comment is a normal canvas element: drag, resize, lock, hide, pin and connect it like any other item. Inside it you can write a series of text blocks with <strong>Add another comment</strong>, and remove individual blocks. A linked comment follows its item when that item moves; use the unlink button to detach it. There is no conversation panel, resolve state or threading — just text you can write and move around the canvas.</p>
<p><strong>Sticky-note stacks.</strong> Dragging a card on top of another one collapses them into a stack chip showing the count; clicking the chip fans the cards out into a nearby grid, and clicking it again restacks them at their exact previous spots. Select several cards and use <strong>Arrange → Stack selection</strong> to do the same deliberately. Stacks are undoable and saved with the board. Creating new items is deliberately different: new cards, notes and imported files are always placed in free space around existing items, so creation never overlaps anything and never forms a stack automatically.</p>
              <p>The <strong>Search</strong> button on the canvas opens a board-local search bar. It searches the extracted text of PDFs and books, notes, cards, articles and annotation quotes for the items on the current board — not just their titles. Results are grouped by canvas item with a match count; click a group to jump to it, or open a match to go to the exact PDF page or book position. Matching items get a blue outline. The desktop app indexes file text in the background and reuses the cache; the browser preview can only search text already in memory.</p>
<p><strong>Side-by-side reading.</strong> Right-click a PDF or book window and choose <strong>Link scroll…</strong> to open a dialog listing the other PDF/book windows on the canvas, then pick one to pair with. While linked, scrolling one moves the other to the same reading fraction, so you can compare a paper with a response to it. When one document reaches its end it stops driving the other, so you can keep reading the longer one; scroll either window again to resume the link. A paused badge appears in the linked windows and in the dialog. Right-click again and choose <strong>Unlink scroll</strong> to stop. The link is a temporary view mode and is not saved with the board.</p>
<p><strong>Presentation / guided tour.</strong> The <strong>Present</strong> button opens the tour editor for the current board. A stop is a saved camera target plus a title and optional speaker note. Add one from the <strong>current selection</strong> (click an item on the canvas, Ctrl/Cmd-click or Shift-click to add more, or Shift-drag a marquee), from a <strong>mapped region</strong> listed in the panel, or from the <strong>whole canvas</strong>. An item stop frames those exact items even if you move them later; a region stop always frames its rectangle. Each stop row shows its target and a crosshair button that <strong>retargets it to your current selection</strong>, so you can revise a stop without deleting it. Rows also let you edit the title/note, move the stop up or down, and remove it.</p>
              <p>Starting the tour hides the panels and moves the camera smoothly to each stop in turn, showing its title, note and progress. Use the on-screen Previous/Next buttons, the arrow keys or PageUp/PageDown to move between stops, and Esc to exit. Panning, selection and note creation are suspended while presenting so the tour stays on script. Stops are saved with the board and each edit is one undo step; switching boards exits the tour. Table view has no camera, so Present is unavailable there.</p>
<p>The board switcher menu can export the current canvas as a full-board <strong>PDF</strong> (vector, with selectable text), <strong>SVG</strong> or <strong>PNG</strong> image, alongside the existing JSON export. It draws every visible card, window, connector, group frame and mapped region at its real position, with relationship colours and labels; hidden and folded-away items are left out. The desktop app opens a Save dialog and the browser downloads the file.</p>
<p>The <strong>Board map</strong> view zooms out to the whole workspace: every canvas is a node and every board link is a line. Drag the map to pan, use the wheel or the corner buttons to zoom, search for a board, and click a node for details. Double-click a node or press Open board to switch to it. Isolated boards are counted at the top. Only boards in non-archived workspaces appear.</p>
<p><strong>Mapped regions</strong> are named, typed rectangles drawn on the canvas — open the <strong>Regions</strong> panel and choose Draw a region, then drag on empty canvas. Optionally type a category name before drawing; regions with the same name group together in the panel and share a colour. Leave it empty for no category. Items are discovered automatically by their position, so moving a card in or out changes membership. The panel groups regions by your category names; clicking one jumps the view to it and selects its items. With containment on, manual drags keep items inside the region; grow-to-fit or auto-grow expands it instead, stopping before a neighbouring region. Fold hides a region's contents, and removing a region never deletes its items. Regions appear on the minimap and in the board table, and are saved with the board's snapshots and templates.</p>
<p>The <strong>Arrange</strong> menu also offers intent-based layouts. <strong>Tidy up</strong> untangles only overlapping windows while keeping groups and linked chains together. <strong>Cluster linked cards</strong> groups cards by their connector neighbourhoods into labelled columns. Right-click an item that has at least one connector and choose <strong>Smart arrange linked cluster…</strong> to lay out just its connected group as a grid, row, column or flow; the layout is placed clear of other items, and you can optionally create a group for it. <strong>Group by Status</strong> and <strong>Group by tag</strong> build labelled columns from the card properties you already use, and <strong>Clear generated groups</strong> removes those generated frames without deleting any card. All of these move windows only — links, tags, properties and content stay untouched — and generated groups can be undone.</p>
<p>Right-click any window for per-item controls: <strong>Lock item</strong> fixes its position (it cannot be dragged, resized, nudge-moved or closed until unlocked), <strong>Pin on top</strong> keeps it above other windows, and <strong>Hide item</strong> tucks it away as a ghost chip on the canvas with a Show button. Hidden items are excluded from selection, alignment and the minimap just like a collapsed group; unlocking, hiding and pinning are undoable. A ⌘K search jump or double-clicking the ghost restores a hidden item automatically.</p>
<p>Right-click any arrow between items to give it a relationship: <strong>Supports, Contradicts, Derives from, Cites, Leads to</strong> or <strong>Related to</strong>. Each kind has its own colour and line style, so a busy board reads at a glance without needing labels. Existing arrows stay untyped and look exactly as before. The <strong>Relations</strong> button in the toolbar opens a legend with counts; click a kind there to fade every other arrow, including on the minimap. Arrow labels and the arrowhead toggle still work independently.</p>
              <h3>Canvas sections</h3>
              <p>Right-click a group and choose <strong>Mark as section</strong> to add it to the Sections panel (toolbar). Sections have a name and can be collapsed. Click a section in the panel to jump the view to it and select its cards, or use <strong>Section from selection</strong> to create one from the windows you have selected. Sections are saved with the canvas.</p>
              <h3>Group on canvas</h3>
              <p>In Kanban, click <strong>Group on canvas</strong> to arrange the current cards into coloured frames by a select property or source book. A card can have several tags, so while grouping by Tag, select the specific cards you want grouped first — the button then groups that selection. <strong>Clear generated groups</strong> removes generated frames without moving the cards.</p>
            </div>
          )}

          {topic === 'mindmap' && (
            <div className="help-guide">
              <h3>Start a map</h3>
              <p>Click <strong>Mind map</strong> in the canvas toolbar to place your first node, or right-click a note card and choose "Add child" to turn it into a node. Nodes are ordinary cards connected by arrows, so they live in your workspace and are included in backups.</p>
              <h3>Grow it with the keyboard</h3>
              <p>Focus a node (Tab reaches it), then press <kbd>Tab</kbd> for a new child or <kbd>Enter</kbd> on its label for a sibling. <kbd>F2</kbd> edits a label, <kbd>Delete</kbd> removes a node, and <kbd>C</kbd> collapses or expands a branch. Nodes can also be edited by clicking them.</p>
              <h3>Tidy up</h3>
              <p>Use the arrow keys to move through the tree: <kbd>←</kbd> to the parent, <kbd>→</kbd> to the first child, <kbd>↑</kbd>/<kbd>↓</kbd> between siblings. Holding Ctrl/Cmd with the arrows still moves the window itself.</p>
              <p>Press <kbd>L</kbd> or choose "Auto layout" from a node's context menu to arrange the whole map. Drag nodes whenever you want — connections follow automatically. Collapsed branches are hidden, not deleted, and newly added children stay hidden until you expand.</p>
              <p>Drag a node onto another node and release to re-parent it; the target is highlighted while you drag. Dropping on empty space just moves the node.</p>
              <p>Click <strong>Outline</strong> in the canvas toolbar to create a fresh root idea and open its outline editor. The editor closes after you apply, so you can see the result. To edit an existing map, click a node and choose <strong>Edit as outline</strong> from its menu — the editor shows that branch only, not every outline at once.</p>
              <p>The editor shows faint vertical guides for each level, with a numbered strip above them. Press <kbd>Tab</kbd> to indent a line, <kbd>Shift + Tab</kbd> to outdent, and <kbd>Enter</kbd> to continue at the same level. Then click <strong>Apply</strong> — renames, new ideas, deletions and re-parenting are applied together as one undo step. <kbd>{MOD} + Enter</kbd> also applies.</p>
              <p>The node's context menu can colour branches, export the whole map as a Markdown outline, OPML or an SVG image, convert a node back to a note card, or delete an entire branch.</p>
              <p>In Settings → Interface → "Mind maps" you can choose left-to-right, top-to-bottom or radial layout, and turn on automatic tidying so the map stays neat as it grows.</p>
              <p><button type="button" className="link-btn" onClick={() => go('canvas')}>Go to canvas</button></p>
            </div>
          )}

          {topic === 'concepts' && (
            <div className="help-guide">
              <h3>What it does</h3>
              <p>Give a card a meaningful title — "Mitochondria", "Photosynthesis", "Due process". That title becomes a concept. Whenever the same words appear in a note or in a PDF/book highlight, Annotate Studio connects them for you. You don't need to type a link.</p>
              <h3>How to use it</h3>
              <p>Just write and annotate normally. There is nothing to switch on. Titles of two letters or fewer, and generic words like "note" or "idea", are ignored. Whole words only — "gene" will not match "genetics".</p>
              <h3>Where to see the links</h3>
              <p>Open the <strong>link graph</strong> from the toolbar: concept links appear as dashed lines alongside your wiki links. On a card, a small link chip shows how many documents mention it — click it to open the graph at that card. In the <strong>Annotations</strong> tab, matching highlights show a concept chip.</p>
              <h3>Safe by design</h3>
              <p>Nothing is written into your notes, cards or PDFs. Links are computed from what is currently in your workspace. Rename the card or remove the sentence and the link disappears on its own. Ordinary <kbd>[[wiki links]]</kbd> still work exactly as before.</p>
              <p><button type="button" className="link-btn" onClick={() => go('canvas')}>Go to canvas</button></p>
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
              <h3>Study activity journal</h3>
              <p>A local journal records study sessions, flashcard reviews and exams so the app can show your stats. It stays on this device and is never uploaded. You can view it, turn it off or clear it in Settings → Data &amp; backup → "Study activity".</p>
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
              <p className="muted">Focus a window and use arrow keys to move it; hold Ctrl/⌘ with arrows to resize, or Shift for larger steps. Mind-map nodes add Tab for a child, Enter for a sibling, F2 to rename, C to collapse and L to lay out. Connector paths are keyboard-focusable: Enter selects and Delete removes; the selected connector's toolbar has label, arrow, reverse and delete actions.</p>
              <p className="muted">Press {MOD} + Shift + P for the command palette — search and run actions such as “Fit all windows”, “New mind map” or “Toggle minimap”. {MOD} + K still searches your content. You can change the global keys in Settings → Shortcuts.</p>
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
