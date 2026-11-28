import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSaver, flushAll, hadWriteFailure, setSaveErrorReporter } from './persist.ts';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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
