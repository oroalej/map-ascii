import type { TiltChoice } from '@atlas/renderer';
import { create } from 'zustand';

/** How far buildings lean away from the middle of the screen, in percent (SPEC.md §3 "Tilt"). */
export const TILT = { off: 0, on: 15 } as const satisfies Record<string, TiltChoice>;
/** What a link or this browser says of the tilt. 30% was a choice once, and is on. */
export const tiltFrom = (said: string | null): TiltChoice | undefined =>
  said === '0' ? TILT.off : said === '15' || said === '30' ? TILT.on : undefined;
export const useTiltStore = create<{ choice: TiltChoice }>()(() => ({ choice: TILT.off }));
const KEY = 'atlas.tilt';
export function loadTiltPref(): TiltChoice {
  try {
    return tiltFrom(window.localStorage.getItem(KEY)) ?? TILT.off;
  } catch {
    return TILT.off;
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
