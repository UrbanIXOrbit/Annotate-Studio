import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boundsOfBoxes, interpolateView, setInterpolationViewport, viewForRect } from './presentation.ts';

const viewport = { width: 1000, height: 800 };

test('viewForRect fits a rectangle with padding', () => {
  const view = viewForRect({ x: 100, y: 200, width: 400, height: 200 }, viewport);
  assert.equal(view.zoom, 1);
  assert.equal(view.x, 500 - 300);
  assert.equal(view.y, 400 - 300);
});

test('viewForRect zooms down for a large rectangle', () => {
  const view = viewForRect({ x: 0, y: 0, width: 2000, height: 1000 }, viewport);
  assert.ok(view.zoom < 1 && view.zoom > 0);
});

test('interpolation starts and ends at the given views', () => {
  setInterpolationViewport(viewport);
  const from = { x: 0, y: 0, zoom: 0.5 };
  const to = { x: -200, y: -100, zoom: 2 };
  assert.deepEqual(interpolateView(from, to, 0), from);
  assert.deepEqual(interpolateView(from, to, 1), to);
});

test('boundsOfBoxes unions rectangles', () => {
  assert.deepEqual(boundsOfBoxes([{ x: 10, y: 20, width: 30, height: 40 }, { x: 100, y: 5, width: 20, height: 20 }]),
    { x: 10, y: 5, width: 110, height: 55 });
  assert.equal(boundsOfBoxes([]), null);
});
