import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextSaveDelay, SAVE_DELAY, SAVE_MAX_WAIT } from './save-schedule.ts';

test('nextSaveDelay debounces at 700ms right after the first edit', () => {
  assert.equal(nextSaveDelay(1000, 1000), SAVE_DELAY);
  assert.equal(nextSaveDelay(1000, 1500), SAVE_DELAY);
});

test('nextSaveDelay shrinks as the max wait is approached', () => {
  // 1900ms elapsed of the 2000ms cap leaves 100ms.
  assert.equal(nextSaveDelay(0, 1900), 100);
  assert.equal(nextSaveDelay(0, SAVE_MAX_WAIT - 1), 1);
});

test('nextSaveDelay never goes negative past the cap', () => {
  assert.equal(nextSaveDelay(0, SAVE_MAX_WAIT), 0);
  assert.equal(nextSaveDelay(0, SAVE_MAX_WAIT + 5000), 0);
});
