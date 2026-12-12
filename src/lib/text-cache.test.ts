import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteTextEntry, getTextEntry, setTextEntry, sharedTextEntries, sharedTextSize } from './text-cache.ts';

test('setTextEntry stores text with one lowercase copy and merges metadata', () => {
  const entry = setTextEntry('a.md', 'a.md|2026-01-01|3|workspace', 'Hello World', { kind: 'note', title: 'A' });
  assert.equal(entry.text, 'Hello World');
  assert.equal(entry.lower, 'hello world');
  assert.equal(getTextEntry('a.md'), entry);
  // Same text/version re-set keeps the same entry and metadata.
  const again = setTextEntry('a.md', 'a.md|2026-01-01|3|workspace', 'Hello World');
  assert.equal(again, entry);
  assert.equal(again.kind, 'note');
});

test('a changed key or text replaces the entry and recomputes lowercase', () => {
  setTextEntry('b.md', 'k1', 'Alpha', { kind: 'note', title: 'B' });
  const replaced = setTextEntry('b.md', 'k2', 'Beta');
  assert.equal(replaced.key, 'k2');
  assert.equal(replaced.lower, 'beta');
  assert.equal(replaced.title, 'B');
});

test('deleteTextEntry reports presence and removes the entry', () => {
  setTextEntry('c.md', 'k', 'x');
  assert.equal(deleteTextEntry('c.md'), true);
  assert.equal(deleteTextEntry('c.md'), false);
  assert.equal(getTextEntry('c.md'), undefined);
});

test('the cache is bounded and evicts oldest first', () => {
  for (let i = 0; i < 600; i++) setTextEntry(`bulk-${i}.md`, 'k', 'text');
  assert.ok(sharedTextSize() <= 500);
  assert.equal(getTextEntry('bulk-0.md'), undefined);
  assert.ok(getTextEntry('bulk-599.md'));
  const paths = sharedTextEntries().map(([path]) => path);
  assert.ok(paths.includes('bulk-599.md'));
});
