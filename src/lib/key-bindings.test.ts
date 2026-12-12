import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comboFromEvent, DEFAULT_BINDINGS, findBindingForEvent, formatCombo, viewForBinding } from './shortcuts.ts';

const key = (value: Partial<KeyboardEvent>): KeyboardEvent => ({
  key: '',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...value,
} as KeyboardEvent);

test('defaults preserve the existing shortcuts', () => {
  assert.equal(DEFAULT_BINDINGS['view:canvas'], 'Mod+1');
  assert.equal(DEFAULT_BINDINGS['view:settings'], 'Mod+,');
  assert.equal(DEFAULT_BINDINGS['action:search'], 'Mod+K');
  assert.equal(DEFAULT_BINDINGS['action:assistant'], 'Mod+J');
  assert.equal(DEFAULT_BINDINGS['action:help'], '?');
  assert.equal(DEFAULT_BINDINGS['action:palette'], 'Mod+Shift+P');
});

test('comboFromEvent normalizes modifiers and letter case', () => {
  assert.equal(comboFromEvent(key({ key: 'k', metaKey: true })), 'Mod+K');
  assert.equal(comboFromEvent(key({ key: 'P', metaKey: true, shiftKey: true })), 'Mod+Shift+P');
  assert.equal(comboFromEvent(key({ key: '?' , shiftKey: true })), '?');
  assert.equal(comboFromEvent(key({ key: 'Shift' })), '');
});

test('remapped bindings win over defaults', () => {
  const event = key({ key: 'q', metaKey: true });
  assert.equal(findBindingForEvent(event), null);
  assert.equal(findBindingForEvent(event, { 'view:library': 'Mod+Q' }), 'view:library');
});

test('viewForBinding only accepts known views', () => {
  assert.equal(viewForBinding('view:books'), 'books');
  assert.equal(viewForBinding('action:search'), null);
  assert.equal(viewForBinding('view:nope'), null);
});

test('formatCombo renders a readable shortcut', () => {
  assert.ok(formatCombo('Mod+Shift+P').includes('P'));
  assert.equal(formatCombo(''), '');
});
