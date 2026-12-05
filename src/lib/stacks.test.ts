import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fanPositions, migrateStacks, overlapClusters, stackChip } from './stacks.ts';

const box = (id: string, x: number, y: number) => ({ id, x, y, width: 100, height: 80 });

test('migrateStacks drops malformed stacks and keeps saved positions', () => {
  const result = migrateStacks([
    { id: 's', members: ['a', 'b'], collapsed: true, anchor: { x: 10, y: 20 }, saved: { a: { x: 1, y: 2 } } },
    { id: 'bad', members: ['a'], anchor: { x: 0, y: 0 } },
  ], () => 'new');
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].saved.a, { x: 1, y: 2 });
  assert.equal(result[0].collapsed, true);
});

test('overlapClusters finds a moved card sitting on another', () => {
  const clusters = overlapClusters([box('a', 0, 0), box('b', 20, 20), box('c', 500, 0)], ['b']);
  assert.deepEqual(clusters, [['a', 'b']]);
});

test('fanPositions lays cards out in a grid', () => {
  const result = fanPositions([box('a', 0, 0), box('b', 0, 0), box('c', 0, 0)], { x: 100, y: 100 }, []);
  assert.deepEqual(result.a, { x: 100, y: 100 });
  assert.deepEqual(result.b, { x: 224, y: 100 });
  assert.deepEqual(result.c, { x: 348, y: 100 });
});

test('stackChip is a compact label', () => {
  const chip = stackChip({ x: 50, y: 60 }, 5);
  assert.equal(chip.x, 50);
  assert.equal(chip.height, 32);
  assert.ok(chip.width > 100);
});
