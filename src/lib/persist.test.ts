import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSaver, flushAll, hadWriteFailure, setSaveErrorReporter } from './persist.ts';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Poll until a condition holds — fixed sleeps flake under parallel test load. */
async function waitFor(condition: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await wait(20);
  }
}

test('a saver writes the latest scheduled value', async () => {
  const writes: number[] = [];
  const saver = createSaver<number>(async (value) => { writes.push(value); }, 5, undefined, 30);
  saver.schedule(1);
  saver.schedule(2);
  await saver.flush();
  assert.deepEqual(writes, [2]);
});

test('a failed write is reported and blocks a quiet quit until a later success', async () => {
  setSaveErrorReporter(() => undefined);
  let fail = true;
  const saver = createSaver<number>(async () => {
    if (fail) throw new Error('disk full');
  }, 5, undefined, 30);

  saver.schedule(1);
  await saver.flush();
  assert.equal(hadWriteFailure(), true, 'a failed write must be visible to the quit handler');

  fail = false;
  saver.schedule(2);
  await saver.flush();
  await wait(5);
  assert.equal(hadWriteFailure(), false, 'a later successful write clears the failure');
  setSaveErrorReporter(null);
});

test('flushAll settles every registered saver', async () => {
  let written = false;
  const saver = createSaver<number>(async () => { written = true; }, 5000, undefined, 10_000);
  saver.schedule(1);
  await flushAll();
  assert.equal(written, true, 'flushAll must force pending writes before the window closes');
});

test('a failed write is retained and retried with backoff until it succeeds', async () => {
  let reports = 0;
  setSaveErrorReporter(() => { reports += 1; });
  const writes: number[] = [];
  let failuresLeft = 2;
  const saver = createSaver<number>(async (value) => {
    writes.push(value);
    if (failuresLeft > 0) {
      failuresLeft -= 1;
      throw new Error('disk full');
    }
  }, 5, undefined, 30, 20);

  saver.schedule(7);
  await waitFor(() => writes.length >= 3);
  assert.deepEqual(writes, [7, 7, 7], 'the retained value is rewritten until it lands');
  assert.equal(hadWriteFailure(), false, 'the eventual success clears the failure');
  assert.equal(reports, 1, 'only the first failure of the sequence is reported');
  setSaveErrorReporter(null);
});

test('after retries are exhausted the value is kept for the next flush', async () => {
  setSaveErrorReporter(() => undefined);
  const writes: number[] = [];
  let fail = true;
  const saver = createSaver<number>(async (value) => {
    writes.push(value);
    if (fail) throw new Error('disk full');
  }, 5, undefined, 30, 10);

  saver.schedule(9);
  // 1 initial attempt + 5 retries at 10/20/40/80/160ms backoff.
  await waitFor(() => writes.length >= 6);
  const attemptsBeforeFlush = writes.length;
  assert.ok(attemptsBeforeFlush >= 2, 'retries happened');
  assert.ok(writes.every((value) => value === 9));

  fail = false;
  await saver.flush();
  assert.equal(writes[writes.length - 1], 9, 'flush retries the retained value');
  assert.equal(hadWriteFailure(), false);
  setSaveErrorReporter(null);
});
