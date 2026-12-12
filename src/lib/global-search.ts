/**
 * Full-text search across the workspace: pure matching, ranking and snippets
 * with no store or UI imports, so the whole engine is unit-testable and the
 * search panel only supplies documents.
 */

export type SearchKind = 'note' | 'pdf' | 'book' | 'card' | 'article' | 'quote' | 'board';

/** One searchable document. */
export interface SearchDoc {
  path: string;
  kind: SearchKind;
  title: string;
  /** Main searchable body. */
  text: string;
  /** Secondary searchable text (comments, source titles); matches rank lower. */
  meta?: string;
  /** Precomputed lowercase copies, maintained by the index to avoid per-query passes. */
  searchText?: string;
  searchMeta?: string;
  /** Where a hit can jump back to on the canvas. */
  locator?: { page?: number; cfi?: string };
  /** Canvas resource id, for hits that focus an open window. */
  resourceId?: string;
}

export interface SearchHit {
  path: string;
  kind: SearchKind;
  title: string;
  /** Short excerpt with the first match near the start. */
  snippet: string;
  /** Character ranges inside `snippet` to highlight. */
  highlight: Array<{ start: number; end: number }>;
  score: number;
  locator?: { page?: number; cfi?: string };
  resourceId?: string;
}

/** Lowercase and strip diacritics, so "cafe" matches "café" and vice versa.
 * Applied to query terms and to every searchable copy of document text. */
export function foldForSearch(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Split a query into folded lowercase terms; quotes keep a phrase together. */
export function tokenize(query: string): string[] {
  const terms: string[] = [];
  const phrasePattern = /"([^"]+)"|(\S+)/g;
  for (const match of query.toLowerCase().matchAll(phrasePattern)) {
    const value = (match[1] ?? match[2] ?? '').trim();
    if (value) terms.push(foldForSearch(value));
  }
  return terms;
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

function isWholeWordAt(haystack: string, index: number, length: number): boolean {
  const beforeOk = index === 0 || !WORD_CHAR.test(haystack[index - 1]);
  const afterIndex = index + length;
  const afterOk = afterIndex >= haystack.length || !WORD_CHAR.test(haystack[afterIndex]);
  return beforeOk && afterOk;
}

/** Score contribution of one term: whole-word occurrences count double,
 * matches buried inside a larger word ("art" in "party") count single, capped
 * at the same +12 the old flat count reached. Counting stops at the cap. */
function termScore(haystacks: readonly string[], term: string): number {
  let whole = 0;
  let partial = 0;
  for (const haystack of haystacks) {
    let index = haystack.indexOf(term);
    while (index !== -1) {
      if (isWholeWordAt(haystack, index, term.length)) whole += 1;
      else partial += 1;
      if (whole >= 6) return 12;
      index = haystack.indexOf(term, index + term.length);
    }
  }
  return Math.min(12, whole * 2 + partial);
}

function containsWholeWord(haystack: string, term: string): boolean {
  let index = haystack.indexOf(term);
  while (index !== -1) {
    if (isWholeWordAt(haystack, index, term.length)) return true;
    index = haystack.indexOf(term, index + term.length);
  }
  return false;
}

