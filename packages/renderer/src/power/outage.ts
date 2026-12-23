/** A brownout: the block that has no power, and where in it the lights are out just now (SPEC.md §4). */
import { project } from '../camera';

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
   * (storm/cuts.ts). `tended`: they are at it, by a lamp of their own.
   */
  fault?: { at: LngLat; since: number; tended?: boolean };
};

export const OUTAGE = {
  /** The dark is over the whole block this soon, ms. */
  darkMs: 350,
  /** How fast the light comes back through it, m/s. */
  back: 45,
} as const;

/** The block's order at a place, 0 outside it. */
export function orderAt({ west, north, step, size, order }: Block, at: LngLat): number {
  const [x, y] = project(at[0], at[1], 0);
  const [col, row] = [Math.floor((x - west) / step), Math.floor((y - north) / step)];
  return col < 0 || row < 0 || col >= size || row >= size ? 0 : order[row * size + col]!;
}

/** How long it takes the light to come back to a place of that order, ms. */
export const backAfter = ({ far }: Block, order: number) =>
  ((order / 255) * far * 1000) / OUTAGE.back;

/** Whether a place of that order is without power at `now`. */
export function outNow({ block, since, back }: Outage, order: number, now: number): boolean {
  if (!order) return false;
  if (now < since + (order / 255) * OUTAGE.darkMs) return false;
  return back === undefined || now < back + backAfter(block, order);
}
export const outAt = (outage: Outage, at: LngLat, now: number) =>
  outNow(outage, orderAt(outage.block, at), now);
