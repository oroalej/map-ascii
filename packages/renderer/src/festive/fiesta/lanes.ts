/** Where a carnival leaves room to walk, and the ways people take through it. */
import { offsetUtility } from '@atlas/shared';
import { cellHash } from '../../glyphs/select';
import type { LngLat } from '../types';

/** Something that stands on the ground: how far it reaches from its middle, and how it is turned. */
export type Stand = {
  key: string;
  style: string;
  at: LngLat;
  half: readonly [number, number];
  /** Degrees counterclockwise from east. */
  angle: number;
  seed: number;
};
/** Meters to the right of something's middle and down from it, the way it is turned. */
type Spot = readonly [u: number, v: number];

const UNIT = 111_319.49;
/** Where a place is on something's own ground. */
export function groundOf({ at, angle }: Stand, [lng, lat]: LngLat): Spot {
  const east = (lng - at[0]) * UNIT * Math.cos((at[1] * Math.PI) / 180),
    south = (at[1] - lat) * UNIT;
  const turn = (-angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return [east * cos + south * sin, south * cos - east * sin];
}
/** And the other way round. */
export function placeOf({ at, angle }: Stand, [u, v]: Spot): LngLat {
  const turn = (-angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return offsetUtility([at[0], at[1]], u * cos - v * sin, -(u * sin + v * cos));
}
/** Whether a place is on it, or within `spare` m of it. */
export function isOn(stand: Stand, at: LngLat, spare = 0) {
  const [u, v] = groundOf(stand, at);
  const [wide, tall] = stand.half;
  if (ROUND.has(stand.style)) return Math.hypot(u, v) <= wide + spare;
  return Math.abs(u) <= wide + spare && Math.abs(v) <= tall + spare;
}
export const ROUND: ReadonlySet<string> = new Set(['carousel', 'swings', 'octopus']);

/** How far one keeps from a ride, m, and how finely the ground is looked at. */
const SPARE = 0.9,
  EACH = 1.5;
export type Lanes = {
  isFree: (at: LngLat) => boolean;
  /** Ways that lead back to where they begin. */
  loops: LngLat[][];
};

/** `count` ways round a lot past what stands on it. */
export function lanesOf(lot: Stand, stands: readonly Stand[], count: number): Lanes {
  const [wide, tall] = lot.half;
  const isFree = (at: LngLat) =>
    isOn(lot, at, -SPARE) && !stands.some((stand) => isOn(stand, at, SPARE));
  const cols = Math.floor((2 * wide) / EACH),
    rows = Math.floor((2 * tall) / EACH);
  const spotOf = (cell: number): Spot => [
    ((cell % cols) + 0.5) * EACH - wide,
    (Math.floor(cell / cols) + 0.5) * EACH - tall,
  ];
  const open = Array.from({ length: cols * rows }, (_, i) => isFree(placeOf(lot, spotOf(i))));
  const flood = (from: number) => {
    const back = new Int32Array(open.length).fill(-1);
    back[from] = from;
    const next = [from];
    for (const at of next)
      for (const [step, ok] of [
        [1, at % cols < cols - 1],
        [-1, at % cols > 0],
        [cols, at + cols < open.length],
        [-cols, at >= cols],
      ] as const)
        if (ok && open[at + step] && back[at + step]! < 0) {
          back[at + step] = at;
          next.push(at + step);
        }
    return { back, all: next };
  };
  // Of the open ground, the part that is all one.
  let ground: number[] = [];
  for (let i = 0; i < open.length && ground.length < open.length / 5; i += 7)
    if (open[i]) {
      const { all } = flood(i);
      if (all.length > ground.length) ground = all;
    }
  if (ground.length < 9) return { isFree, loops: [] };

  const sees = (a: Spot, b: Spot) => {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (EACH / 2)) || 1;
    for (let i = 1; i < steps; i++) {
      const at: Spot = [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps];
      const [col, row] = [Math.floor((at[0] + wide) / EACH), Math.floor((at[1] + tall) / EACH)];
      if (!open[row * cols + col]) return false;
    }
    return true;
  };
  const loops: LngLat[][] = [];
  for (let n = 0; n < count; n++) {
    const stops = [0, 1, 2].map((k) => ground[cellHash(n * 3 + k, lot.seed) % ground.length]!);
    const cells = stops.flatMap((from, k) => {
      const { back } = flood(stops[(k + 1) % 3]!);
      const way = [];
      for (let at = from; back[at] !== at; at = back[at]!) way.push(at);
      return way;
    });
    if (cells.length < 6) continue;
    const spots = cells.map(spotOf);
    spots.push(spots[0]!);
    // Straight on as far as one sees the ground free.
    const way = [spots[0]!];
    for (let i = 0; i < spots.length - 1;) {
      let to = Math.min(i + 14, spots.length - 1);
      while (to > i + 1 && !sees(spots[i]!, spots[to]!)) to--;
      way.push(spots[to]!);
      i = to;
    }
    loops.push(way.map((spot) => placeOf(lot, spot)));
  }
  return { isFree, loops };
}

/**
 * Where people come up to something: the way out from it that is free the longest, and the places in
 * line there, from it outward.
 */
export function lineAt(stand: Stand, { isFree }: Lanes, most: number) {
  let best: { out: Spot; at: LngLat[] } = { out: [1, 0], at: [] };
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const out: Spot = [Math.cos(a), Math.sin(a)];
    const [wide, tall] = stand.half;
    const edge = ROUND.has(stand.style)
      ? wide
      : Math.min(wide / (Math.abs(out[0]) || 1e-6), tall / (Math.abs(out[1]) || 1e-6));
    const at: LngLat[] = [];
    for (let k = 0; k < most; k++) {
      const far = edge + SPARE + 0.4 + k * 1.1;
      const place = placeOf(stand, [out[0] * far, out[1] * far]);
      if (!isFree(place)) break;
      at.push(place);
    }
    if (at.length > best.at.length) best = { out, at };
  }
  return best;
}
