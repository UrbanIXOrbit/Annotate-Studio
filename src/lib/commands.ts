import { useApp } from '@/store/app';
import { useCanvas } from '@/store/canvas';
import { useLibrary } from '@/store/library';
import { useRegionsPanel } from '@/store/regions-panel';
import { useSectionsPanel } from '@/store/sections-panel';
import { useSearch } from '@/store/search';
import { useSettings } from '@/store/settings';
import { createNewNote } from '@/lib/workspace-actions';
import { createMindmap } from '@/lib/mindmap-actions';
import { VIEW_SHORTCUTS } from '@/lib/view-shortcuts';

export type CommandCategory = 'Navigate' | 'Find' | 'Create' | 'Canvas' | 'Study';

export interface CommandDefinition {
  id: string;
  title: string;
  category: CommandCategory;
  keywords?: string;
  /** Settings binding id, used to show the current key in the palette. */
  bindingId?: string;
  run: () => void | Promise<unknown>;
}

const navigate = VIEW_SHORTCUTS.map<CommandDefinition>(({ view, label }) => ({
  id: `view:${view}`,
  title: `Go to ${label}`,
  category: 'Navigate',
  keywords: `view open switch ${label}`,
  bindingId: `view:${view}`,
  run: () => useApp.getState().setView(view),
}));

/** All actions the palette can run. Kept in one place so the palette and the
 * keyboard handler agree on what each action does. */
export const COMMANDS: CommandDefinition[] = [
  ...navigate,
  {
    id: 'action:search',
    title: 'Search all content',
    category: 'Find',
    keywords: 'find notes pdfs books highlights',
    bindingId: 'action:search',
    run: () => useSearch.getState().show(),
  },
  {
    id: 'action:palette',
    title: 'Open the command palette',
    category: 'Find',
    keywords: 'commands actions keyboard',
    bindingId: 'action:palette',
    run: () => useApp.getState().showPalette(),
  },
  {
    id: 'action:assistant',
    title: 'Show or hide the assistant',
    category: 'Find',
    keywords: 'chat ai tutor',
    bindingId: 'action:assistant',
    run: () => {
      const app = useApp.getState();
      if (app.currentView !== 'canvas') app.setView('canvas');
      app.setChatOpen(!app.chatOpen || app.currentView !== 'canvas');
    },
  },
  {
    id: 'action:help',
    title: 'Show keyboard shortcuts',
    category: 'Find',
    keywords: 'help keys help',
    bindingId: 'action:help',
    run: () => window.dispatchEvent(new CustomEvent('annotate:show-shortcuts')),
  },
  {
    id: 'create:mindmap',
    title: 'New mind map',
    category: 'Create',
    keywords: 'outline idea canvas',
    run: () => {
      createMindmap();
      useApp.getState().setView('canvas');
    },
  },
  {
    id: 'create:note',
    title: 'New note',
    category: 'Create',
    keywords: 'markdown write',
    run: () => {
      void createNewNote();
      useApp.getState().setView('canvas');
    },
  },
  {
    id: 'canvas:fit',
    title: 'Fit all windows in view',
    category: 'Canvas',
    keywords: 'zoom frame overview',
    run: () => useCanvas.getState().fitToContent(),
  },
  {
    id: 'canvas:minimap',
    title: 'Show or hide the minimap',
    category: 'Canvas',
    keywords: 'map overview ruler',
    run: () => useCanvas.getState().setMinimapCollapsed(!useCanvas.getState().minimapCollapsed),
  },
  {
    id: 'canvas:filter',
    title: 'Show or hide the canvas filter',
    category: 'Canvas',
    keywords: 'tag status type isolate',
    run: () => useCanvas.getState().setFilterOpen(!useCanvas.getState().filterOpen),
  },
  {
    id: 'canvas:regions',
    title: 'Show or hide mapped regions',
    category: 'Canvas',
    keywords: 'areas sections map',
    run: () => useRegionsPanel.getState().toggle(),
  },
  {
    id: 'canvas:sections',
    title: 'Show or hide canvas sections',
    category: 'Canvas',
    keywords: 'groups frames',
    run: () => useSectionsPanel.getState().toggle(),
  },
  {
    id: 'canvas:undo',
    title: 'Undo the last canvas change',
    category: 'Canvas',
    keywords: 'revert history',
    run: () => useCanvas.getState().undo(),
  },
  {
    id: 'canvas:redo',
    title: 'Redo the last canvas change',
    category: 'Canvas',
    keywords: 'history repeat',
    run: () => useCanvas.getState().redo(),
  },
  {
    id: 'study:refresh',
    title: 'Refresh the library',
    category: 'Study',
    keywords: 'files rescan reload',
    run: () => void useLibrary.getState().refresh(),
  },
  {
    id: 'settings:new-items-at-pointer',
    title: 'Toggle placing new items at the pointer',
    category: 'Study',
    keywords: 'placement create setting',
    run: () => useSettings.getState().update({ newItemAtPointer: !useSettings.getState().newItemAtPointer }),
  },
];

/** Rank commands for a query. Prefix matches outrank substring matches. */
export function matchCommands(query: string): CommandDefinition[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return COMMANDS;
  const scored = COMMANDS.map((command) => {
    const title = command.title.toLowerCase();
    const extra = (command.keywords ?? '').toLowerCase();
    let score = 0;
    if (title.startsWith(needle)) score = 100;
    else if (title.includes(needle)) score = 60;
    else if (extra.includes(needle)) score = 20;
    else if (title.split(/\s+/).some((word) => word.startsWith(needle))) score = 40;
    return { command, score };
  }).filter((entry) => entry.score > 0);
  scored.sort((a, b) => b.score - a.score || a.command.title.localeCompare(b.command.title));
  return scored.map((entry) => entry.command);
}
