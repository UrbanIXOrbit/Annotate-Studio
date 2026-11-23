import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WORKSPACE_COLOR,
  normalizeWorkspaceColor,
  normalizeWorkspaceDescription,
  normalizeWorkspaceIcon,
  workspaceColor,
} from './workspace-meta.ts';

test('icons are limited to the curated set', () => {
  assert.equal(normalizeWorkspaceIcon('book'), 'book');
  assert.equal(normalizeWorkspaceIcon('  flask  '), 'flask');
  assert.equal(normalizeWorkspaceIcon('<script>'), undefined);
  assert.equal(normalizeWorkspaceIcon(42), undefined);
});

test('legacy emoji icons are migrated to their matching icon ID', () => {
  assert.equal(normalizeWorkspaceIcon('📚'), 'book');
  assert.equal(normalizeWorkspaceIcon('🧪'), 'flask');
  assert.equal(normalizeWorkspaceIcon('⭐'), 'star');
});

test('colors are limited to the palette and normalised to uppercase', () => {
  assert.equal(normalizeWorkspaceColor('#2563eb'), '#2563EB');
  assert.equal(normalizeWorkspaceColor('#ffffff'), undefined);
  assert.equal(normalizeWorkspaceColor(null), undefined);
});

test('descriptions are trimmed and bounded', () => {
  assert.equal(normalizeWorkspaceDescription('  Research notes  '), 'Research notes');
  assert.equal(normalizeWorkspaceDescription('   '), undefined);
  assert.equal(normalizeWorkspaceDescription('x'.repeat(400))?.length, 240);
  assert.equal(normalizeWorkspaceDescription(123), undefined);
});

test('workspaceColor falls back to the default for missing or invalid colors', () => {
  assert.equal(workspaceColor(undefined), DEFAULT_WORKSPACE_COLOR);
  assert.equal(workspaceColor({}), DEFAULT_WORKSPACE_COLOR);
  assert.equal(workspaceColor({ color: '#16A34A' }), '#16A34A');
});
