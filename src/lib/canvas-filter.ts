/**
 * Soft, transient filtering of canvas items. Pure matching only — no store or
 * UI imports — so the same rules can drive windows, connectors, the minimap,
 * selection and search jumps without them drifting apart.
 *
 * Text terms follow the same tokenizer as the ⌘K search panel, including
 * quoted phrases. Tags, statuses and types are OR within a category and AND
 * across categories. An empty filter matches everything.
 */

import { tokenize } from './global-search.ts';

export interface CanvasFilter {
  query: string;
  tags: string[];
  statuses: string[];
  types: string[];
  /** Hide non-matches completely instead of dimming them. */
  isolate: boolean;
}

export function emptyCanvasFilter(): CanvasFilter {
  return { query: '', tags: [], statuses: [], types: [], isolate: false };
}

/** Structural shape the matcher needs; `Resource` satisfies it. */
export interface FilterableResource {
  id: string;
  type: string;
  title: string;
  content?: string;
  note?: string;
  tags?: readonly string[];
  cardProps?: ReadonlyArray<{ name: string; type: string; value: string }>;
  source?: { title: string };
}

export function isFilterActive(filter: CanvasFilter): boolean {
  return Boolean(filter.query.trim() || filter.tags.length || filter.statuses.length || filter.types.length);
}

const norm = (value: string) => value.trim().toLowerCase();

/** True when one item satisfies every active part of the filter. */
export function matchesFilter(resource: FilterableResource, filter: CanvasFilter): boolean {
  if (filter.types.length > 0 && !filter.types.includes(resource.type)) return false;

  if (filter.tags.length > 0) {
    const tags = (resource.tags ?? []).map(norm);
    if (!filter.tags.some((tag) => tags.includes(norm(tag)))) return false;
  }

  // `Status` is the shared select convention used by Kanban grouping.
  if (filter.statuses.length > 0) {
    const values = (resource.cardProps ?? []).filter((prop) => norm(prop.name) === 'status').map((prop) => norm(prop.value));
    if (!filter.statuses.some((status) => values.includes(norm(status)))) return false;
  }

  const terms = tokenize(filter.query);
  if (terms.length > 0) {
    const haystack = [
      resource.title,
      resource.content,
      resource.note,
      resource.source?.title,
      ...(resource.tags ?? []),
      ...(resource.cardProps ?? []).map((prop) => prop.value),
    ].filter(Boolean).join(' ').toLowerCase();
    if (!terms.every((term) => haystack.includes(term))) return false;
  }

  return true;
}

/** Ids that survive the filter. `forceMatch` keeps a few special windows visible. */
export function matchingIds<T extends FilterableResource>(
  resources: readonly T[],
  filter: CanvasFilter,
  forceMatch: ReadonlySet<string> = new Set(),
): Set<string> {
  if (!isFilterActive(filter)) return new Set(resources.map((resource) => resource.id));
  const ids = new Set<string>();
  for (const resource of resources) {
    if (forceMatch.has(resource.id) || matchesFilter(resource, filter)) ids.add(resource.id);
  }
  return ids;
}

export interface FilterFacets {
  tags: string[];
  statuses: string[];
  types: string[];
}

/** Values actually present on the board, ordered by frequency then name. */
export function filterFacets(resources: readonly FilterableResource[]): FilterFacets {
  const tags = new Map<string, { label: string; count: number }>();
  const statuses = new Map<string, { label: string; count: number }>();
  const types = new Map<string, { label: string; count: number }>();
  const add = (map: Map<string, { label: string; count: number }>, key: string, label: string) => {
    const entry = map.get(key);
    if (entry) entry.count += 1;
    else map.set(key, { label, count: 1 });
  };
  for (const resource of resources) {
    for (const tag of resource.tags ?? []) if (tag.trim()) add(tags, norm(tag), tag.trim());
    for (const prop of resource.cardProps ?? []) {
      if (norm(prop.name) === 'status' && prop.value.trim()) add(statuses, norm(prop.value), prop.value.trim());
    }
    if (resource.type.trim()) add(types, resource.type, resource.type);
  }
  const ordered = (map: Map<string, { label: string; count: number }>) =>
    [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).map((entry) => entry.label);
  return { tags: ordered(tags), statuses: ordered(statuses), types: ordered(types) };
}
