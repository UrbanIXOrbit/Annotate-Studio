import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPaperFold, planSmartReclaim } from './region-fold.ts';
import type { Region, RegionBox } from './regions.ts';

const region: Region = {
  id: 'r', title: 'Concept',
  rect: { x: 0, y: 0, width: 400, height: 300 },
  category: 'Main idea', contain: true, autoGrow: false, folded: false, foldMode: 'chip',
};
const box = (id: string, x: number, y: number, width = 100, height = 80): RegionBox => ({ id, x, y, width, height });

test('paper fold shifts trailing items left by the region width', () => {
  const plan = planPaperFold(region, [], [box('a', 500, 100), box('b', 900, 100)], [region]);
  assert.equal(plan.axis, 'x');
  assert.equal(plan.moves.a.x, 88);
  assert.equal(plan.moves.b.x, 488);
});

test('paper fold shifts items below upward for a tall region', () => {
  const tall: Region = { ...region, rect: { x: 0, y: 0, width: 200, height: 400 } };
  const plan = planPaperFold(tall, [], [box('a', 50, 500)], [tall]);
  assert.equal(plan.axis, 'y');
  assert.equal(plan.moves.a.y, 88);
});

test('paper fold leaves an item in the way where it is', () => {
  const plan = planPaperFold(region, [], [box('a', 500, 100), box('blocker', 88, 100)], [region]);
  assert.equal(plan.moves.a, undefined);
  assert.equal(plan.moves.blocker, undefined);
});

test('smart reclaim packs small nearby items into the vacated rectangle', () => {
  const plan = planSmartReclaim(region, [box('a', 500, 100), box('b', 600, 200)], [region]);
  assert.ok(plan.moves.a);
  assert.ok(plan.moves.b);
  assert.ok(plan.moves.a.x >= 24 && plan.moves.a.x + 100 <= 376);
  assert.ok(plan.moves.b.x >= 24 && plan.moves.b.x + 100 <= 376);
});

test('smart reclaim skips items too large to fit', () => {
  const plan = planSmartReclaim(region, [box('big', 500, 100, 500, 400)], [region]);
  assert.deepEqual(plan.moves, {});
});