/** Collapse every whitespace run to a single space so snippets read cleanly. */
function flatten(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Build a readable excerpt around the first term match, with the character
 * ranges of every term occurrence inside the excerpt for highlighting.
 */
export function buildSnippet(text: string, terms: string[], around = 48, span = 120): { snippet: string; highlight: Array<{ start: number; end: number }> } {
  const flat = flatten(text);
  if (flat.length === 0 || terms.length === 0) return { snippet: flat.slice(0, span), highlight: [] };
  // Search in folded space (diacritic-insensitive) but map every folded index
  // back to the original text so highlight ranges stay exact.
  const foldedTerms = terms.map(foldForSearch).filter(Boolean);
  let folded = '';
  const indexMap: number[] = [];
  for (let i = 0; i < flat.length;) {
    const ch = String.fromCodePoint(flat.codePointAt(i)!);
    const stripped = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (let k = 0; k < stripped.length; k++) {
      folded += stripped[k];
      indexMap.push(i);
    }
    i += ch.length;
  }
  indexMap.push(flat.length);
  let first = -1;
  for (const term of foldedTerms) {
    const at = folded.indexOf(term);
    if (at !== -1 && (first === -1 || at < first)) first = at;
  }
  if (first === -1) return { snippet: flat.slice(0, span), highlight: [] };
  const foldedStart = Math.max(0, first - around);
  const foldedEnd = Math.min(folded.length, first + span);
  const start = indexMap[foldedStart];
  const end = indexMap[foldedEnd];
  const prefix = start > 0 ? '…' : '';
  const suffix = end < flat.length ? '…' : '';
  const snippet = prefix + flat.slice(start, end) + suffix;
  const offset = prefix.length - start;
  const ranges: Array<{ start: number; end: number }> = [];
  for (const term of foldedTerms) {
    // Only occurrences inside the excerpt window are ever shown, so stop the
    // scan at the window edge instead of enumerating the whole document.
    let at = folded.indexOf(term, foldedStart);
    while (at !== -1 && at + term.length <= foldedEnd) {
      ranges.push({ start: indexMap[at] + offset, end: indexMap[at + term.length] + offset });
      at = folded.indexOf(term, at + term.length);
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  return { snippet, highlight: ranges };
}

/** A document matched and scored against a query, before snippet building. */
export interface ScoredDoc {
  doc: SearchDoc;
  score: number;
}

/**
 * Rank documents against a query; every term must match somewhere. Scoring is
 * the cheap pass over the whole corpus — snippets are built afterwards, only
 * for the hits a caller actually displays.
 */
export function scoreDocs(docs: SearchDoc[], query: string): ScoredDoc[] {
  const terms = tokenize(query);
  if (terms.length === 0) return [];
  const phrase = foldForSearch(query.trim());
  const scored: ScoredDoc[] = [];
  for (const doc of docs) {
    const title = foldForSearch(doc.title);
    // Precomputed searchText/searchMeta are already folded lowercase (the
    // index maintains them that way); raw text is folded on the spot.
    const hasPrecomputed = doc.searchText !== undefined && doc.searchMeta !== undefined;
    const text = hasPrecomputed ? doc.searchText! : foldForSearch(doc.text);
    const meta = hasPrecomputed ? doc.searchMeta! : foldForSearch(doc.meta ?? '');
    if (!terms.every((term) => text.includes(term) || meta.includes(term) || title.includes(term))) continue;

    let score = 1;
    for (const term of terms) {
      if (containsWholeWord(title, term)) score += 12;
      else if (title.includes(term)) score += 4;
      score += termScore([text, meta], term);
    }
    if (phrase.length > 1 && (text.includes(phrase) || meta.includes(phrase) || title.includes(phrase))) score += 24;
    if (doc.locator?.page || doc.locator?.cfi) score += 2; // jumpable hits first
    scored.push({ doc, score });
  }
  scored.sort((a, b) => b.score - a.score || a.doc.title.localeCompare(b.doc.title));
  return scored;
}

/** Build the display hit (with snippet) for one scored document. */
export function buildHit(entry: ScoredDoc, terms: string[]): SearchHit {
  const { doc, score } = entry;
  // Snippet comes from the body; fall back to meta text when the match is only there.
  const lowerText = doc.searchText ?? foldForSearch(doc.text);
  const snippetFrom = terms.some((term) => lowerText.includes(term)) ? doc.text : (doc.meta ?? doc.text);
  const { snippet, highlight } = buildSnippet(snippetFrom, terms);
  return {
    path: doc.path,
    kind: doc.kind,
    title: doc.title,
    snippet,
    highlight,
    score,
    locator: doc.locator,
    resourceId: doc.resourceId,
  };
}

/** The same hit without a snippet, for callers that only display a slice. */
export function hitWithoutSnippet(entry: ScoredDoc): SearchHit {
  const { doc, score } = entry;
  return {
    path: doc.path,
    kind: doc.kind,
    title: doc.title,
    snippet: '',
    highlight: [],
    score,
    locator: doc.locator,
    resourceId: doc.resourceId,
  };
}

/** Rank documents against a query; every term must match somewhere. */
export function searchDocs(docs: SearchDoc[], query: string, limit = 40): SearchHit[] {
  const terms = tokenize(query);
  if (terms.length === 0) return [];
  return scoreDocs(docs, query).slice(0, limit).map((entry) => buildHit(entry, terms));
}
