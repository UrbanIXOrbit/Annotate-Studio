import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPropertyValue, propertyColumns, sortRows, type SortableRow } from './board-table.ts';

const rows: SortableRow[] = [
  {
    id: 'b', type: 'card', title: 'Beta', x: 10, y: 200, links: 2,
    cardProps: [
      { name: 'Status', type: 'select', options: ['To study', 'Done'], colors: { Done: '#16a34a' }, value: 'To study' },
      { name: 'Source', type: 'text', options: [], colors: {}, value: 'Book A' },
    ],
    source: { title: 'Zebra book' },
  },
  {
    id: 'a', type: 'pdf', title: 'Alpha', x: 500, y: 50, links: 0,
    source: { title: 'Apple book' },
  },
  {
    id: 'c', type: 'card', title: 'Gamma', x: 20, y: 90, links: 1,
    cardProps: [
      { name: 'Status', type: 'select', options: ['Done'], colors: { Done: '#16a34a' }, value: 'Done' },
    ],
  },
];

test('columns union property definitions and their options', () => {
  const columns = propertyColumns(rows);
  assert.deepEqual(columns.map((column) => column.name), ['Status', 'Source']);
  assert.deepEqual(columns[0].options, ['To study', 'Done']);
  assert.equal(columns[0].colors.Done, '#16a34a');
  assert.equal(columns[1].type, 'text');
});

test('default sort follows canvas position: y first, then x', () => {
  assert.deepEqual(sortRows(rows, 'canvas', 'asc').map((row) => row.id), ['a', 'c', 'b']);
});

test('title, type and link sorts work and reverse cleanly', () => {
  assert.deepEqual(sortRows(rows, 'title', 'asc').map((row) => row.id), ['a', 'b', 'c']);
  assert.deepEqual(sortRows(rows, 'title', 'desc').map((row) => row.id), ['c', 'b', 'a']);
  assert.deepEqual(sortRows(rows, 'links', 'desc').map((row) => row.id), ['b', 'c', 'a']);
  assert.deepEqual(sortRows(rows, 'type', 'asc').map((row) => row.id), ['b', 'c', 'a']);
});

test('property sort puts empty values last and honours direction', () => {
  assert.deepEqual(sortRows(rows, 'prop:Status', 'asc').map((row) => row.id), ['c', 'b', 'a']);
  assert.deepEqual(sortRows(rows, 'prop:Status', 'desc').map((row) => row.id), ['b', 'c', 'a']);
});

test('cell edits use the property definition', () => {
  const column = propertyColumns(rows)[0];
  assert.equal(cleanPropertyValue(column, 'Done'), 'Done');
  assert.equal(cleanPropertyValue(column, 'Nope'), '');
  const number = { name: 'Pages', type: 'number' as const, options: [], colors: {} };
  assert.equal(cleanPropertyValue(number, '42'), '42');
  assert.equal(cleanPropertyValue(number, 'many'), '');
});
