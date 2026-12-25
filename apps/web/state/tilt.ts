import type { TiltChoice } from '@atlas/renderer';
import { create } from 'zustand';

/** How far buildings lean away from the middle of the screen, in percent (SPEC.md §3 "Tilt"). */
export const TILT_CHOICES: readonly TiltChoice[] = [0, 15, 30];
export const useTiltStore = create<{ choice: TiltChoice }>()(() => ({ choice: 0 }));
const KEY = 'atlas.tilt';
export function loadTiltPref(): TiltChoice {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '0');
    return TILT_CHOICES.includes(saved as TiltChoice) ? (saved as TiltChoice) : 0;
  } catch {
    return 0;
  }
}
export function saveTiltPref(choice: TiltChoice) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(choice));
  } catch {
    /* The choice still applies when storage is blocked. */
  }
}
/** The visitor's own choice, which this browser remembers. A link's tilt isn't theirs. */
export function chooseTilt(choice: TiltChoice) {
  useTiltStore.setState({ choice });
  saveTiltPref(choice);
}
