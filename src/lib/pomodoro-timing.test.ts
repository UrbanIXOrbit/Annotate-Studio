import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampCustomSeconds, phaseSeconds } from './pomodoro-timing.ts';

const settings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  customMinutes: 45,
  longBreakEvery: 4,
  autoStartBreaks: true,
  autoStartFocus: false,
  sound: 'beep' as const,
};

test('standard phases use their saved minute values', () => {
  assert.equal(phaseSeconds('focus', settings), 25 * 60);
  assert.equal(phaseSeconds('shortBreak', settings), 5 * 60);
  assert.equal(phaseSeconds('longBreak', settings), 15 * 60);
});

test('fractional minutes convert to seconds', () => {
  assert.equal(phaseSeconds('focus', { ...settings, focusMinutes: 0.5 }), 30);
  assert.equal(phaseSeconds('shortBreak', { ...settings, shortBreakMinutes: 1.5 }), 90);
});

test('custom phase uses the saved default unless overridden', () => {
  assert.equal(phaseSeconds('custom', settings), 45 * 60);
  assert.equal(phaseSeconds('custom', settings, 10 * 60), 10 * 60);
});

test('custom seconds are clamped to a usable range', () => {
  assert.equal(clampCustomSeconds(-5), 5);
  assert.equal(clampCustomSeconds(1), 5);
  assert.equal(clampCustomSeconds(25 * 3600), 24 * 3600);
  assert.equal(clampCustomSeconds(Number.NaN), 45 * 60);
  assert.equal(phaseSeconds('custom', settings, 1), 5);
});
