import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMediaTime } from './media-time.ts';

test('formats media positions, including durations over a day', () => {
  assert.equal(formatMediaTime(0), '00:00:00');
  assert.equal(formatMediaTime(65), '00:01:05');
  assert.equal(formatMediaTime(3661), '01:01:01');
  assert.equal(formatMediaTime(90061), '25:01:01');
  assert.equal(formatMediaTime(-5), '00:00:00');
});
