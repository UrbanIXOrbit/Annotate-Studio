import { foldForSearch } from './global-search.ts';

/**
 * The one shared cache of extracted file text, keyed by path and versioned
 * with the same `fileKey` identity the search and graph stores already used.
 *
 * Both stores index the same note files. Keeping separate caches meant the
 * corpus text lived two or three times in memory (graph markdown, search
 * text, and search's lowercase copy). Here the text — and its one lowercase
 * form — is extracted once and referenced by both consumers.
 */
export interface SharedTextEntry {
  /** `fileKey` identity of the file version this text came from. */
  key: string;
  text: string;
  /** Folded lowercase text (diacritic-insensitive), computed once at insertion. */
  lower: string;
  /** Search document kind (`pdf` | `book` | `note`), when known. */
  kind?: string;
  /** Display title (filename stem), when known. */
  title?: string;
  /** Content hash of the file when this entry was stored by a direct
   * readDocumentText extraction; lets later direct reads reuse the text. */
  fp?: string;
  /** True when `text` is the complete extraction (not truncated to a cap). */
  complete?: boolean;
  /** PDF page count, when known. */
  pageCount?: number;
}

const MAX_ENTRIES = 500;
const entries = new Map<string, SharedTextEntry>();

export function getTextEntry(path: string): SharedTextEntry | undefined {
  return entries.get(path);
}

export function setTextEntry(
  path: string,
  key: string,
  text: string,
  meta?: { kind?: string; title?: string; fp?: string; complete?: boolean; pageCount?: number },
): SharedTextEntry {
  const existing = entries.get(path);
  entries.delete(path);
  const entry: SharedTextEntry =
    existing && existing.key === key && existing.text === text
      ? existing
      : {
          key,
          text,
          lower: foldForSearch(text),
          kind: meta?.kind ?? existing?.kind,
          title: meta?.title ?? existing?.title,
          fp: meta?.fp ?? existing?.fp,
          complete: meta?.complete ?? existing?.complete,
          pageCount: meta?.pageCount ?? existing?.pageCount,
        };
  if (meta?.kind) entry.kind = meta.kind;
  if (meta?.title) entry.title = meta.title;
  if (meta?.fp) entry.fp = meta.fp;
  if (meta?.complete !== undefined) entry.complete = meta.complete;
  if (meta?.pageCount !== undefined) entry.pageCount = meta.pageCount;
  entries.set(path, entry);
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
  return entry;
}

/** Drop one path. Returns true when an entry was present. */
export function deleteTextEntry(path: string): boolean {
  return entries.delete(path);
}

/** Snapshot of `[path, entry]` pairs in insertion (LRU) order. */
export function sharedTextEntries(): Array<[string, SharedTextEntry]> {
  return [...entries.entries()];
}

export function sharedTextSize(): number {
  return entries.size;
}
