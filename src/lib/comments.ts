/** Threaded comments anchored to a card or a point on the canvas. Pure model + mention parsing. */

export type CommentAnchor =
  | { kind: 'resource'; resourceId: string }
  | { kind: 'point'; x: number; y: number };

export interface CommentMessage {
  id: string;
  text: string;
  createdAt: number;
  mentions: string[];
}

export interface CommentThread {
  id: string;
  anchor: CommentAnchor;
  resolved: boolean;
  createdAt: number;
  messages: CommentMessage[];
}

export interface MentionCard { id: string; title: string }

/** Find cards mentioned as @Title in a message, longest titles first. */
export function extractMentions(text: string, cards: readonly MentionCard[]): string[] {
  const found = new Set<string>();
  const sorted = [...cards].sort((a, b) => b.title.length - a.title.length);
  for (const card of sorted) {
    if (!card.title.trim()) continue;
    const escaped = card.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`@${escaped}(?![\\p{L}\\p{N}_])`, 'iu').test(text)) found.add(card.id);
  }
  return [...found];
}

/** Split a message into plain and mention segments for display. */
export function mentionSegments(text: string, cards: readonly MentionCard[]): Array<{ text: string; resourceId?: string }> {
  const mentions = extractMentions(text, cards);
  if (mentions.length === 0) return [{ text }];
  const named = cards.filter((card) => mentions.includes(card.id)).sort((a, b) => b.title.length - a.title.length);
  const pattern = new RegExp(`(@(?:${named.map((card) => card.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))(?![\\p{L}\\p{N}_])`, 'giu');
  const result: Array<{ text: string; resourceId?: string }> = [];
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > cursor) result.push({ text: text.slice(cursor, at) });
    const name = match[1].slice(1);
    const card = named.find((item) => item.title.localeCompare(name, undefined, { sensitivity: 'base' }) === 0);
    result.push({ text: match[1], resourceId: card?.id });
    cursor = at + match[0].length;
  }
  if (cursor < text.length) result.push({ text: text.slice(cursor) });
  return result;
}

export function migrateCommentThreads(raw: unknown, makeId: () => string): CommentThread[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const threads: CommentThread[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const data = entry as Record<string, unknown>;
    const anchor = data.anchor && typeof data.anchor === 'object' ? data.anchor as Record<string, unknown> : null;
    if (!anchor) continue;
    let parsed: CommentAnchor | null = null;
    if (anchor.kind === 'resource' && typeof anchor.resourceId === 'string') parsed = { kind: 'resource', resourceId: anchor.resourceId };
    else if (anchor.kind === 'point' && typeof anchor.x === 'number' && typeof anchor.y === 'number'
      && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) parsed = { kind: 'point', x: anchor.x, y: anchor.y };
    if (!parsed) continue;
    const id = typeof data.id === 'string' && data.id && !seen.has(data.id) ? data.id : makeId();
    seen.add(id);
    const messages: CommentMessage[] = Array.isArray(data.messages) ? data.messages.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const message = item as Record<string, unknown>;
      if (typeof message.text !== 'string' || !message.text.trim()) return [];
      return [{
        id: typeof message.id === 'string' && message.id ? message.id : makeId(),
        text: message.text.slice(0, 4000),
        createdAt: typeof message.createdAt === 'number' && Number.isFinite(message.createdAt) ? message.createdAt : Date.now(),
        mentions: Array.isArray(message.mentions) ? message.mentions.filter((value): value is string => typeof value === 'string') : [],
      }];
    }) : [];
    threads.push({
      id,
      anchor: parsed,
      resolved: data.resolved === true,
      createdAt: typeof data.createdAt === 'number' && Number.isFinite(data.createdAt) ? data.createdAt : Date.now(),
      messages,
    });
  }
  return threads;
}
