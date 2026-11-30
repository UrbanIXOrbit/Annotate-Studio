import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatRulerLabel } from './ruler-format.ts';

test('formats ruler labels compactly', () => {
  assert.equal(formatRulerLabel(0), '+0');
  assert.equal(formatRulerLabel(250), '+250');
  assert.equal(formatRulerLabel(-250), '-250');
  assert.equal(formatRulerLabel(12_400), '+12k');
  assert.equal(formatRulerLabel(2_500_000), '+3m');
});
