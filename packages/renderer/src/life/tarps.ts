/**
 * The tarps that vendors pull over their stalls in the rain (SPEC.md §4 "Market tarps"). One after
 * another down a street, a vendor hooks a sheet to the front of the stall and draws it back over the
 * goods and their own head; and some time after the last drops they shake it off and fold it away.
 */
import { sample } from './random';

export const TARP = {
  /** How long it takes to pull one out, and to fold it, s. */
  pull: 2.6,
  fold: 3.8,
  /** The first to fold theirs trusts the weather this long after the rain, s. */
  trust: 3,
  /** It goes down a street like a wave, so many m long, that takes so many s to come and to go. */
  wave: { length: 70, out: 9, back: 13 },
  /** And nobody is quite in time, s. */
  late: 1.4,
  /** From here on the goods and their vendor are under it. */
  covers: 0.6,
  /** How many of them have something to say about it. */
  talks: 0.34,
} as const;

/** A sheet is blue on one side and orange on the other, and so many have the blue one up. */
export const TARP_SIDES = { blue: 0x1c62ff, orange: 0xff6410, blueUp: 0.52 } as const;

export type Tarp = {
  /** How far out it is, 0-1. */
  open: number;
  /** Whether it is to be out, and how many seconds pass before this vendor does something about it. */
  out: boolean;
  wait: number;
};
/** What the map draws of it. */
export type TarpLook = { open: number; folds?: true };

/** When in the wave a place is, 0-1, `x` and `y` in m on the map: stalls that are neighbors follow each other. */
export function waveAt(x: number, y: number): number {
  const waves = (0.8 * x + y) / TARP.wave.length;
  return waves - Math.floor(waves);
}

/**
 * `dt` seconds later, where it rains on the stall (`wet`) or not; `turn` is its place in the wave, and
 * `own` a number of its own, both 0-1. Without a `was`, the map opens as it would be by then.
 */
export function stepTarp(
  was: Tarp | undefined,
  wet: boolean,
  dt: number,
  turn: number,
  own: number,
): Tarp {
  if (!was) return { open: Number(wet), out: wet, wait: 0 };
  const { pull, fold, trust, wave, late } = TARP;
  let { open, wait } = was;
  if (was.out !== wet)
    wait =
      // Whoever is still at it only has to turn round.
      open > 0 && open < 1 ? 0 : late * own + (wet ? wave.out * turn : trust + wave.back * turn);
  else wait = Math.max(0, wait - dt);
  if (!wait) open = wet ? Math.min(1, open + dt / pull) : Math.max(0, open - dt / fold);
  return { open, out: wet, wait };
}

/** Whether this step is the one in which a tarp starts to move, out or back. */
export const setsOff = (was: Tarp | undefined, now: Tarp): boolean =>
  !!was && was.open === Number(!now.out) && was.open !== now.open;

/** Whether its vendor says something about it. */
export const speaksUp = (rank: number, out: boolean): boolean =>
  sample(Math.floor(rank * 0xffff), 71, Number(out)) < TARP.talks;
