import { isMac, MOD, VIEW_SHORTCUTS } from './view-shortcuts.ts';
import type { ViewMode } from '@/store/app';

/** Action ids are stable so user bindings survive app updates. */
export const DEFAULT_BINDINGS: Record<string, string> = {
  ...Object.fromEntries(VIEW_SHORTCUTS.map(({ view, key }) => [`view:${view}`, `Mod+${key}`])),
  'action:search': 'Mod+K',
  'action:assistant': 'Mod+J',
  'action:help': '?',
  'action:palette': 'Mod+Shift+P',
};

export const SHORTCUT_LABELS: Record<string, string> = {
  ...Object.fromEntries(VIEW_SHORTCUTS.map(({ view, label }) => [`view:${view}`, `Go to ${label}`])),
  'action:search': 'Search all content',
  'action:assistant': 'Show or hide the assistant',
  'action:help': 'Show the shortcut sheet',
  'action:palette': 'Open the command palette',
};

/** Display order in Settings; navigation first, then global actions. */
export const REMAPPABLE_IDS: string[] = [
  ...VIEW_SHORTCUTS.map(({ view }) => `view:${view}`),
  'action:search',
  'action:assistant',
  'action:palette',
  'action:help',
];

const IGNORED = new Set(['Control', 'Meta', 'Shift', 'Alt', 'CapsLock']);

/** Normalize a key event to a stored binding string (e.g. `Mod+Shift+P`). */
export function comboFromEvent(event: KeyboardEvent): string {
  const key = event.key;
  if (IGNORED.has(key)) return '';
  if (key === '?') return '?';
  const parts: string[] = [];
  if (event.metaKey || event.ctrlKey) parts.push('Mod');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(key === ' ' ? 'Space' : key.length === 1 ? key.toUpperCase() : key);
  return parts.join('+');
}

/** Reject bindings that cannot be triggered reliably (a bare modifier). */
export function isValidCombo(combo: string): boolean {
  return combo.length > 0 && combo.length <= 40 && !IGNORED.has(combo);
}

export function formatCombo(combo: string): string {
  if (!combo) return '';
  if (combo === '?') return '?';
  const shift = isMac() ? '⇧' : 'Shift';
  const alt = isMac() ? '⌥' : 'Alt';
  return combo
    .split('+')
    .map((part) => (part === 'Mod' ? MOD : part === 'Shift' ? shift : part === 'Alt' ? alt : part === 'Space' ? 'Space' : part))
    .join(isMac() ? '' : '+');
}

/** First binding whose combo matches the event; `overrides` are user remaps. */
export function findBindingForEvent(event: KeyboardEvent, overrides: Record<string, string> = {}): string | null {
  const combo = comboFromEvent(event);
  if (!combo) return null;
  // More specific combos win if a user has assigned the same key to two actions.
  const ids = Object.keys(DEFAULT_BINDINGS).sort((a, b) => (overrides[b] ?? DEFAULT_BINDINGS[b]).length - (overrides[a] ?? DEFAULT_BINDINGS[a]).length);
  for (const id of ids) {
    if ((overrides[id] ?? DEFAULT_BINDINGS[id]) === combo) return id;
  }
  return null;
}

export function viewForBinding(id: string): ViewMode | null {
  if (!id.startsWith('view:')) return null;
  const view = id.slice(5) as ViewMode;
  return VIEW_SHORTCUTS.some((item) => item.view === view) ? view : null;
}
