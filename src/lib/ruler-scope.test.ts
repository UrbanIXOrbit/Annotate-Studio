import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axisInterval, crossAxisCenter, itemsNearAxis } from './ruler-scope.ts';

const boxes = [
  { x: 0, y: 0, width: 100, height: 100 },
  { x: 400, y: 40, width: 100, height: 100 },
  { x: 900, y: 500, width: 100, height: 100 },
];

test('selects items near an axis position', () => {
  assert.equal(itemsNearAxis(boxes, 'y', 70, 50).length, 2);
  assert.equal(itemsNearAxis(boxes, 'x', 950, 50).length, 1);
});

test('bounds and opposite centre follow the selected items', () => {
  assert.deepEqual(axisInterval(boxes.slice(0, 2), 'x', 10), { start: -10, size: 520 });
  assert.equal(crossAxisCenter(boxes.slice(0, 2), 'y'), 70);
  assert.equal(crossAxisCenter([], 'y'), null);
});
