/** Pure helpers for templates, snapshots and trash stored alongside the canvas. */

export interface CardTemplate {
  id: string;
  kind: 'card';
  name: string;
  title: string;
  content: string;
  note: string;
  color: string;
  tags: string[];
  cardProps: unknown[];
}

export interface BoardTemplate {
  id: string;
  kind: 'board';
  name: string;
  resources: unknown[];
  connectors: unknown[];
  groups: unknown[];
  regions: unknown[];
  presentationStops: unknown[];
  stacks: unknown[];
  commentThreads: unknown[];
}

export type CanvasTemplate = CardTemplate | BoardTemplate;

export interface BoardSnapshot {
  id: string;
  workspaceId: string;
  boardId: string;
  name: string;
  at: number;
  resources: unknown[];
  connectors: unknown[];
  groups: unknown[];
  regions: unknown[];
  presentationStops: unknown[];
  stacks: unknown[];
  commentThreads: unknown[];
}

export interface TrashEntry {
  id: string;
  kind: 'board' | 'workspace';
  name: string;
  workspaceId: string;
  at: number;
  data: unknown;
}

const text = (value: unknown, fallback = '') => typeof value === 'string' ? value.slice(0, 20000) : fallback;
const list = (value: unknown) => Array.isArray(value) ? value : [];

export function sanitizeTemplates(raw: unknown): CanvasTemplate[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 60).flatMap((entry): CanvasTemplate[] => {
    if (!entry || typeof entry !== 'object') return [];
    const data = entry as Record<string, unknown>;
    const id = text(data.id);
    const name = text(data.name);
    if (!id || !name) return [];
    if (data.kind === 'board') {
      return [{
        id, kind: 'board', name: name.slice(0, 80),
        resources: list(data.resources), connectors: list(data.connectors), groups: list(data.groups), regions: list(data.regions), presentationStops: list(data.presentationStops), stacks: list(data.stacks), commentThreads: list(data.commentThreads),
      }];
    }
    return [{
      id, kind: 'card', name: name.slice(0, 80),
      title: text(data.title), content: text(data.content), note: text(data.note), color: text(data.color),
      tags: list(data.tags).filter((tag): tag is string => typeof tag === 'string').slice(0, 30),
      cardProps: list(data.cardProps),
    }];
  });
}

export function sanitizeSnapshots(raw: unknown): BoardSnapshot[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).flatMap((entry): BoardSnapshot[] => {
    if (!entry || typeof entry !== 'object') return [];
    const data = entry as Record<string, unknown>;
    const id = text(data.id);
    if (!id) return [];
    return [{
      id,
      workspaceId: text(data.workspaceId),
      boardId: text(data.boardId),
      name: text(data.name).slice(0, 80),
      at: typeof data.at === 'number' && Number.isFinite(data.at) ? data.at : Date.now(),
      resources: list(data.resources), connectors: list(data.connectors), groups: list(data.groups), regions: list(data.regions), presentationStops: list(data.presentationStops), stacks: list(data.stacks), commentThreads: list(data.commentThreads),
    }];
  });
}

export function sanitizeTrash(raw: unknown): TrashEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).flatMap((entry): TrashEntry[] => {
    if (!entry || typeof entry !== 'object') return [];
    const data = entry as Record<string, unknown>;
    const id = text(data.id);
    const kind = data.kind === 'board' ? 'board' : data.kind === 'workspace' ? 'workspace' : null;
    if (!id || !kind) return [];
    return [{
      id, kind,
      name: text(data.name).slice(0, 80),
      workspaceId: text(data.workspaceId),
      at: typeof data.at === 'number' && Number.isFinite(data.at) ? data.at : Date.now(),
      data: data.data,
    }];
  });
}

/** Validate a captured media reference stored on a card. */
export function sanitizeMediaRef(raw: unknown): { filePath: string; title: string; seconds: number } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const data = raw as Record<string, unknown>;
  if (typeof data.filePath !== 'string' || !data.filePath.trim()) return undefined;
  const seconds = typeof data.seconds === 'number' && Number.isFinite(data.seconds) ? Math.max(0, data.seconds) : 0;
  return {
    filePath: data.filePath.trim().slice(0, 4000),
    title: typeof data.title === 'string' && data.title.trim() ? data.title.slice(0, 200) : 'Media',
    seconds,
  };
}
