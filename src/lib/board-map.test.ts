import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBoardMap } from './board-map.ts';

const workspaces = [
  { id: 'w1', name: 'Project A', resources: [] as Array<{ type: string; boardId?: string; boardWorkspaceId?: string }> },
  { id: 'w2', name: 'Project B', resources: [], archived: true },
];
const boards = {
  w1: [
    { id: 'main', name: 'Main', resources: [{ type: 'board', boardId: 'reading' }] },
    { id: 'reading', name: 'Reading map', resources: [] },
  ],
};

test('builds one node per non-archived board and dedupes links', () => {
  const map = buildBoardMap(workspaces, boards, { workspaceId: 'w1', boardId: 'main', resources: [{ type: 'board', boardId: 'reading' }, { type: 'board', boardId: 'reading' }] });
  assert.deepEqual(map.nodes.map((n) => n.name), ['Main', 'Reading map']);
  assert.deepEqual(map.edges, [{ from: 'w1:main', to: 'w1:reading' }]);
  assert.deepEqual(map.isolated, []);
});

test('uses live resources for the active board', () => {
  const map = buildBoardMap(workspaces, boards, { workspaceId: 'w1', boardId: 'reading', resources: [{ type: 'card' }, { type: 'card' }] });
  assert.equal(map.nodes.find((n) => n.boardId === 'reading')?.items, 2);
});

test('reports isolated boards and ignores dangling links', () => {
  const map = buildBoardMap(workspaces, { w1: [{ id: 'main', name: 'Main', resources: [{ type: 'board', boardId: 'missing' }] }] }, { workspaceId: 'w1', boardId: 'main', resources: [] });
  assert.deepEqual(map.edges, []);
  assert.deepEqual(map.isolated, ['w1:main']);
});
