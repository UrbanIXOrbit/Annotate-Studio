import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clusterPositions, connectedClusters } from './smart-layout.ts';

test('connected components follow both ends of an edge', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const clusters = connectedClusters(ids, [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'a' }, // cycle
    { from: 'd', to: 'a' }, // transitive
    { from: 'e', to: 'missing' }, // dangling edge ignored
  ]);
  assert.deepEqual(clusters.map((cluster) => [...cluster].sort()), [['a', 'b', 'c', 'd'], ['e']]);
});

test('clusters ignore edges outside the selection and self links', () => {
  const clusters = connectedClusters(['a', 'b'], [
    { from: 'a', to: 'a' },
    { from: 'a', to: 'outside' },
  ]);
  assert.deepEqual(clusters, [['a'], ['b']]);
});

test('largest cluster first, then first-seen order', () => {
  const clusters = connectedClusters(['x', 'y', 'z'], [{ from: 'y', to: 'z' }]);
  assert.deepEqual(clusters, [['y', 'z'], ['x']]);
});

test('empty input gives no clusters', () => {
  assert.deepEqual(connectedClusters([], [{ from: 'a', to: 'b' }]), []);
});

test('cluster positions form labelled columns from the view origin', () => {
  const positions = clusterPositions([['a', 'b'], ['c']], { x: 100, y: 200 });
  assert.deepEqual(positions, {
    a: { x: 180, y: 280 }, b: { x: 180, y: 520 }, c: { x: 560, y: 280 },
  });
});
