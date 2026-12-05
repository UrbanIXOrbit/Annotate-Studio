import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMentions, mentionSegments, migrateCommentThreads } from './comments.ts';

const cards = [{ id: 'a', title: 'Main claim' }, { id: 'b', title: 'Source' }];

test('extractMentions finds @Title references, longest title first', () => {
  assert.deepEqual(extractMentions('Check @Source against @Main claim', cards), ['a', 'b']);
  assert.deepEqual(extractMentions('no mentions here', cards), []);
  assert.deepEqual(extractMentions('@Main claimx', cards), []);
});

test('mentionSegments splits text for display', () => {
  const segments = mentionSegments('See @Source please', cards);
  assert.deepEqual(segments.map((segment) => segment.resourceId ?? null), [null, 'b', null]);
  assert.equal(segments[1].text, '@Source');
});

test('migrateCommentThreads validates anchors and messages', () => {
  const result = migrateCommentThreads([
    { id: 't', anchor: { kind: 'resource', resourceId: 'a' }, resolved: true, messages: [{ text: '  hello  ', mentions: ['a'] }] },
    { id: 'bad', anchor: { kind: 'point', x: 'x', y: 2 }, messages: [] },
  ], () => 'new');
  assert.equal(result.length, 1);
  assert.equal(result[0].resolved, true);
  assert.equal(result[0].messages[0].text, '  hello  ');
});
