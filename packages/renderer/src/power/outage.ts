/** A brownout: the ground that has no power, and where in it the lights are out just now (SPEC.md §4). */
import { project } from '../camera';
import { suppliedAt, type Generator } from './generators';
import type { Beacon } from './beacon';

type LngLat = readonly [number, number];

/** The ground between streets round a lamp, as a square grid of cells. */
export type Block = {
  /** Its west and north edge and a cell's side, in Mercator pixels at zoom 0 (`project`). */
  west: number;
  north: number;
  step: number;
  size: number;
  /** size², row by row: 0 outside, and 1-255 by how far it is from the lamp, on the way through the block. */
  order: Uint8Array;
  /** Meters from the lamp at 255. */
  far: number;
  /** Of a whole neighborhood (area.ts): its blocks go one after another, in at most so many steps from 1 to 255. */
  steps?: number;
};
export type Outage = {
  /** New for every one. */
  id: number;
  /** The lamp it began at. */
  lamp: LngLat;
  block: Block;
  /** When it began, and when the power began to come back, ms on `performance.now()`. */
  since: number;
  back?: number;
  /**
   * Where a storm brought down its line, and when: it is dark until somebody has mended that
   * (storm/cuts.ts). `tended`: they are at it, by a lamp of their own. `wire`: how it lies in the
   * street (storm/wire.ts), and `burst`: the last arcs that leapt there.
   */
  fault?: { at: LngLat; since: number; tended?: boolean; wire?: FallenWire; burst?: Burst };
  /** The buildings in the block that make their own light until the power is back. */
  generators?: readonly Generator[];
  /** What turns on the roof of the crew's truck, and lights the street round it (storm/crew.ts). */
  beacon?: Beacon | undefined;
};

/**
 * A line that is down, m east and south of its pole: which way it lies along its street, as a unit
 * vector, and the middle of that from beside the pole on, a point every meter; how long it is, and how
 * far the middle of the street is from the pole.
 */
export type FallenWire = { toward: LngLat; way: readonly LngLat[]; length: number; street: number };

/** Arcs that leap where a line is down (storm/sparks.ts `burstOf`), one burst after another. */
export type Burst = {
  /** Which one it is, from 1 on, and when it began, ms. */
  count: number;
  since: number;
  kind: 'strike' | 'run' | 'shower';
  /** Where it is, at the pole or the loose end of the wire or both, and when it lights the ground there and no more, ms after it began. */
  at: readonly LngLat[];
  lit: readonly number[];
  /** How large it is, 0-1, its arcs and its light. */
  size: number;
  /** How far off its way the wire lay before it, m at its end, and from then on. */
  was: number;
  sway: number;
};
/** How often the light of a burst has gone on and off by now. */
export const turnsIn = ({ lit, since }: Burst, now: number) =>
  lit.filter((at) => now >= since + at).length;
/** It dies down from the moment it strikes, in so many steps, one every so many ms: that dims a place, and never lights one up again. */
const DIES = { shares: [1, 0.86, 0.72], every: 80 } as const;
/** In which of them its light is, if it is on; and how bright that is, 0-1. */
export function diedIn(burst: Burst, now: number) {
  const since = now - burst.since - burst.lit[turnsIn(burst, now) - 1]!;
  return Math.min(DIES.shares.length - 1, Math.floor(since / DIES.every));
}
export const glareOf = (burst: Burst, now: number) =>
  turnsIn(burst, now) % 2 ? burst.size * DIES.shares[diedIn(burst, now)]! : 0;

export const OUTAGE = {
  /** The dark is over the whole block this soon, ms. */
  darkMs: 350,
  /** How fast the light comes back through it, m/s. */
  back: 45,
  /**
   * And in a neighborhood how long after the blocks before them the next go dark, ms, and have light
   * again: any sooner, a place between three of them would get brighter three times in a second.
   */
  steps: { dark: 180, back: 600 },
} as const;

/** The block's order at a place, 0 outside it. */
export function orderAt({ west, north, step, size, order }: Block, at: LngLat): number {
  const [x, y] = project(at[0], at[1], 0);
  const [col, row] = [Math.floor((x - west) / step), Math.floor((y - north) / step)];
  return col < 0 || row < 0 || col >= size || row >= size ? 0 : order[row * size + col]!;
}

/** The order of the ground in the block that is nearest to a place, at most so many `cells` from it, 0 where there is none. */
export function orderNear(block: Block, at: LngLat, cells: number): number {
  const { west, north, step, size, order } = block;
  const [x, y] = project(at[0], at[1], 0);
  const [col, row] = [Math.floor((x - west) / step), Math.floor((y - north) / step)];
  const reach = Math.floor(cells);
  let least = cells,
    nearest = 0;
  for (let r = Math.max(0, row - reach); r <= Math.min(size - 1, row + reach); r++)
    for (let c = Math.max(0, col - reach); c <= Math.min(size - 1, col + reach); c++) {
      const away = Math.hypot(c - col, r - row);
      if (away > least || (nearest && away === least) || !order[r * size + c]) continue;
      least = away;
      nearest = order[r * size + c]!;
    }
  return nearest;
}

/** In which of its steps a place of that order is, from 0. */
const stepOf = (steps: number, order: number) => Math.round(((order - 1) / 254) * (steps - 1));
/** How long it takes the dark to get to a place of that order, ms. */
export const darkAfter = ({ steps }: Block, order: number) =>
  steps ? stepOf(steps, order) * OUTAGE.steps.dark : (order / 255) * OUTAGE.darkMs;
/** And how long the light to come back to it. */
export const backAfter = ({ far, steps }: Block, order: number) =>
  steps ? stepOf(steps, order) * OUTAGE.steps.back : ((order / 255) * far * 1000) / OUTAGE.back;

/** Whether a place of that order is without power at `now`. */
export function outNow({ block, since, back }: Outage, order: number, now: number): boolean {
  if (!order) return false;
  if (now < since + darkAfter(block, order)) return false;
  return back === undefined || now < back + backAfter(block, order);
}
/** The same of a place, where there may be a generator. */
export const outAt = (outage: Outage, at: LngLat, now: number) =>
  outNow(outage, orderAt(outage.block, at), now) && !suppliedAt(outage, at, now);
