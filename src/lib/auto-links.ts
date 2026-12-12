/**
 * Pure concept linking: card titles become concepts, and mentions of those
 * concepts in notes/annotations become links. Nothing here writes to disk —
 * all results are derived from the current in-memory documents.
 */

export interface Concept {
  /** Stable node id of the card/note that defines the concept. */
  id: string;
  /** Display-cased title, used for the link label. */
  title: string;
  /** Normalised form used for matching. */
  key: string;
}

export interface ConceptMention {
  from: string;
  to: string;
  /** The title as written in the source text. */
  label: string;
}

const GENERIC = new Set([
  'note', 'idea', 'card', 'chapter', 'section', 'page', 'title', 'summary',
  'introduction', 'conclusion', 'example', 'study', 'topic', 'important',
]);

/** Normalise a card title into a matchable concept key. */
export function normalizeConcept(title: string): string | null {
  const cleaned = title
    .replace(/\.(md|markdown|txt|pdf|epub|docx?)$/i, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .trim()
    .toLowerCase();
  const key = cleaned.replace(/\s+/g, ' ');
  if (key.length < 3 || key.length > 80) return null;
  if (GENERIC.has(key)) return null;
  if (/^\d+$/.test(key)) return null;
  return key;
}

export function collectConcepts(items: Array<{ id: string; title: string }>): Concept[] {
  const seen = new Set<string>();
  const concepts: Concept[] = [];
  for (const item of items) {
    const key = normalizeConcept(item.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    concepts.push({ id: item.id, title: item.title.trim(), key });
  }
  // Longest first so "cell division" wins over "cell".
  return concepts.sort((a, b) => b.key.length - a.key.length);
}

/** Strip fenced code blocks, which must never produce concept links. */
function withoutCode(text: string): string {
  return text.replace(/```[\s\S]*?```/g, ' ');
}

/** Escape a concept key for use in a whole-word regular expression. */
function escapePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

/** Compiled whole-word patterns, shared across documents. Callers reset
 * `lastIndex` before each scan because a global regex carries state. */
const patternCache = new Map<string, RegExp>();

function conceptPattern(key: string): RegExp {
  let pattern = patternCache.get(key);
  if (!pattern) {
    pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapePattern(key)}(?![\\p{L}\\p{N}])`, 'giu');
    if (patternCache.size > 4000) patternCache.clear();
    patternCache.set(key, pattern);
  }
  return pattern;
}

/**
 * Find concept mentions in a document. Returns at most one edge per
 * (source, concept) pair so the graph stays readable.
 */
export function findMentions(
  doc: { id: string; text: string },
  concepts: Concept[],
): ConceptMention[] {
  const text = withoutCode(doc.text);
  if (!text.trim()) return [];
  // One lowercase pass lets most concepts bail out with a substring check
  // instead of running a regex over the whole document.
  const lowered = text.toLowerCase();
  const results: ConceptMention[] = [];
  const claimed: Array<[number, number]> = [];
  for (const concept of concepts) {
    if (!lowered.includes(concept.key.split(' ')[0])) continue;
    const pattern = conceptPattern(concept.key);
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    let found = false;
    while (!found && (match = pattern.exec(text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (claimed.some(([a, b]) => start < b && end > a)) continue;
      claimed.push([start, end]);
      results.push({ from: doc.id, to: concept.id, label: match[0] });
      found = true;
    }
    pattern.lastIndex = 0;
  }
  return results;
}
