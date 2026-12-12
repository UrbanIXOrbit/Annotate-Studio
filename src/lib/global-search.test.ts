import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHit, buildSnippet, hitWithoutSnippet, scoreDocs, searchDocs, tokenize, type SearchDoc } from './global-search.ts';

const doc = (overrides: Partial<SearchDoc>): SearchDoc => ({
  path: 'a.md',
  kind: 'note',
  title: 'Lecture notes',
  text: '',
  ...overrides,
});

test('tokenize splits words and keeps quoted phrases', () => {
  assert.deepEqual(tokenize('  memory   consolidation '), ['memory', 'consolidation']);
  assert.deepEqual(tokenize('"hippocampal replay" sleep'), ['hippocampal replay', 'sleep']);
  assert.deepEqual(tokenize('   '), []);
});

test('searchDocs requires every term to match', () => {
  const docs = [
    doc({ path: 'a', title: 'Memory consolidation', text: 'Sleep consolidates memory.' }),
    doc({ path: 'b', title: 'Sleep diary', text: 'I slept eight hours.' }),
  ];
  const hits = searchDocs(docs, 'sleep memory');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].path, 'a');
});

test('title matches outrank body matches', () => {
  const docs = [
    doc({ path: 'body', title: 'Random', text: 'mentions dopamine once' }),
    doc({ path: 'title', title: 'Dopamine', text: 'something else entirely' }),
  ];
  const [first] = searchDocs(docs, 'dopamine');
  assert.equal(first.path, 'title');
});

test('exact phrase scores higher than scattered terms', () => {
  const docs = [
    doc({ path: 'phrase', title: 'Paper', text: 'spaced repetition improves retention' }),
    doc({ path: 'scattered', title: 'Zebra', text: 'retention later, then spaced, then repetition' }),
  ];
  const [first] = searchDocs(docs, 'spaced repetition');
  assert.equal(first.path, 'phrase');
});

test('buildSnippet centres the excerpt on the first match and marks ranges', () => {
  const text = `Intro sentence.\n${'filler '.repeat(30)}KEY finding here.${'more '.repeat(30)}`;
  const { snippet, highlight } = buildSnippet(text, ['key']);
  assert.ok(snippet.startsWith('…'));
  assert.ok(snippet.includes('KEY finding'));
  const highlighted = snippet.slice(highlight[0].start, highlight[0].end);
  assert.equal(highlighted, 'KEY');
});

test('buildSnippet falls back to the start of the text without a match', () => {
  const { snippet, highlight } = buildSnippet('Nothing relevant here', ['zzz']);
  assert.equal(snippet, 'Nothing relevant here');
  assert.deepEqual(highlight, []);
});

test('meta-only matches still produce hits with meta snippets', () => {
  const docs = [doc({ path: 'card', title: 'Highlight card', text: 'unrelated body', meta: 'comment about amygdala' })];
  const [hit] = searchDocs(docs, 'amygdala');
  assert.ok(hit);
  assert.ok(hit.snippet.toLowerCase().includes('amygdala'));
});

test('results are capped and sorted by score', () => {
  const docs = Array.from({ length: 60 }, (_, index) =>
    doc({ path: `d${index}`, title: `Doc ${index}`, text: 'common word', locator: index % 2 === 0 ? { page: 1 } : undefined }),
  );
  const hits = searchDocs(docs, 'common');
  assert.equal(hits.length, 40);
  assert.ok(hits[0].score >= hits[hits.length - 1].score);
});

test('empty query matches nothing', () => {
  assert.deepEqual(searchDocs([doc({ text: 'anything' })], '   '), []);
});


test('searchDocs can return every match beyond the default limit', () => {
  const many = Array.from({ length: 60 }, (_, index) => doc({ title: `Note ${index}`, text: 'shared phrase' }));
  assert.equal(searchDocs(many, 'shared').length, 40);
  assert.equal(searchDocs(many, 'shared', Number.POSITIVE_INFINITY).length, 60);
});

test('occurrence counting stops at the score cap without changing scores', () => {
  const few = doc({ path: 'few', title: 'Few', text: 'cell cell cell cell cell cell' });
  const many = doc({ path: 'many', title: 'Many', text: 'cell '.repeat(500) });
  const scored = scoreDocs([few, many], 'cell');
  assert.equal(scored.length, 2);
  const byPath = new Map(scored.map((entry) => [entry.doc.path, entry.score]));
  assert.equal(byPath.get('few'), byPath.get('many'));
});

test('scoreDocs finds every match; snippets are built only on demand', () => {
  const docs = Array.from({ length: 75 }, (_, index) =>
    doc({ path: `d${index}`, title: `Doc ${index}`, text: 'shared term here' }));
  const scored = scoreDocs(docs, 'shared');
  assert.equal(scored.length, 75);
  const bare = hitWithoutSnippet(scored[0]);
  assert.equal(bare.snippet, '');
  const full = buildHit(scored[0], ['shared']);
  assert.ok(full.snippet.includes('shared'));
  assert.equal(full.score, scored[0].score);
});

test('meta-only matches still find and score the document', () => {
  const docs = [doc({ text: 'unrelated body', meta: 'keyword-in-meta' })];
  const [hit] = searchDocs(docs, 'keyword-in-meta');
  assert.ok(hit);
});

test('diacritic folding: "cafe" finds "café" and vice versa', () => {
  const accented = [doc({ path: 'a', title: 'A', text: 'The café on the corner serves Zürich pastries' })];
  const plain = [doc({ path: 'b', title: 'B', text: 'The cafe on the corner' })];
  assert.equal(searchDocs(accented, 'cafe').length, 1);
  assert.equal(searchDocs(accented, 'zurich').length, 1);
  assert.equal(searchDocs(plain, 'café').length, 1);
});

test('whole-word matches outrank matches buried inside larger words', () => {
  const docs = [
    doc({ path: 'party', title: 'Party', text: 'party party party' }),
    doc({ path: 'art', title: 'Art', text: 'art art art' }),
  ];
  const hits = searchDocs(docs, 'art');
  assert.equal(hits.length, 2, 'substring matches are still found');
  assert.equal(hits[0].path, 'art', 'whole-word document ranks first');
  assert.ok(hits[0].score > hits[1].score);
});

test('buildSnippet highlights the accented word at its exact range', () => {
  const { snippet, highlight } = buildSnippet('the café menu is open now', ['cafe']);
  assert.equal(highlight.length, 1);
  assert.equal(snippet.slice(highlight[0].start, highlight[0].end), 'café');
});
