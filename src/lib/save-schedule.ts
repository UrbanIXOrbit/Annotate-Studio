/** Autosave timing for note buffers: debounce, but never starve. */
export const SAVE_DELAY = 700;
/** Continuous typing must not postpone the autosave forever: a save is forced
 * at most this long after the first unsaved edit. */
export const SAVE_MAX_WAIT = 2000;

/** Delay before the next autosave, honouring both the debounce and the cap. */
export function nextSaveDelay(firstUnsaved: number, now: number): number {
  return Math.max(0, Math.min(SAVE_DELAY, SAVE_MAX_WAIT - (now - firstUnsaved)));
}
