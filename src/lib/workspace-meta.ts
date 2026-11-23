/** Stable IDs for workspace icons; rendered as lucide icons in the UI. */
export const WORKSPACE_ICONS = [
  'folder', 'book', 'flask', 'atom', 'ruler', 'palette', 'music',
  'dna', 'leaf', 'brain', 'pen', 'archive-box', 'landmark', 'laptop',
  'bookmark', 'star',
] as const;

export type WorkspaceIconId = (typeof WORKSPACE_ICONS)[number];

export const WORKSPACE_COLORS = [
  '#2563EB', '#7C3AED', '#DB2777', '#DC2626', '#EA580C',
  '#CA8A04', '#16A34A', '#0D9488', '#0891B2', '#4F46E5',
] as const;

export const DEFAULT_WORKSPACE_COLOR: string = WORKSPACE_COLORS[0];
export const MAX_WORKSPACE_DESCRIPTION = 240;

const iconSet = new Set<string>(WORKSPACE_ICONS);
const colorSet = new Set<string>(WORKSPACE_COLORS);

/** Emoji from the original icon picker, mapped so existing workspaces keep a sensible marker. */
const LEGACY_EMOJI: Record<string, WorkspaceIconId> = {
  '📁': 'folder', '📚': 'book', '📖': 'book', '🧪': 'flask', '🔬': 'atom',
  '📐': 'ruler', '🎨': 'palette', '🎧': 'music', '🧬': 'dna', '🌱': 'leaf',
  '🧠': 'brain', '✍️': 'pen', '🗂️': 'archive-box', '🏛️': 'landmark',
  '💻': 'laptop', '🔖': 'bookmark', '⭐': 'star',
};

export function normalizeWorkspaceIcon(value: unknown): WorkspaceIconId | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (iconSet.has(trimmed)) return trimmed as WorkspaceIconId;
  return LEGACY_EMOJI[trimmed];
}

export function normalizeWorkspaceColor(value: unknown): string | undefined {
  return typeof value === 'string' && colorSet.has(value.trim().toUpperCase())
    ? value.trim().toUpperCase()
    : undefined;
}

export function normalizeWorkspaceDescription(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, MAX_WORKSPACE_DESCRIPTION);
  return trimmed || undefined;
}

export function workspaceColor(workspace: { color?: string } | undefined): string {
  return (workspace && normalizeWorkspaceColor(workspace.color)) || DEFAULT_WORKSPACE_COLOR;
}
