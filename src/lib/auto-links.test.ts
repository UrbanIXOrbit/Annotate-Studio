import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectConcepts, findMentions, normalizeConcept } from './auto-links.ts';

test('normalises titles and rejects generic or trivial concepts', () => {
  assert.equal(normalizeConcept('Mitochondria.pdf'), 'mitochondria');
  assert.equal(normalizeConcept('Cell Division'), 'cell division');
  assert.equal(normalizeConcept('note'), null);
  assert.equal(normalizeConcept('a'), null);
});

test('collects unique concepts, longest first', () => {
  const concepts = collectConcepts([
    { id: '1', title: 'Cell' },
    { id: '2', title: 'Cell Division' },
    { id: '3', title: 'Cell' },
  ]);
  assert.deepEqual(concepts.map((concept) => concept.id), ['2', '1']);
});

test('finds whole-word mentions and ignores code blocks and duplicates', () => {
  const concepts = collectConcepts([
    { id: 'c1', title: 'Mitochondria' },
    { id: 'c2', title: 'ATP' },
  ]);
  const mentions = findMentions({
    id: 'n1',
    text: 'The mitochondria produces ATP.\n```\nmitochondria in code\n```\nAgain mitochondria.',
  }, concepts);
  assert.deepEqual(mentions.map((mention) => mention.to), ['c1', 'c2']);
});

test('avoids partial-word matches', () => {
  const concepts = collectConcepts([{ id: 'c1', title: 'Gene' }]);
  assert.deepEqual(findMentions({ id: 'n1', text: 'genetic and genes' }, concepts), []);
});

test('pattern reuse across documents does not leak match state', () => {
  const concepts = collectConcepts([{ id: 'c1', title: 'Photosynthesis' }]);
  const first = findMentions({ id: 'a', text: 'photosynthesis here and there photosynthesis' }, concepts);
  const second = findMentions({ id: 'b', text: 'say photosynthesis again' }, concepts);
  assert.deepEqual(first.map((m) => m.from), ['a']);
  assert.deepEqual(second.map((m) => m.from), ['b']);
});
