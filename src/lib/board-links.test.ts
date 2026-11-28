import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardBacklinks, boardPreview, linkedBoards } from './board-links.ts';

const workspaces = [
  { id: 'w1', resources: [
    { type: 'board', boardId: 'b2' },
    { type: 'board', boardId: 'b2', boardWorkspaceId: 'w2' },
    { type: 'card' },
  ] },
  { id: 'w2', resources: [{ type: 'board', boardId: 'b2' }] },
];

test('backlinks find every workspace linking to a board', () => {
  assert.deepEqual(boardBacklinks(workspaces, { workspaceId: 'w2', boardId: 'b2' }), ['w1', 'w2']);
  assert.deepEqual(boardBacklinks(workspaces, { workspaceId: 'w1', boardId: 'b2' }), ['w1']);
});

test('outgoing links are deduped and keep their target workspace', () => {
  const links = linkedBoards(workspaces[0], 'w1');
  assert.equal(links.length, 2);
  assert.ok(links.some((link) => link.workspaceId === 'w1' && link.boardId === 'b2'));
  assert.ok(links.some((link) => link.workspaceId === 'w2' && link.boardId === 'b2'));
});

test('preview normalises board geometry', () => {
  const preview = boardPreview({
    id: 'b', name: 'B',
    resources: [
      { id: 'a', x: 0, y: 0, width: 100, height: 50 },
      { id: 'b', x: 200, y: 100, width: 100, height: 50 },
    ],
    connectors: [{ from: 'a', to: 'b' }],
  }, 100);
  assert.equal(preview.nodes.length, 2);
  assert.equal(preview.lines.length, 1);
  assert.ok(preview.nodes[1].x > preview.nodes[0].x);
});
