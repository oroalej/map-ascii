/**
 * Where a small boat stops to fish (wildlife/fishers.ts): a lattice over the whole world, in each cell
 * of it one place on a river at most, always the same one. It lies off a bank, out of the way of
 * whoever goes down the middle.
 */
import { localMetricProjection } from '@atlas/shared';
import { project, unproject } from '../camera';
import { cellHash } from '../glyphs/select';
import { sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import { between } from '../touch/ink';
import type { Rivers } from './river';
import type { LngLat } from './scene';
import type { Shore } from './shore';

export const SPOTS = {
  /** A px of the map at this zoom is a cell of the lattice, about 148 m a side in the tropics. */
  zoom: 9,
  /** How many places in its cell one is looked for from, and how far away the river may be, m. */
  tries: 6,
  far: 110,
  /** How far off the bank it is, m, and how close to it in narrow water. */
  off: [5, 10],
  close: 4.5,
  /** From how wide the water is, m, and how far it is from the river's middle line at least. */
  wide: 14,
  middle: 2.5,
  /** How far from a bridge at least, and how far the water goes on ahead and behind, m. */
  bridge: 16,
  long: 5,
  /** The furthest bank there is, m: a river wider than that has none on the other side. */
  bank: 90,
  /** How far apart the places on the way along a bank are, m. */
  step: 3,
} as const;

export type Spot = {
  /** Its cell of the lattice. */
  key: number;
  seed: number;
  at: LngLat;
  /** Which way the river flows there, radians from east to north. */
  way: number;
  /** Which bank it is off, as one goes with the river: 1 the right one, -1 the left one. */
  side: 1 | -1;
};

/** So many m east and north of a place. */
export const from = (at: LngLat, x: number, y: number): LngLat =>
  localMetricProjection([...at]).from([x, y]);

/** How the river goes by a place, as a step of one meter with it, and one towards the bank on a side. */
export function flowBy(rivers: Rivers, at: LngLat, side: number, far: number) {
  const flow = rivers.flowAt(at, far);
  if (!flow) return undefined;
  const [x, y] = [flow.east, -flow.south];
  return { along: [x, y], out: [y * side, -x * side], aside: flow.aside * side } as const;
}

/**
 * The place in a cell of the lattice, or `null` where there is none; undefined if that can't be told
 * before another tile is there. With another `salt` they are other places, for others than fishers.
 */
export function spotIn(
  col: number,
  row: number,
  rivers: Rivers,
  shore: Shore,
  salt = 0x3b9aca07,
): Spot | null | undefined {
  const seed = cellHash(col, row) ^ salt;
  let unknown = false;
  for (let i = 0; i < SPOTS.tries; i++) {
    const [x, y] = [col + sample(seed, i, 1), row + sample(seed, i, 2)];
    const start = unproject(x, y, SPOTS.zoom);
    const near = flowBy(rivers, start, 1, SPOTS.far);
    if (!near) continue;
    const middle = from(start, -near.out[0] * near.aside, -near.out[1] * near.aside);
    if (!sameCell(middle, col, row)) continue;
    const first = sample(seed, i, 3) < 0.5 ? 1 : -1;
    for (const side of first > 0 ? ([1, -1] as const) : ([-1, 1] as const)) {
      const flow = flowBy(rivers, middle, side, SPOTS.middle);
      const banks = flow && shore.reach(middle, flow.out, SPOTS.bank);
      if (!banks) break;
      const [other, bank] = banks;
      // The end of a tile is no bank.
      if (
        ![other, bank].every((to) => shore.knows(from(middle, flow.out[0] * to, flow.out[1] * to)))
      ) {
        unknown = true;
        break;
      }
      if (bank - other < SPOTS.wide) break;
      const out = bank - between(SPOTS.off, sample(seed, i, 4));
      const off = Math.max(out, SPOTS.middle);
      if (bank - off < SPOTS.close) continue;
      const at = from(middle, flow.out[0] * off, flow.out[1] * off);
      const along = shore.reach(at, flow.along, SPOTS.long);
      if (!along || along[1] - along[0] < 2 * SPOTS.long || shore.bridged(at, SPOTS.bridge))
        continue;
      const way = Math.atan2(flow.along[1], flow.along[0]);
      return { key: row * 2 ** 20 + col, seed, at, way, side };
    }
  }
  return unknown ? undefined : null;
}

/** The lattice as far as somebody knows it, who looks at so many cells of it in a frame. */
export class Lattice {
  private readonly cells = new Map<number, Spot | null | undefined>();

  constructor(
    private readonly rivers: Rivers,
    private readonly shore: Shore,
    private readonly atOnce: number,
    private readonly salt?: number,
  ) {}

  /** Looks at a few more cells: true once all of them in the view are known. */
  survey([west, south, east, north]: LngLatBounds): boolean {
    const [x0, y0] = project(west, north, SPOTS.zoom),
      [x1, y1] = project(east, south, SPOTS.zoom);
    if (this.cells.size > 400) this.cells.clear();
    let left = this.atOnce;
    for (let row = Math.floor(y0 - 0.2); row < y1 + 0.2; row++)
      for (let col = Math.floor(x0 - 0.2); col < x1 + 0.2; col++) {
        const key = row * 2 ** 20 + col;
        if (this.cells.has(key)) continue;
        if (!left--) return false;
        this.cells.set(key, spotIn(col, row, this.rivers, this.shore, this.salt));
      }
    return true;
  }
  /** Other tiles are there: where there was none before there may be a river now. */
  retry() {
    for (const [key, spot] of this.cells) if (!spot) this.cells.delete(key);
  }
  /** The places known, whether in the view or not. */
  get spots(): Spot[] {
    return [...this.cells.values()].filter((spot): spot is Spot => !!spot);
  }
  clear() {
    this.cells.clear();
  }
}
const sameCell = (at: LngLat, col: number, row: number) => {
  const [west, north] = unproject(col, row, SPOTS.zoom),
    [east, south] = unproject(col + 1, row + 1, SPOTS.zoom);
  return at[0] >= west && at[0] < east && at[1] <= north && at[1] > south;
};

/**
 * The way along the bank from a place in the water, down the river (`sense` 1) or up it, so many m or
 * as far as it goes: as far off the bank as it is there, and round whatever bends there are.
 */
export function bankWay(
  start: LngLat,
  side: 1 | -1,
  sense: 1 | -1,
  meters: number,
  rivers: Rivers,
  shore: Shore,
): LngLat[] {
  const way: LngLat[] = [];
  let at = start;
  let off: number | undefined;
  for (let gone = 0; gone <= meters; gone += SPOTS.step) {
    const flow = flowBy(rivers, at, side, SPOTS.bank);
    const banks = flow && shore.reach(at, flow.out, SPOTS.bank);
    if (!banks || !shore.knows(from(at, flow.out[0] * banks[1], flow.out[1] * banks[1]))) break;
    off ??= Math.min(SPOTS.off[1], Math.max(SPOTS.close, banks[1]));
    // Closer to the bank rather than out into the middle.
    const aside = Math.max(banks[1] - off, SPOTS.middle - flow.aside);
    if (banks[1] - aside < SPOTS.close - 1) break;
    const here = from(at, flow.out[0] * aside, flow.out[1] * aside);
    if (shore.bridged(here, SPOTS.bridge - 4)) break;
    way.push(here);
    const step = SPOTS.step * sense;
    at = from(here, flow.along[0] * step, flow.along[1] * step);
  }
  return way;
}

/** Whether a round so wide, m, would fall on the water all over, and under no bridge. */
export const fits = (at: LngLat, radius: number, shore: Shore): boolean =>
  !shore.bridged(at, radius + 2) &&
  Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4).every((turn) =>
    shore.wet(from(at, Math.cos(turn) * radius, Math.sin(turn) * radius)),
  );
