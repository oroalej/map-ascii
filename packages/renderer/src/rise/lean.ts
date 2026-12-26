/**
 * How smoke and dust stand over a map that leans (tilt.ts, SPEC.md §3 "Tilt"): they climb fast at
 * first and ever slower, lean over where the wind is stronger, spread out where they stop, and are
 * seen as far from the middle of the screen as they are high. On a flat map only straw smoke asks how it spreads.
 */
import type { Meters } from '../life/sky';
import { clamp } from '../math';
import { aloftOf, raisedOf, TILT, type Tilt } from '../tilt';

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
  /** How many times farther from the middle that place itself is seen than where it is on the ground: 1, but on a roof. */
  out: number;
};
/** Up to `from` it is seen as it is, and from there on ever less so, by at most so much more of the way. */
const KNEE = { from: 0.35, most: 0.55, least: 0.15 } as const;
/** `high`: how high that place is over the ground, m, as on a roof. */
export function leanAt({ each }: Tilt, from: Meters, high = 0): Lean {
  // Of the way out from the middle that something is seen at, this much is its height (tilt.ts `liftOf`).
  const base = Math.min(TILT.most, each * raisedOf(high));
  const knee = Math.max(KNEE.from, base);
  const room = Math.max(KNEE.least, KNEE.most - knee);
  const larger = (up: number) => {
    const share = base + each * (aloftOf(high + up) - aloftOf(high));
    const seen = share <= knee ? share : knee + room * (1 - Math.exp((knee - share) / room));
    return (1 - base) / (1 - seen);
  };
  return { from, larger, out: 1 / (1 - base) };
}

/** Something `up` m over a place x, y as the lean shows it. */
export function seenFrom<Of extends { x: number; y: number; size: number }>(
  { from, larger, out }: Lean,
  one: Of,
  up: number,
): Of {
  const by = larger(up);
  return { ...one, x: ((from[0] + one.x) * by - from[0]) * out, y: ((from[1] + one.y) * by - from[1]) * out, size: one.size * by }; // prettier-ignore
}
