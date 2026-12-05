import type { ViewMode } from '@/store/app';

/** macOS shows the Command key; other platforms show Ctrl. */
export function isMac(): boolean {
  if (typeof navigator === 'undefined') return true;
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

export const MOD = isMac() ? '⌘' : 'Ctrl';


/** Single source of truth for view shortcuts (sidebar labels, handler, Settings). */
export const VIEW_SHORTCUTS: Array<{ key: string; view: ViewMode; label: string }> = [
  { key: '1', view: 'canvas', label: 'Canvas' },
  { key: '.', view: 'boardmap', label: 'Board map' },
  { key: '2', view: 'library', label: 'Library' },
  { key: '3', view: 'books', label: 'Books' },
  { key: '4', view: 'annotations', label: 'Annotations' },
  { key: '5', view: 'flashcards', label: 'Flashcards' },
  { key: '6', view: 'exams', label: 'Exams' },
  { key: '7', view: 'pomodoro', label: 'Pomodoro' },
  { key: '8', view: 'motivation', label: 'Motivation' },
  { key: '9', view: 'inbox', label: 'Inbox' },
  { key: '0', view: 'cards', label: 'Card Library' },
  { key: ',', view: 'settings', label: 'Settings' },
];

export function shortcutFor(view: ViewMode): string {
  const entry = VIEW_SHORTCUTS.find((item) => item.view === view);
  return entry ? `${MOD}+${entry.key}` : '';
}

export const VIEW_KEYS: Record<string, ViewMode> = Object.fromEntries(
  VIEW_SHORTCUTS.map(({ key, view }) => [key, view]),
);

/** Full shortcut sheet, derived from the same map as the handlers. */
export const APP_SHORTCUTS: Array<{ keys: string; action: string }> = [
  {
    keys: `${MOD} + ${VIEW_SHORTCUTS.map((item) => item.key).join(' / ')}`,
    action: `Go to ${VIEW_SHORTCUTS.map((item) => item.label.toLowerCase()).join(', ')}`,
  },
  { keys: `${MOD} + K`, action: 'Search across notes, PDFs, books and highlights' },
  { keys: '/', action: 'Open the canvas filter (text, tag, status, type); Isolate hides non-matches' },
  { keys: '?', action: 'Show this shortcut sheet' },
  { keys: `${MOD} + J`, action: 'Show or hide the assistant' },
  { keys: 'Drag background / Space + drag / middle mouse', action: 'Pan the canvas' },
  { keys: `${MOD} + scroll, pinch`, action: 'Zoom the canvas around the pointer' },
  { keys: `${MOD} + = / ${MOD} + - / ${MOD} + 0`, action: 'Zoom in, out, reset (PDF zoom when a PDF window is active)' },
  { keys: 'Shift + 1 / Shift + 2', action: 'Fit all windows / zoom to the selected window' },
  { keys: `${MOD} + Z / ${MOD} + Shift + Z`, action: 'Undo / redo (layout, or annotations in the active PDF)' },
  { keys: 'Double-click canvas', action: 'Create a note at that spot' },
  { keys: 'Double-click title bar', action: 'Maximize or restore a window' },
  { keys: 'Shift while dragging', action: 'Snap windows to a 20px grid' },
  { keys: 'Alt while dragging or resizing', action: 'Move freely, with no snapping or guides' },
  { keys: 'Alt + ← → ↑ ↓', action: 'Align the selection edges (left, right, top, bottom)' },
  { keys: 'Alt + Shift + ← → / ↑ ↓', action: 'Spread the selection out evenly across or down' },
  { keys: 'M', action: 'Show or hide the canvas minimap' },
  { keys: 'F', action: 'Toggle focus mode for the selected PDF or book (Esc to exit)' },
  { keys: 'Tab / Enter', action: 'Reach a canvas window and focus it on the canvas' },
  { keys: 'Tab (on a mind-map node)', action: 'Add a child idea connected to the node' },
  { keys: 'Enter (on a mind-map label)', action: 'Add a sibling idea' },
  { keys: 'F2 (on a mind-map node)', action: 'Edit the node label' },
  { keys: '← → ↑ ↓ (on a node)', action: 'Navigate the mind-map tree: parent, child, siblings' },
  { keys: 'L / C', action: 'Auto-layout the mind map / collapse or expand a branch' },
  { keys: 'Arrows / Shift+Arrows', action: 'Move the focused window by 10px / 40px' },
  { keys: `${MOD} + Arrows`, action: 'Resize the focused window' },
  { keys: 'Esc while dragging or resizing', action: 'Cancel the move and put everything back' },
  { keys: 'Esc', action: 'Restore a maximized window / deselect' },
  { keys: `${MOD} + Alt + N`, action: 'New note' },
  { keys: 'V H P M T R O A E', action: 'PDF tools: select, highlight, pen, marker, text, rectangle, ellipse, arrow, eraser' },
  { keys: 'Delete', action: 'Delete selected PDF annotations' },
  { keys: `${MOD} + B / I / E / K`, action: 'Bold, italic, code, link in notes' },
  { keys: 'Space, 1–4', action: 'Flip card and rate it while reviewing flashcards' },
];
