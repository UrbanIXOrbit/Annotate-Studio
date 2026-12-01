import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyCanvasFilter, filterFacets, isFilterActive, matchingIds, matchesFilter, type FilterableResource } from './canvas-filter.ts';

const resources: FilterableResource[] = [
  {
    id: 'a', type: 'card', title: 'Photosynthesis basics', content: 'Light becomes sugar in the chloroplast',
    tags: ['biology', 'exam'], cardProps: [{ name: 'Status', type: 'select', value: 'To study' }],
  },
  {
    id: 'b', type: 'pdf', title: 'Chapter 4', content: 'A detailed look at plant cells',
    tags: ['biology'], cardProps: [{ name: 'Status', type: 'select', value: 'Done' }],
  },
  {
    id: 'c', type: 'note', title: 'Reading list', content: 'Books to order', note: 'check the library',
    tags: ['admin'],
  },
];

test('an empty filter matches everything and is inactive', () => {
  const filter = emptyCanvasFilter();
  assert.equal(isFilterActive(filter), false);
  assert.deepEqual([...matchingIds(resources, filter)], ['a', 'b', 'c']);
  assert.equal(matchesFilter(resources[0], filter), true);
});

test('text uses the shared tokenizer, including quoted phrases', () => {
  const filter = { ...emptyCanvasFilter(), query: 'plant cells' };
  assert.deepEqual([...matchingIds(resources, filter)], ['b']);
  const phrase = { ...emptyCanvasFilter(), query: '"plant cells"' };
  assert.deepEqual([...matchingIds(resources, phrase)], ['b']);
  const noMatch = { ...emptyCanvasFilter(), query: '"sugar in the chloroplast"' };
  assert.deepEqual([...matchingIds(resources, noMatch)], ['a']);
});

test('text also searches titles, tags, notes and property values', () => {
  assert.deepEqual([...matchingIds(resources, { ...emptyCanvasFilter(), query: 'Photosynthesis' })], ['a']);
  assert.deepEqual([...matchingIds(resources, { ...emptyCanvasFilter(), query: 'admin' })], ['c']);
  assert.deepEqual([...matchingIds(resources, { ...emptyCanvasFilter(), query: 'library' })], ['c']);
  assert.deepEqual([...matchingIds(resources, { ...emptyCanvasFilter(), query: 'To study' })], ['a']);
});

test('tags, statuses and types are OR within a category and AND across categories', () => {
  assert.deepEqual([...matchingIds(resources, { ...emptyCanvasFilter(), tags: ['exam', 'admin'] })], ['a', 'c']);
  assert.deepEqual([...matchingIds(resources, { ...emptyCanvasFilter(), statuses: ['Done'] })], ['b']);
  assert.deepEqual([...matchingIds(resources, { ...emptyCanvasFilter(), types: ['card', 'note'] })], ['a', 'c']);
  assert.deepEqual(
    [...matchingIds(resources, { ...emptyCanvasFilter(), tags: ['biology'], statuses: ['Done'] })],
    ['b'],
  );
  assert.deepEqual(
    [...matchingIds(resources, { ...emptyCanvasFilter(), tags: ['biology'], types: ['pdf'] })],
    ['b'],
  );
  assert.deepEqual(
    [...matchingIds(resources, { ...emptyCanvasFilter(), tags: ['admin'], statuses: ['Done'] })],
    [],
  );
});

test('isolate alone does not change the match set', () => {
  const filter = { ...emptyCanvasFilter(), isolate: true };
  assert.equal(isFilterActive(filter), false);
  assert.deepEqual([...matchingIds(resources, filter)], ['a', 'b', 'c']);
});

test('force-matched windows survive any filter', () => {
  const filter = { ...emptyCanvasFilter(), query: 'nothing matches this' };
  assert.deepEqual([...matchingIds(resources, filter, new Set(['c']))], ['c']);
});

test('facets list values present on the board', () => {
  const facets = filterFacets(resources);
  assert.deepEqual(facets.tags, ['biology', 'admin', 'exam']);
  assert.deepEqual(facets.statuses, ['Done', 'To study']);
  assert.deepEqual(facets.types, ['card', 'note', 'pdf']);
});
