import type { PomodoroSettings } from '@/store/settings';

export type PomodoroPhase = 'focus' | 'shortBreak' | 'longBreak' | 'custom';

export const CUSTOM_MIN_SECONDS = 5;
export const CUSTOM_MAX_SECONDS = 24 * 60 * 60;

/** Clamp a one-off custom duration to something usable. */
export function clampCustomSeconds(value: number): number {
  if (!Number.isFinite(value)) return Math.round(45 * 60);
  return Math.min(CUSTOM_MAX_SECONDS, Math.max(CUSTOM_MIN_SECONDS, Math.round(value)));
}

/**
 * Duration of a phase in seconds. `customSeconds` overrides the saved custom
 * default for a one-off run; it is ignored by the other phases.
 */
export function phaseSeconds(
  phase: PomodoroPhase,
  settings: PomodoroSettings,
  customSeconds?: number,
): number {
  if (phase === 'custom') return clampCustomSeconds(customSeconds ?? settings.customMinutes * 60);
  const minutes =
    phase === 'focus' ? settings.focusMinutes : phase === 'shortBreak' ? settings.shortBreakMinutes : settings.longBreakMinutes;
  return Math.max(1, Math.round(minutes * 60));
}
