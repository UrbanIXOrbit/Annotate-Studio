import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useReadingLink } from './reading-link.ts';

test('link pairs are symmetric and pause follows both members', () => {
  useReadingLink.setState({ links: {}, paused: {} });
  useReadingLink.getState().link('a', 'b');
  assert.equal(useReadingLink.getState().partner('a'), 'b');
  assert.equal(useReadingLink.getState().partner('b'), 'a');
  useReadingLink.getState().setPaused('a', true);
  assert.equal(useReadingLink.getState().isPaused('a'), true);
  assert.equal(useReadingLink.getState().isPaused('b'), true);
  useReadingLink.getState().setPaused('a', false);
  assert.equal(useReadingLink.getState().isPaused('b'), false);
});

test('unlink clears both members and their pause state', () => {
  useReadingLink.setState({ links: {}, paused: {} });
  useReadingLink.getState().link('a', 'b');
  useReadingLink.getState().setPaused('b', true);
  useReadingLink.getState().unlink('a');
  assert.equal(useReadingLink.getState().partner('a'), null);
  assert.equal(useReadingLink.getState().partner('b'), null);
  assert.equal(useReadingLink.getState().isPaused('b'), false);
});
