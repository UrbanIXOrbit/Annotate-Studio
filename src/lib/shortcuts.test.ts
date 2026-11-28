import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_SHORTCUTS, MOD, shortcutFor } from './view-shortcuts.ts';

test('shortcut modifier is platform-aware', () => {
  assert.ok(MOD === '⌘' || MOD === 'Ctrl');
});

test('view shortcuts use the platform modifier, never a literal Ctrl on mac', () => {
  assert.equal(shortcutFor('library'), `${MOD}+2`);
  for (const shortcut of APP_SHORTCUTS) {
    if (MOD === '⌘') assert.ok(!shortcut.keys.includes('Ctrl'), shortcut.keys);
  }
});
