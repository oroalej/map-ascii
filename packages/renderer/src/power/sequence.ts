/**
 * How the light comes back to a block after a brownout, or to a neighborhood after a storm's (SPEC.md §4 "Brownout"): to one
 * house after another, outward from where it began, each with a flicker or two before it holds. The
 * lamps and the open street follow once the houses round them have light. Worked out once for each.
 *
 * Nothing gets brighter more than twice in a second: a house and its yard flicker on their own, and
 * all the rest comes on for good, at ticks that are far enough from each other and from the houses.
 */
import { TILE_SIZE } from '../camera';
import { areasOf } from '../life/areas';
import type { LifeGeometry } from '../life/geometry';
import { placeSeed } from '../life/lights';
import { boundsOf } from '../life/occupancy';
import { EXTENT, insidePolygon } from '../raster/tile-space';
import type { TileId } from '../tiles';
import type { Block } from './outage';

export type BuiltTile = {
  tile: TileId;
  life: Pick<LifeGeometry, 'areas' | 'packedAreas'>;
};

export const SEQUENCE = {
  /**
   * So long after one house comes the next, ms, or sooner where there are many: the last one after
   * `most`, but no sooner than `least`, unless even so the last one took `longest`.
   */
  apart: 140,
  most: 5000,
  least: 15,
  longest: 9000,
  /** After a storm the first of them waits so long, ms: the crew's own light and the last arcs lit the ground just before. */
  rests: 1000,
  /** The ground within so many cells of a house goes with it. */
  yard: 2,
  /** A lamp waits for the houses within so many cells: farther than its light reaches, and their yards. */
  round: 7,
  /** The street comes on at every so many ms, and so long after the last of those houses at the least. */
  tick: 600,
  later: 460,
  /** Where no house is near it does as fast as this, m/s. */
  open: 45,
} as const;
/** After a house first has light, when that goes out and comes back, ms, for one flicker and for two. */
export const FLICKERS = [
  [140, 560],
  [100, 560, 680, 1120],
] as const;

export type Sequence = {
  /** For each cell of the block, how long after the power is back its house first has light, ms; `street` for one of none. */
  first: Uint16Array;
  /** Which of `FLICKERS` its house has, from 1 on; 0 for one of none. */
  flickers: Uint8Array;
  /** When each has its lamps for good, and all else that shines there, ticks. */
  street: Uint8Array;
  /** When all of it has light, ms. */
  takes: number;
};

/** Which building each cell is in, from 1 on, for those in the block, 0 for none; and how many there are. */
function housesOn({ west, north, step, size, order }: Block, tiles: readonly BuiltTile[]) {
  const of = new Uint16Array(size * size);
  /** From which tile each is: one that lies in two is one. */
  const from = [-1];
  tiles.forEach(({ tile, life }, nth) => {
    const across = TILE_SIZE / 2 ** tile.z;
    const [left, top] = [tile.x * across - west, tile.y * across - north];
    if (left > size * step || top > size * step || left + across < 0 || top + across < 0) return;
    const per = across / EXTENT / step;
    for (const { kind, rings, water, seating } of areasOf(life) ?? []) {
      if (kind !== 'blocked' || water || seating || !rings[0]?.length) continue;
      const box = boundsOf(rings[0]);
      const [c0, r0, c1, r1] = box.map((v, i) => Math.floor((i % 2 ? top : left) / step + v * per)) as [number, number, number, number]; // prettier-ignore
      if (c1 < 0 || r1 < 0 || c0 >= size || r0 >= size) continue;
      const cells: number[] = [];
      let id = 0;
      const take = (col: number, row: number) => {
        const cell = row * size + col;
        if (!order[cell]) return;
        if (!of[cell]) cells.push(cell);
        else if (from[of[cell]] !== nth) id = of[cell]!;
      };
      const p = { x: 0, y: 0 };
      for (let row = Math.max(0, r0); row <= Math.min(size - 1, r1); row++)
        for (let col = Math.max(0, c0); col <= Math.min(size - 1, c1); col++) {
          p.x = (col + 0.5 - left / step) / per;
          p.y = (row + 0.5 - top / step) / per;
          if (insidePolygon(rings, p)) take(col, row);
        }
      // A small one may lie between the middles of its cells.
      const [col, row] = [(c0 + c1) >> 1, (r0 + r1) >> 1];
      if (!cells.length && !id && col >= 0 && row >= 0 && col < size && row < size) take(col, row);
      if (!cells.length) continue;
      if (!id) id = from.push(nth) - 1;
      for (const cell of cells) of[cell] = id;
    }
  });
  return { of, count: from.length - 1 };
}

