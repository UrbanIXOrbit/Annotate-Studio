import assert from 'node:assert/strict';
import test from 'node:test';
import { workspaceFileReferences } from './workspace-references.ts';

test('finds all workspaces that reference a managed or external file', () => {
  const scopes = {
    chemistry: { files: ['documents/a.pdf'], externalFiles: ['/Users/me/book.epub'] },
    history: { files: ['/Users/me/book.epub'], externalFiles: ['/Users/me/book.epub'] },
    empty: { files: [], externalFiles: [] },
  };
  assert.deepEqual(workspaceFileReferences(scopes, '/Users/me/book.epub'), ['chemistry', 'history']);
  assert.deepEqual(workspaceFileReferences(scopes, 'documents/a.pdf'), ['chemistry']);
  assert.deepEqual(workspaceFileReferences(scopes, 'missing.pdf'), []);
});
