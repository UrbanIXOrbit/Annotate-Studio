import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeTemplates, sanitizeSnapshots, sanitizeTrash, sanitizeMediaRef } from './canvas-extras.ts';

test('sanitizes templates', () => {
  const result = sanitizeTemplates([
    { id: 't1', kind: 'card', name: 'Note', title: 'T', tags: ['a', 3], cardProps: [{ id: 'p' }] },
    { id: 't2', kind: 'board', name: 'Board', resources: [1], connectors: [], groups: [] },
    { name: 'missing id' },
  ]);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0].kind === 'card' ? result[0].tags : [], ['a']);
  assert.equal(result[1].kind, 'board');
});

test('sanitizes snapshots and trash', () => {
  const snapshots = sanitizeSnapshots([{ id: 's1', workspaceId: 'w', boardId: 'b', name: 'Before', resources: [1] }, 'junk']);
  assert.equal(snapshots.length, 1);
  assert.deepEqual(snapshots[0].resources, [1]);
  const trash = sanitizeTrash([{ id: 'x', kind: 'board', name: 'B', workspaceId: 'w', data: { resources: [] } }, { id: 'y', kind: 'other' }]);
  assert.equal(trash.length, 1);
  assert.equal(trash[0].kind, 'board');
});

test('validates captured media references', () => {
  assert.deepEqual(sanitizeMediaRef({ filePath: '/x/video.mp4', title: 'Video', seconds: 65 }), {
    filePath: '/x/video.mp4', title: 'Video', seconds: 65,
  });
  assert.equal(sanitizeMediaRef({ filePath: '' }), undefined);
  assert.equal(sanitizeMediaRef({ filePath: '/x', seconds: -3 })?.seconds, 0);
});
