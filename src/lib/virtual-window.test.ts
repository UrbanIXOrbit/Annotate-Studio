import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeWindow, prefixSums } from './virtual-window.ts';

const heights = [100, 100, 100, 100, 100, 100, 100, 100, 100, 100];
const values = prefixSums(heights);

test('prefix sums start at zero and end at the full height', () => {
  assert.equal(values[0], 0);
  assert.equal(values[3], 300);
  assert.equal(values[heights.length], 1000);
});

test('window at the top includes overscan and the whole scroll height', () => {
  const range = computeWindow(values, 0, 200, 2);
  assert.equal(range.start, 0);
  assert.equal(range.end, 4);
  assert.equal(range.padTop, 0);
  assert.equal(range.padBottom, 600);
});

test('window follows the scroll position', () => {
  const range = computeWindow(values, 500, 200, 2);
  assert.equal(range.start, 3);
  assert.equal(range.end, 9);
  assert.equal(range.padTop, 300);
  assert.equal(range.padBottom, 100);
});

test('pad + mounted rows + pad always cover the list', () => {
  for (const top of [-120, 0, 150, 499, 800, 1200]) {
    const range = computeWindow(values, top, 240, 3);
    const mounted = values[range.end] - values[range.start];
    assert.equal(range.padTop + mounted + range.padBottom, values[values.length - 1]);
    assert.ok(range.start <= range.end);
  }
});

test('irregular heights keep exact offsets', () => {
  const irregular = prefixSums([40, 180, 60, 90]);
  const range = computeWindow(irregular, 100, 100, 1);
  assert.equal(range.start, 0);
  assert.equal(range.end, 3);
  assert.equal(range.padTop, 0);
  assert.equal(range.padBottom, 90);
});
