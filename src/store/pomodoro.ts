import { create } from 'zustand';
import { useSettings } from './settings';
import { clampCustomSeconds, phaseSeconds as phaseSecondsFromTiming, type PomodoroPhase } from '@/lib/pomodoro-timing';

export { phaseSeconds, type PomodoroPhase } from '@/lib/pomodoro-timing';

export type PomodoroStatus = 'idle' | 'running' | 'paused';

export interface PhaseCompletion {
  phase: PomodoroPhase;
  next: PomodoroPhase;
  durationSeconds: number;
  autoStarted: boolean;
}

interface PomodoroStore {
  phase: PomodoroPhase;
  status: PomodoroStatus;
  endsAt: number | null;
  remaining: number;
  /** One-off custom timer length; falls back to the saved default until changed. */
  customSeconds: number;
  /** True once the user set a one-off duration; saved defaults stop overriding it. */
  customOverridden: boolean;
  focusStreak: number;
  completedToday: number;
  day: string;
  start: (phase?: PomodoroPhase) => void;
  pause: () => void;
  resume: () => void;
  reset: () => void;
  skip: () => PhaseCompletion | null;
  tick: (now?: number) => PhaseCompletion | null;
  syncDuration: () => void;
  setCustomSeconds: (seconds: number) => void;
  syncCustomDefault: () => void;
  seedCompletedToday: (count: number) => void;
}

export function today(): string {
  return new Date().toDateString();
}

function settings() {
  return useSettings.getState().pomodoro;
}

export const usePomodoro = create<PomodoroStore>((set, get) => {
  const advance = (completedPhase: PomodoroPhase, fullDuration: boolean): PhaseCompletion => {
    const config = settings();
    const state = get();
    const duration = (phase: PomodoroPhase) => phaseSecondsFromTiming(phase, config, state.customSeconds);
    const sameDay = state.day === today();
    let focusStreak = state.focusStreak;
    let completedToday = sameDay ? state.completedToday : 0;
    let next: PomodoroPhase;
    if (completedPhase === 'custom') {
      next = 'focus';
    } else if (completedPhase === 'focus') {
      // Skipping a session must not move the long-break streak forward.
      if (fullDuration) {
        completedToday += 1;
        focusStreak += 1;
      }
      next = focusStreak > 0 && focusStreak % config.longBreakEvery === 0 ? 'longBreak' : 'shortBreak';
    } else {
      next = 'focus';
      if (completedPhase === 'longBreak') focusStreak = 0;
    }
    const autoStart = next === 'focus' ? config.autoStartFocus : config.autoStartBreaks;
    const seconds = duration(next);
    set({
      phase: next,
      status: autoStart ? 'running' : 'idle',
      endsAt: autoStart ? Date.now() + seconds * 1000 : null,
      remaining: seconds,
      focusStreak,
      completedToday,
      day: today(),
    });
    return { phase: completedPhase, next, durationSeconds: duration(completedPhase), autoStarted: autoStart };
  };

  return {
    phase: 'focus',
    status: 'idle',
    endsAt: null,
    remaining: phaseSecondsFromTiming('focus', settings()),
    customSeconds: clampCustomSeconds(settings().customMinutes * 60),
    customOverridden: false,
    focusStreak: 0,
    completedToday: 0,
    day: today(),
    start: (phase) => {
      const target = phase ?? get().phase;
      const seconds = phaseSecondsFromTiming(target, settings(), get().customSeconds);
      set({ phase: target, status: 'running', endsAt: Date.now() + seconds * 1000, remaining: seconds });
    },
    pause: () => {
      const { status, endsAt } = get();
      if (status !== 'running' || endsAt === null) return;
      set({ status: 'paused', endsAt: null, remaining: Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)) });
    },
    resume: () => {
      const { status, remaining } = get();
      if (status !== 'paused') return;
      set({ status: 'running', endsAt: Date.now() + remaining * 1000 });
    },
    reset: () => {
      const phase = get().phase;
      set({ status: 'idle', endsAt: null, remaining: phaseSecondsFromTiming(phase, settings(), get().customSeconds) });
    },
    skip: () => {
      const { phase, status } = get();
      if (status === 'idle' && phase === 'focus') return null;
      return advance(phase, false);
    },
    tick: (now = Date.now()) => {
      const { status, endsAt, remaining, phase } = get();
      if (status !== 'running' || endsAt === null) return null;
      const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
      if (left <= 0) return advance(phase, true);
      if (left !== remaining) set({ remaining: left });
      return null;
    },
    syncDuration: () => {
      const { status, phase } = get();
      if (status === 'idle') set({ remaining: phaseSecondsFromTiming(phase, settings(), get().customSeconds) });
    },
    setCustomSeconds: (seconds) => {
      const value = clampCustomSeconds(seconds);
      const state = get();
      set({
        customSeconds: value,
        customOverridden: true,
        ...(state.phase === 'custom' && state.status === 'idle' ? { remaining: value } : {}),
      });
    },
    syncCustomDefault: () => {
      const state = get();
      if (state.customOverridden) return;
      const value = clampCustomSeconds(settings().customMinutes * 60);
      if (value === state.customSeconds) return;
      set({
        customSeconds: value,
        ...(state.phase === 'custom' && state.status === 'idle' ? { remaining: value } : {}),
      });
    },
    seedCompletedToday: (count) => {
      const day = today();
      const state = get();
      const current = state.day === day ? state.completedToday : 0;
      const next = Math.max(current, Math.floor(count));
      if (next !== state.completedToday || state.day !== day) set({ completedToday: next, day });
    },
  };
});
