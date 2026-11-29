import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardsForSave, type BoardShape } from '../lib/board-sync.ts';

const board = <R>(resources: R[], id = 'main'): BoardShape<R> => ({
  id,
  name: 'Main canvas',
  resources,
  connectors: [],
  groups: [],
  view: { x: 0, y: 0, zoom: 1 },
});

test('saved board snapshot includes the latest card edits', () => {
  const live = [{ id: 'a', tags: ['alpha', 'beta'] }];
  const stale = board([{ id: 'a', tags: [] }]);
  const saved = boardsForSave({
    workspaces: [{ id: 'w1', resources: live, connectors: [], groups: [], view: { x: 0, y: 0, zoom: 1 } }],
    activeWorkspaceId: 'w1',
    activeBoardId: 'main',
    boards: { w1: [stale] },
  });
  assert.deepEqual(saved.w1[0].resources, live);
  assert.deepEqual(stale.resources, [{ id: 'a', tags: [] }]);
});

test('other boards are left unchanged', () => {
  const other = board([{ id: 'b' }], 'other');
  const saved = boardsForSave({
    workspaces: [{ id: 'w1', resources: [{ id: 'a' }], connectors: [], groups: [], view: {} }],
    activeWorkspaceId: 'w1',
    activeBoardId: 'main',
    boards: { w1: [board([]), other] },
  });
  assert.equal(saved.w1[1], other);
});

test('saved board snapshots include edits made in an inactive workspace', () => {
  const live = [{ id: 'a', tags: ['new'] }];
  const active = board([{ id: 'x', tags: [] }]);
  const inactive = board([{ id: 'a', tags: [] }]);
  const saved = boardsForSave({
    workspaces: [
      { id: 'w1', resources: [{ id: 'x', tags: [] }], connectors: [], groups: [], view: { x: 0, y: 0, zoom: 1 } },
      { id: 'w2', resources: live, connectors: [], groups: [], view: {} },
    ],
    activeWorkspaceId: 'w1',
    activeBoardId: 'main',
    boards: { w1: [active], w2: [inactive] },
  });
  assert.deepEqual(saved.w2[0].resources, live);
  assert.deepEqual(saved.w1[0], active);
});
