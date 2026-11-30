import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkedFocus } from './ruler-link.ts';

const boxes = [
  { id: 'a', x: 0, y: 0, width: 100, height: 100 },
  { id: 'b', x: 400, y: 300, width: 100, height: 100 },
];

test('linked x adopts the nearest item y', () => {
  assert.deepEqual(linkedFocus(boxes, 'x', 380, { x: 0, y: 0 }), { x: 380, y: 350 });
  assert.deepEqual(linkedFocus(boxes, 'x', 20, { x: 0, y: 0 }), { x: 20, y: 50 });
});

test('linked y adopts the nearest item x', () => {
  assert.deepEqual(linkedFocus(boxes, 'y', 340, { x: 0, y: 0 }), { x: 450, y: 340 });
  assert.deepEqual(linkedFocus(boxes, 'y', 20, { x: 0, y: 0 }), { x: 50, y: 20 });
});

test('empty input keeps the fallback focus', () => {
  assert.deepEqual(linkedFocus([], 'x', 100, { x: 1, y: 2 }), { x: 1, y: 2 });
});
