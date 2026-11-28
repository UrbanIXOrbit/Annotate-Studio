import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFocusTarget, useFocus } from './focus.ts';

test('focus mode tracks only one window at a time', () => {
  const focus = useFocus.getState();
  focus.exit();
  focus.enter('a');
  assert.equal(useFocus.getState().focusedId, 'a');
  focus.enter('b');
  assert.equal(useFocus.getState().focusedId, 'b');
  focus.exit();
  assert.equal(useFocus.getState().focusedId, null);
});

test('toggle enters and exits the same window', () => {
  useFocus.getState().exit();
  useFocus.getState().toggle('pdf-1');
  assert.equal(useFocus.getState().focusedId, 'pdf-1');
  useFocus.getState().toggle('pdf-1');
  assert.equal(useFocus.getState().focusedId, null);
});

test('only PDFs and books can be focused', () => {
  assert.equal(isFocusTarget('pdf'), true);
  assert.equal(isFocusTarget('book'), true);
  assert.equal(isFocusTarget('note'), false);
  assert.equal(isFocusTarget('card'), false);
});
