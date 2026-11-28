import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOutline, planOutlineChange } from './mindmap-outline.ts';
import type { OutlineEntry } from './mindmap-format.ts';

const before: OutlineEntry[] = [
  { id: 'a', depth: 0, title: 'Root' },
  { id: 'b', depth: 1, title: 'Child' },
  { id: 'c', depth: 1, title: 'Other' },
];
const sides = () => ({ fromSide: 'e' as const, toSide: 'w' as const });

test('parses indented bullet lines', () => {
  assert.deepEqual(parseOutline('- Root\n  - Child\n    - Deep'), [
    { title: 'Root', depth: 0 },
    { title: 'Child', depth: 1 },
    { title: 'Deep', depth: 2 },
  ]);
});

test('ignores blank and non-bullet lines', () => {
  assert.deepEqual(parseOutline('\nhello\n- Yes\n\n'), [{ title: 'Yes', depth: 0 }]);
});

test('renames nodes at the same position', () => {
  const change = planOutlineChange(before, parseOutline('- Root\n  - Renamed\n  - Other'), () => 'x', sides);
  assert.deepEqual(change.renames, [{ id: 'b', title: 'Renamed' }]);
  assert.deepEqual(change.deletes, []);
  assert.equal(change.creates.length, 0);
});

test('creates added lines under the preceding parent', () => {
  const change = planOutlineChange(before, parseOutline('- Root\n  - Child\n  - Other\n  - New'), () => 'new', sides);
  assert.equal(change.creates.length, 1);
  assert.equal(change.creates[0].parentId, 'a');
});

test('deletes removed lines', () => {
  const change = planOutlineChange(before, parseOutline('- Root\n  - Child'), () => 'x', sides);
  assert.deepEqual(change.deletes, ['c']);
});

test('reparents when depth changes', () => {
  const change = planOutlineChange(before, parseOutline('- Root\n  - Child\n    - Other'), () => 'x', sides);
  assert.ok(change.reparents.some((item) => item.id === 'c' && item.parentId === 'b'));
});
