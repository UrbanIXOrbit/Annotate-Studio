import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatExportDate } from './export-date.ts';
import { normalizeNewlines } from './newlines.ts';

test('export dates are formatted consistently across report paths', () => {
  assert.equal(formatExportDate(new Date(2026, 0, 5)), '5 January 2026');
  assert.equal(formatExportDate(new Date(2026, 10, 23)), '23 November 2026');
});

test('line endings are normalised consistently', () => {
  assert.equal(normalizeNewlines('a\r\nb\rc\nd'), 'a\nb\nc\nd');
  assert.equal(normalizeNewlines('already\nclean'), 'already\nclean');
});