/** Spreads what `values` has from cell to cell over those of the block that have none, so many times at most. */
function spread(values: Uint16Array, { order, size }: Block, times = Infinity) {
  let last: number[] = [];
  values.forEach((value, cell) => {
    if (value) last.push(cell);
  });
  for (let i = 0; i < times && last.length; i++) {
    const next: number[] = [];
    for (const cell of last)
      for (const to of [cell + 1, cell - 1, cell + size, cell - size])
        if (order[to] && !values[to]) {
          values[to] = values[cell]!;
          next.push(to);
        }
    last = next;
  }
}

/** The most that `values` has within so many cells across and down of each. */
function mostRound(values: Uint16Array, size: number, reach: number) {
  const along = (from: Uint16Array, by: number, across: number) => {
    const out = new Uint16Array(from.length);
    for (let i = 0; i < size; i++)
      for (let j = 0; j < size; j++) {
        let most = 0;
        for (let k = Math.max(0, j - reach); k <= Math.min(size - 1, j + reach); k++)
          most = Math.max(most, from[i * across + k * by]!);
        out[i * across + j * by] = most;
      }
    return out;
  };
  return along(along(values, 1, size), size, 1);
}

export function sequenceOf(block: Block, tiles: readonly BuiltTile[]): Sequence {
  const { order, size, far, steps } = block;
  const { apart, most, least, longest, yard, round, tick, later, open } = SEQUENCE;
  const rests = steps ? SEQUENCE.rests : 0;
  const { of, count } = housesOn(block, tiles);

  // The nearest first, by the way through the block; in a neighborhood one block after another, and each by how far its houses are from the middle.
  const nearest = new Float64Array(count + 1).fill(Infinity);
  of.forEach((house, cell) => {
    if (!house) return;
    const off = Math.hypot((cell % size) - size / 2, Math.floor(cell / size) - size / 2);
    nearest[house] = Math.min(nearest[house]!, order[cell]! + off / size);
  });
  const turns = Array.from({ length: count }, (_, i) => i + 1).sort(
    (a, b) => nearest[a]! - nearest[b]! || a - b,
  );
  const gap = Math.min(apart, Math.max(least, most / (count || 1)), longest / (count || 1));
  const starts = new Uint16Array(count + 1);
  const flicks = new Uint8Array(count + 1);
  turns.forEach((house, turn) => {
    starts[house] = rests + Math.round(turn * gap);
    flicks[house] = 1 + (placeSeed(house, turn) % FLICKERS.length);
  });

  spread(of, block, yard);
  const holds = Uint16Array.from(of, (house) => house && starts[house]! + FLICKERS[flicks[house]! - 1]!.at(-1)!); // prettier-ignore
  const last = mostRound(holds, size, round);
  if (count) spread(last, block);
  const street = new Uint8Array(size * size);
  const first = new Uint16Array(size * size);
  const flickers = new Uint8Array(size * size);
  let takes = 0;
  order.forEach((way, cell) => {
    if (!way) return;
    const after = last[cell] ? last[cell] + later : rests + ((way / 255) * far * 1000) / open;
    street[cell] = Math.ceil(after / tick);
    const house = of[cell]!;
    first[cell] = house ? starts[house]! : street[cell] * tick;
    flickers[cell] = house && flicks[house]!;
    takes = Math.max(takes, street[cell] * tick, holds[cell]!);
  });
  return { first, flickers, street, takes };
}

/** Whether a cell of the block is still dark, or dark again, so many ms after the power is back. */
export function flickersOut({ first, flickers }: Sequence, cell: number, ms: number): boolean {
  const since = ms - first[cell]!;
  if (since < 0) return true;
  const turns = flickers[cell] ? FLICKERS[flickers[cell] - 1]! : [];
  let dark = false;
  for (const at of turns) if (since >= at) dark = !dark;
  return dark;
}
/** When a cell has light for good, ms, and its lamps. */
export const holdsAfter = ({ street }: Sequence, cell: number) => street[cell]! * SEQUENCE.tick;
/** When no lamp comes on any more whose light reaches the cell, ms. */
export function settlesAfter({ street }: Sequence, { size }: Block, cell: number): number {
  const { round, tick } = SEQUENCE;
  const [col, row] = [cell % size, Math.floor(cell / size)];
  let most = 0;
  for (let r = Math.max(0, row - round); r <= Math.min(size - 1, row + round); r++)
    for (let c = Math.max(0, col - round); c <= Math.min(size - 1, col + round); c++)
      most = Math.max(most, street[r * size + c]!);
  return most * tick;
}
