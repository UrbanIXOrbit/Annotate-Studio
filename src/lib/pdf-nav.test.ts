import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usePdfNav } from './pdf-nav.ts';

test('scroll-link requests keep their fraction and are keyed by path', () => {
  usePdfNav.setState({ pending: {} });
  usePdfNav.getState().request('a.pdf', 1, undefined, 0.42);
  usePdfNav.getState().request('b.epub', 1, 'cfi/2', 0.7);
  const a = usePdfNav.getState().pending['a.pdf'];
  const b = usePdfNav.getState().pending['b.epub'];
  assert.equal(a?.fraction, 0.42);
  assert.equal(a?.cfi, undefined);
  assert.equal(b?.fraction, 0.7);
  assert.equal(b?.cfi, 'cfi/2');
  usePdfNav.getState().clear('a.pdf', a!.nonce);
  assert.equal(usePdfNav.getState().pending['a.pdf'], undefined);
});
