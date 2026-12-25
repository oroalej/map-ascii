/**
 * How smoke and dust stand over a map that leans (tilt.ts, SPEC.md §3 "Tilt"): they climb fast at
 * first and ever slower, lean over where the wind is stronger, spread out where they stop, and are
 * seen as far from the middle of the screen as they are high. On a flat map nobody asks for any of it.
 */
import type { Meters } from '../life/sky';
import { clamp } from '../math';
import { aloftOf, growthAt, TILT, type Tilt } from '../tilt';

export type Climb = {
  /** How high it comes, m, and how soon most of that is behind it, s. */
  top: number;
  soon: number;
};
/** How high something is `seconds` after it left, m. */
export const climbed = ({ top, soon }: Climb, seconds: number) =>
  top * (1 - Math.exp(-seconds / soon));

/** The wind by the ground, and high up, beside that which the flat map has; and from how high on, m. */
const WIND = { low: 0.25, high: 0.95, from: 22 } as const;
export const windAt = (up: number) =>
  WIND.low + (WIND.high - WIND.low) * Math.sqrt(clamp(up / WIND.from));

/** How much wider it gets as it comes to a stop under the warm air: nothing on its way up. */
export const spreadAt = ({ top }: Climb, up: number) => 1 + 0.7 * clamp(up / top) ** 3;

/** How what is over one place on the ground is seen, counted from where that is seen itself. */
export type Lean = {
  /** That place, m east and south of the middle of the screen. */
  from: Meters;
  /** How many times larger, and farther from the middle, it is so many m up than at that place. */
  larger: (up: number) => number;
};
/** `high`: how high that place is over the ground, m, as on a roof. */
export function leanAt(tilt: Tilt, from: Meters, high = 0): Lean {
  const base = growthAt(tilt, aloftOf(high));
  return { from, larger: (up) => growthAt(tilt, Math.min(aloftOf(high + up), MOST / tilt.each)) / base }; // prettier-ignore
}
/** A little less than what the tilt itself stops at, or the top of a column would fold up on the way. */
const MOST = TILT.most - 0.1;

/** Something `up` m over a place x, y as the lean shows it. */
export function seenFrom<Of extends { x: number; y: number; size: number }>(
  { from, larger }: Lean,
  one: Of,
  up: number,
): Of {
  const by = larger(up);
  return { ...one, x: (from[0] + one.x) * by - from[0], y: (from[1] + one.y) * by - from[1], size: one.size * by }; // prettier-ignore
}
