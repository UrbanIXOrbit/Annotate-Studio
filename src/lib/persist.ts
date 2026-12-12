type Flushable = () => Promise<void>;

const flushers = new Set<Flushable>();
let saveErrorReporter: ((error: unknown) => void) | null = null;
let lastWriteError: unknown = null;

/** True if a store write has failed and not since succeeded. */
export function hadWriteFailure(): boolean {
  return lastWriteError !== null;
}
export function clearWriteFailure(): void {
  lastWriteError = null;
}

/** Lets the app surface a single, visible warning for any failed store write. */
export function setSaveErrorReporter(reporter: ((error: unknown) => void) | null): void {
  saveErrorReporter = reporter;
}

export interface Saver<T> {
  schedule: (value: T) => void;
  flush: () => Promise<void>;
}

/** Retries after a failed write before giving up (the value is still kept
 * for the next explicit flush, e.g. on quit). */
const MAX_SAVE_RETRIES = 5;

export function createSaver<T>(
  write: (value: T) => Promise<void>,
  delay = 400,
  onError?: (error: unknown) => void,
  maxWait = 2000,
  retryDelayMs = 1000,
): Saver<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest: { value: T } | null = null;
  let chain: Promise<void> = Promise.resolve();
  let firstScheduledAt = 0;
  let attempts = 0;

  const drain = (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    firstScheduledAt = 0;
    const job = latest;
    latest = null;
    if (job) {
      chain = chain.then(() => write(job.value)).then(
        () => {
          // A later successful write clears an earlier transient failure.
          lastWriteError = null;
          attempts = 0;
        },
        (error) => {
          lastWriteError = error;
          const firstFailure = attempts === 0;
          attempts += 1;
          // Report once per failure sequence, not on every retry.
          if (firstFailure) {
            onError?.(error);
            saveErrorReporter?.(error);
          }
          // Retain the failed value (unless a newer one is already queued)
          // and retry with exponential backoff instead of dropping the final
          // change on the floor. After the last retry it stays retained for
          // the next flush (e.g. on quit) but no timer keeps firing.
          if (!latest) {
            latest = job;
            firstScheduledAt = Date.now();
          }
          if (attempts <= MAX_SAVE_RETRIES) {
            if (timer) clearTimeout(timer);
            timer = setTimeout(drain, Math.min(30_000, retryDelayMs * 2 ** (attempts - 1)));
          }
        },
      );
    }
    return chain;
  };

  const saver: Saver<T> = {
    schedule(value) {
      const now = Date.now();
      if (!latest) firstScheduledAt = now;
      latest = { value };
      if (timer) clearTimeout(timer);
      // Continuous activity must not postpone the write forever.
      const remaining = maxWait - (now - firstScheduledAt);
      timer = setTimeout(drain, Math.max(0, Math.min(delay, remaining)));
    },
    flush: drain,
  };
  flushers.add(saver.flush);
  return saver;
}

export function registerFlusher(flush: Flushable): () => void {
  flushers.add(flush);
  return () => flushers.delete(flush);
}

export async function flushAll(): Promise<void> {
  await Promise.allSettled(Array.from(flushers, (flush) => flush()));
}

/** True if any pending write failed during the final flush. */
export function flushHadFailure(): boolean {
  return hadWriteFailure();
}
