/**
 * Pure outline editing: parse an indented text outline and plan the minimal
 * changes to a mind map. No store access here — the caller applies the plan.
 */

import type { OutlineEntry } from './mindmap-format.ts';
import type { MapSide } from './mindmap.ts';

export interface ParsedLine {
  title: string;
  depth: number;
}

export interface OutlineChange {
  renames: Array<{ id: string; title: string }>;
  reparents: Array<{ id: string; parentId: string | null; fromSide: MapSide; toSide: MapSide }>;
  creates: Array<{ id: string; title: string; parentId: string | null }>;
  deletes: string[];
}

export function parseOutline(text: string): ParsedLine[] {
  return text.split(/\r?\n/)
    .map((raw) => {
      const match = /^(\s*)-\s?(.*)$/.exec(raw);
      if (!match) return null;
      const indent = match[1].replace(/\t/g, '  ').length;
      const title = match[2].trim();
      if (!title) return null;
      return { title, depth: Math.floor(indent / 2) };
    })
    .filter((line): line is ParsedLine => line !== null);
}

/**
 * Align parsed lines with existing entries by position. Same-depth lines reuse
 * the node at that position (renaming it); changed depth reparents it; extra
 * lines become new nodes; leftover nodes are deleted.
 */
export function planOutlineChange(
  before: OutlineEntry[],
  lines: ParsedLine[],
  newId: () => string,
  sides: (parent: OutlineEntry | null, child: { depth: number }) => { fromSide: MapSide; toSide: MapSide },
): OutlineChange {
  const change: OutlineChange = { renames: [], reparents: [], creates: [], deletes: [] };
  // Entry at each position in the parsed outline, resolved as we walk.
  const resolved: Array<OutlineEntry | null> = [];
  const stack: Array<OutlineEntry | null> = [];
  const beforeParents = new Map<string, string | null>();
  const beforeStack: OutlineEntry[] = [];
  for (const entry of before) {
    beforeStack.length = entry.depth;
    beforeParents.set(entry.id, beforeStack[entry.depth - 1]?.id ?? null);
    beforeStack[entry.depth] = entry;
  }

  lines.forEach((line, index) => {
    const previous = before[index];
    let entry: OutlineEntry | null = null;
    if (previous && previous.depth === line.depth) {
      entry = previous;
      if (previous.title !== line.title) change.renames.push({ id: previous.id, title: line.title });
    } else if (!previous) {
      entry = {
        id: newId(),
        depth: line.depth,
        title: line.title,
      };
      const parent = stack[line.depth - 1] ?? null;
      change.creates.push({ id: entry.id, title: line.title, parentId: parent?.id ?? null });
      const { fromSide, toSide } = sides(parent, line);
      change.reparents.push({ id: entry.id, parentId: parent?.id ?? null, fromSide, toSide });
    } else {
      // Reuse the node at this position and move it in the tree.
      entry = previous;
      if (previous.title !== line.title) change.renames.push({ id: previous.id, title: line.title });
    }
    resolved[index] = entry;
    if (entry) {
      const oldParent = previous ? beforeParents.get(previous.id) ?? null : null;
      const parent = line.depth > 0 ? stack[line.depth - 1] ?? null : null;
      if (entry && previous && line.depth !== previous.depth) {
        const { fromSide, toSide } = sides(parent, line);
        change.reparents.push({ id: entry.id, parentId: parent?.id ?? null, fromSide, toSide });
      } else if (entry && parent && line.depth > 0 && parent.id !== oldParent && line.depth === previous?.depth) {
        const { fromSide, toSide } = sides(parent, line);
        change.reparents.push({ id: entry.id, parentId: parent?.id ?? null, fromSide, toSide });
      }
      stack[line.depth] = entry;
      stack.length = line.depth + 1;
    }
  });

  const used = new Set(resolved.filter((entry): entry is OutlineEntry => !!entry).map((entry) => entry.id));
  for (const entry of before) if (!used.has(entry.id)) change.deletes.push(entry.id);
  return change;
}
