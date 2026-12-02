import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryColor, growToFit, migrateRegions, regionMembers, regionsForBox, resolveMove, type Region } from './regions.ts';

const rect = { x: 0, y: 0, width: 400, height: 300 };
const base: Region = { id: 'r', title: 'Concept', category: 'Main idea', rect, contain: true, autoGrow: false, folded: false, foldMode: 'chip' };
const box = { id: 'a', x: 50, y: 50, width: 100, height: 80 };

test('migrateRegions sanitizes category, flags and rectangles', () => {
  const result = migrateRegions([
    { id: 'r1', title: '  Main  ', type: 'evidence', rect: { x: 1, y: 2, width: 300, height: 200 }, contain: false, autoGrow: true, folded: true, note: 'hi' },
    { id: 'r2', title: 'Bad', type: 'nope', rect: { x: 0, y: 0, width: 10, height: 10 } },
  ], () => 'new');
  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'Main');
  assert.equal(result[0].category, 'Evidence');
  assert.equal(result[0].contain, false);
  assert.equal(result[0].autoGrow, true);
  assert.equal(result[0].folded, true);
  assert.equal(result[0].color, '#16a34a');
  assert.equal(categoryColor('Evidence'), categoryColor('Evidence'));
});

test('membership picks the smallest containing region', () => {
  const small: Region = { ...base, id: 'small', rect: { x: 40, y: 40, width: 140, height: 120 } };
  assert.deepEqual(regionsForBox([base, small], box).map((region) => region.id), ['small', 'r']);
  assert.deepEqual(regionsForBox([{ ...base, rect: { x: 500, y: 500, width: 100, height: 100 } }], box), []);
});

test('containment clamps a manual move inside the region', () => {
  const result = resolveMove([base], box, { x: 900, y: 900 });
  assert.ok(result.position.x + box.width <= rect.width);
  assert.ok(result.position.y + box.height <= rect.height);
  assert.equal(result.grown, undefined);
});

test('autoGrow expands the region when there is no neighbour', () => {
  const growing = { ...base, autoGrow: true };
  const result = resolveMove([growing], box, { x: 450, y: 200 });
  assert.ok(result.grown);
  assert.ok(result.grown!.rect.width > 400);
  assert.equal(result.position.x, 450);
});

test('autoGrow refuses when the grown rect would overlap a neighbour', () => {
  const growing = { ...base, autoGrow: true };
  const neighbour: Region = { ...base, id: 'other', rect: { x: 500, y: 0, width: 200, height: 300 } };
  const result = resolveMove([growing, neighbour], box, { x: 450, y: 200 });
  assert.equal(result.grown, undefined);
  assert.equal(result.position.x, 900 > 0 ? 288 : 0); // clamped by containment
});

test('an item with no containing region moves freely', () => {
  const result = resolveMove([base], { id: 'b', x: 900, y: 900, width: 50, height: 50 }, { x: 1000, y: 1000 });
  assert.deepEqual(result.position, { x: 1000, y: 1000 });
});

test('growToFit encloses members but refuses an overlap', () => {
  const bigger = { id: 'b', x: 300, y: 100, width: 100, height: 100 };
  const grown = growToFit(base, [box, bigger], [base]);
  assert.ok(grown!.x < 50 && grown!.x + grown!.width > 400);
  const neighbour: Region = { ...base, id: 'n', rect: { x: 400, y: 0, width: 200, height: 300 } };
  assert.equal(growToFit(base, [box, bigger], [base, neighbour]), null);
});


test('folded membership excludes items moved into the freed area', () => {
  const folded: Region = {
    ...base,
    folded: true,
    foldMode: 'reclaim',
    foldSnapshot: { mode: 'reclaim', moves: { b: { x: 10, y: 10 } }, members: ['a', 'b'] },
  };
  const boxes = [
    { id: 'a', x: 50, y: 50, width: 100, height: 80 },
    { id: 'b', x: 10, y: 10, width: 100, height: 80 }, // packed inside, not a child
  ];
  assert.deepEqual(regionMembers(folded, boxes), ['a']);
});
