/**
 * Pure helpers for the board's table view. Derives columns from the very same
 * per-card property definitions the canvas and Card Library use, and sorts
 * rows using the board's own spatial order as the default.
 */

import { normalizePropertyValue, type PropertyType } from './card-properties.ts';

export interface TablePropertyColumn {
  name: string;
  type: PropertyType;
  options: string[];
  colors: Record<string, string>;
}

export interface TableCardProps {
  cardProps?: ReadonlyArray<{ name: string; type: string; options: readonly string[]; colors: Record<string, string>; value: string }>;
}

/** Union of property definitions across all cards, in first-seen order. */
export function propertyColumns(resources: readonly TableCardProps[]): TablePropertyColumn[] {
  const columns = new Map<string, TablePropertyColumn>();
  for (const resource of resources) {
    for (const prop of resource.cardProps ?? []) {
      const name = prop.name.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const existing = columns.get(key);
      if (!existing) {
        columns.set(key, { name, type: prop.type as PropertyType, options: [...prop.options], colors: { ...prop.colors } });
        continue;
      }
      for (const option of prop.options) if (!existing.options.includes(option)) existing.options.push(option);
      for (const [option, color] of Object.entries(prop.colors)) if (!existing.colors[option]) existing.colors[option] = color;
    }
  }
  return [...columns.values()];
}

export interface SortableRow extends TableCardProps {
  id: string;
  type: string;
  title: string;
  x: number;
  y: number;
  starred?: boolean;
  source?: { title: string };
  links: number;
}

export type TableSortKey = 'canvas' | 'title' | 'type' | 'source' | 'links' | `prop:${string}`;
export type SortDirection = 'asc' | 'desc';

function valueOf(row: SortableRow, key: TableSortKey): string | number {
  if (key === 'canvas') return row.y * 1_000_000 + row.x;
  if (key === 'title') return row.title.toLowerCase();
  if (key === 'type') return row.type;
  if (key === 'source') return row.source?.title.toLowerCase() ?? '';
  if (key === 'links') return row.links;
  const name = key.slice(5);
  const prop = (row.cardProps ?? []).find((item) => item.name.toLowerCase() === name.toLowerCase());
  return prop?.value.toLowerCase() ?? '';
}

/** Stable sort with empties last, then title; direction flips the whole order. */
export function sortRows<T extends SortableRow>(rows: readonly T[], key: TableSortKey, direction: SortDirection): T[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows]
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const av = valueOf(a.row, key);
      const bv = valueOf(b.row, key);
      const aEmpty = av === '' || av === undefined;
      const bEmpty = bv === '' || bv === undefined;
      if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
      let result = 0;
      if (typeof av === 'number' && typeof bv === 'number') result = av - bv;
      else result = String(av).localeCompare(String(bv));
      if (result === 0) result = a.row.title.localeCompare(b.row.title);
      if (result === 0) result = a.index - b.index;
      return result * sign;
    })
    .map((entry) => entry.row);
}

/** Validate a cell edit with the property's own rules, including select options. */
export function cleanPropertyValue(prop: TablePropertyColumn, value: string): string {
  return normalizePropertyValue({ ...prop, id: prop.name, value: '' }, value);
}
