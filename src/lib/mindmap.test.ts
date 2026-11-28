import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  autoSides, childrenOf, childPosition, descendants, layoutRadial, layoutTree, parentOf, rootsOf,
  type MapBox, type MapEdge,
} from './mindmap.ts';

const boxes: MapBox[] = [
  { id: 'root', x: 0, y: 0, width: 160, height: 60 },
  { id: 'a', x: 300, y: 0, width: 160, height: 60 },
  { id: 'b', x: 300, y: 100, width: 160, height: 60 },
  { id: 'a1', x: 600, y: 0, width: 160, height: 60 },
];
const edges: MapEdge[] = [
  { from: 'root', to: 'a', fromSide: 'e', toSide: 'w' },
  { from: 'root', to: 'b', fromSide: 'e', toSide: 'w' },
  { from: 'a', to: 'a1', fromSide: 'e', toSide: 'w' },
];

test('attachment sides follow relative position', () => {
  assert.deepEqual(autoSides(boxes[0], boxes[1]), { fromSide: 'e', toSide: 'w' });
  assert.deepEqual(autoSides(boxes[1], boxes[0]), { fromSide: 'w', toSide: 'e' });
});

test('tree navigation helpers', () => {
  assert.equal(parentOf(edges, 'a'), 'root');
  assert.deepEqual(childrenOf(edges, 'root'), ['a', 'b']);
  assert.deepEqual(descendants(edges, 'root'), ['a', 'b', 'a1']);
  assert.deepEqual(rootsOf(edges, new Set(boxes.map((box) => box.id))), ['root']);
});

test('left-to-right layout puts children in a separate column and centres parents', () => {
  const layout = layoutTree(boxes, edges, ['root'], 'right');
  const byId = new Map(layout.map((item) => [item.id, item]));
  assert.equal(byId.get('root')!.x, 0);
  assert.ok(byId.get('a')!.x > byId.get('root')!.x);
  assert.ok(byId.get('a1')!.x > byId.get('a')!.x);
  assert.equal(byId.get('root')!.y, (byId.get('a')!.y + byId.get('b')!.y) / 2);
});

test('down layout swaps the axes', () => {
  const layout = layoutTree(boxes, edges, ['root'], 'down');
  const byId = new Map(layout.map((item) => [item.id, item]));
  assert.ok(byId.get('a')!.y > byId.get('root')!.y);
  assert.ok(byId.get('a')!.x !== byId.get('a')!.y);
});

test('new children are placed to the right and staggered downwards', () => {
  const first = childPosition(boxes[0], 0);
  const second = childPosition(boxes[0], 1);
  assert.equal(second.x, first.x);
  assert.ok(second.y > first.y);
});

test('radial layout places descendants on rings around the root', () => {
  const layout = layoutRadial(boxes, edges, 'root');
  const byId = new Map(layout.map((item) => [item.id, item]));
  const centerX = byId.get('root')!.x + boxes[0].width / 2;
  const childA = byId.get('a')!;
  const childB = byId.get('b')!;
  assert.ok(Math.abs(childA.x - childB.x) > 0 || Math.abs(childA.y - childB.y) > 0);
  assert.ok(Math.hypot(childA.x - centerX, childA.y - byId.get('root')!.y) > 0);
});
