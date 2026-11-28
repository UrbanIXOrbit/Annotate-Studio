export type HelpTopic = 'start' | 'files' | 'workspaces' | 'annotations' | 'cards' | 'mindmap' | 'concepts' | 'backup' | 'privacy' | 'keys';

/** Open the in-app help at a specific topic from anywhere in the UI. */
export function openHelp(topic: HelpTopic = 'start'): void {
  window.dispatchEvent(new CustomEvent<HelpTopic>('annotate:show-help', { detail: topic }));
}

export function openShortcuts(): void {
  window.dispatchEvent(new Event('annotate:show-shortcuts'));
}
