import type { CitationWorkType } from '@/store/books';
import type { ZoteroSettings } from '@/store/settings';

/** One Zotero item flattened into the fields the Books library stores. */
export interface ZoteroRecord {
  key: string;
  version: number;
  title: string;
  authors: string[];
  editors: string[];
  publisher?: string;
  place?: string;
  year?: string;
  isbn?: string;
  doi?: string;
  url?: string;
  container?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  tags: string[];
  abstract?: string;
  itemType: CitationWorkType;
  /** Attachment file extension, when the item carries one. */
  extension?: string;
}

const ITEM_TYPE_MAP: Record<string, CitationWorkType> = {
  journalArticle: 'article',
  magazineArticle: 'article',
  newspaperArticle: 'article',
  book: 'book',
  bookSection: 'chapter',
  chapter: 'chapter',
  conferencePaper: 'conference',
  presentation: 'conference',
  preprint: 'preprint',
  manuscript: 'preprint',
  thesis: 'thesis',
  dissertation: 'thesis',
  report: 'other',
  webpage: 'other',
  document: 'other',
  encyclopediaArticle: 'chapter',
  dictionaryEntry: 'chapter',
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function creatorName(creator: Record<string, unknown>): string | undefined {
  const single = str(creator.name);
  if (single) return single;
  const parts = [str(creator.firstName), str(creator.lastName)].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : undefined;
}

/** Parse one Zotero Web API item ({key, version, data}) into a record.
 * Attachments, notes, and annotations are skipped — they are not library items. */
export function parseZoteroItem(raw: unknown): ZoteroRecord | null {
  const root = asRecord(raw);
  if (!root) return null;
  const data = asRecord(root.data) ?? root;
  const key = str(root.key) ?? str(data.key);
  if (!key) return null;
  const rawType = str(data.itemType) ?? '';
  if (rawType === 'attachment' || rawType === 'note' || rawType === 'annotation') return null;

  const authors: string[] = [];
  const editors: string[] = [];
  if (Array.isArray(data.creators)) {
    for (const entry of data.creators) {
      const creator = asRecord(entry);
      if (!creator) continue;
      const name = creatorName(creator);
      if (!name) continue;
      if (creator.creatorType === 'editor') editors.push(name);
      else authors.push(name);
    }
  }

  const tags: string[] = [];
  if (Array.isArray(data.tags)) {
    for (const entry of data.tags) {
      const tag = typeof entry === 'string' ? entry : str(asRecord(entry)?.tag);
      if (tag && !tags.includes(tag)) tags.push(tag);
    }
  }

  const rawDoi = str(data.DOI) ?? str(data.doi);
  const doi = rawDoi?.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
  const date = str(data.date);
  const year = date?.match(/\b(1[5-9]\d\d|20\d\d)\b/)?.[0];
  const filename = str(data.filename) ?? str(data.fileName);
  const extension = filename?.includes('.') ? filename.split('.').pop()?.toLowerCase() : undefined;
  const version = typeof root.version === 'number' ? root.version : typeof data.version === 'number' ? data.version : 0;

  return {
    key,
    version,
    title: str(data.title) ?? str(data.publicationTitle) ?? 'Untitled',
    authors,
    editors,
    publisher: str(data.publisher),
    place: str(data.place),
    year,
    isbn: str(data.ISBN) ?? str(data.isbn),
    doi: doi || undefined,
    url: str(data.url),
    container: str(data.publicationTitle) ?? str(data.journalAbbreviation) ?? str(data.proceedingsTitle),
    volume: str(data.volume),
    issue: str(data.issue),
    pages: str(data.pages),
    tags,
    abstract: str(data.abstractNote),
    itemType: ITEM_TYPE_MAP[rawType] ?? 'other',
    extension: extension || undefined,
  };
}

/** Parse a deleted-items payload: either a bare key array or {items: [...]}. */
export function parseZoteroDeletedKeys(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : (asRecord(raw)?.items as unknown[] | undefined);
  if (!Array.isArray(list)) return [];
  const keys: string[] = [];
  for (const entry of list) {
    const key = typeof entry === 'string' ? entry : str(asRecord(entry)?.key);
    if (key) keys.push(key);
  }
  return keys;
}

function apiBase(config: ZoteroSettings): string {
  const kind = config.libraryType === 'group' ? 'groups' : 'users';
  return `https://api.zotero.org/${kind}/${encodeURIComponent(config.libraryId.trim())}`;
}

async function zoteroGet(url: string, apiKey: string): Promise<{ json: unknown; version: number | null; total: number | null }> {
  const signal = typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(20_000)
    : undefined;
  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { 'Zotero-API-Key': apiKey, 'Zotero-API-Version': '3' } });
  } catch (error) {
    throw new Error(`Could not reach Zotero: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('Zotero rejected the API key. Check the key and library ID in the sync settings.');
  }
  if (!response.ok) throw new Error(`Zotero request failed (HTTP ${response.status})`);
  const versionHeader = response.headers.get('Last-Modified-Version');
  const totalHeader = response.headers.get('Total-Results');
  return {
    json: await response.json(),
    version: versionHeader ? Number(versionHeader) || null : null,
    total: totalHeader ? Number(totalHeader) || null : null,
  };
}

/** All items in the library changed since `sinceVersion` (0 = full sync). */
export async function fetchZoteroItems(
  config: ZoteroSettings,
  sinceVersion: number,
): Promise<{ records: ZoteroRecord[]; version: number }> {
  const records: ZoteroRecord[] = [];
  let version = sinceVersion;
  let start = 0;
  for (let page = 0; page < 50; page++) {
    const params = new URLSearchParams({
      limit: '100',
      start: String(start),
      sort: 'dateModified',
      direction: 'asc',
      itemType: '-attachment,-note,-annotation',
    });
    if (sinceVersion > 0) params.set('since', String(sinceVersion));
    const { json, version: pageVersion, total } = await zoteroGet(`${apiBase(config)}/items?${params}`, config.apiKey);
    if (pageVersion) version = pageVersion;
    const items = Array.isArray(json) ? json : [];
    for (const raw of items) {
      const record = parseZoteroItem(raw);
      if (record) records.push(record);
    }
    start += items.length;
    if (items.length < 100 || (total !== null && start >= total)) break;
  }
  return { records, version };
}

export async function fetchZoteroDeletedKeys(config: ZoteroSettings, sinceVersion: number): Promise<string[]> {
  if (sinceVersion <= 0) return [];
  const { json } = await zoteroGet(`${apiBase(config)}/items/deleted?since=${sinceVersion}`, config.apiKey);
  return parseZoteroDeletedKeys(json);
}

/** Cheap connectivity + credentials check (one item). */
export async function testZoteroConnection(config: ZoteroSettings): Promise<number> {
  const { total } = await zoteroGet(`${apiBase(config)}/items?limit=1`, config.apiKey);
  return total ?? 0;
}

export interface ZoteroSyncSummary {
  added: number;
  updated: number;
  removed: number;
  total: number;
}

/** Pull the Zotero library into the local "Zotero Library" project.
 * Returns null when sync is not configured. Local manual .bib import and
 * BibTeX/RIS export remain the outward path; sync never writes to Zotero. */
export async function syncZoteroNow(options: { silent?: boolean } = {}): Promise<ZoteroSyncSummary | null> {
  // Dynamic imports keep this module's pure parsing/fetching testable in Node.
  const { useBooks } = await import('@/store/books');
  const { toast } = await import('@/store/toast');
  const { useSettings } = await import('@/store/settings');
  const config = useSettings.getState().zotero;
  if (!config.apiKey.trim() || !config.libraryId.trim()) return null;
  const since = config.lastVersion;
  const { records, version } = await fetchZoteroItems(config, since);
  let removed = 0;
  if (since > 0) {
    const deleted = await fetchZoteroDeletedKeys(config, since).catch(() => []);
    if (deleted.length > 0) removed = useBooks.getState().removeZoteroFiles(deleted);
  }
  const { added, updated } = useBooks.getState().upsertZoteroRecords(records);
  useSettings.getState().update({
    zotero: { ...config, lastSyncAt: Date.now(), lastVersion: Math.max(version, since) },
  });
  const summary = { added, updated, removed, total: records.length };
  if (!options.silent) {
    toast.success(
      'Zotero sync complete',
      `${added} added · ${updated} updated${removed > 0 ? ` · ${removed} removed` : ''}`,
    );
  }
  return summary;
}
