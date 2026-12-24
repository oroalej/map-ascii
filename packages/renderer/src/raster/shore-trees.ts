/**
 * The crowns and bushes by water and away from the town, where fireflies gather after dark
 * (touch/fireflies.ts): the layout the tile worker writes and that reads. A record each, for the trees
 * of the tile itself, for places along the edges of its woods and for those along its banks: x and y
 * (tile units), how far the crown reaches (m), and how far east and south of it the nearest water is
 * (m).
 */
import { insidePolygon, type TilePoint } from './tile-space';
import type { TreeRecord } from './tree-records';

export const SHORE_STRIDE = 5;
/** So far from its rim to a bank a crown still is by the water, m. */
export const SHORE_M = 25;
/** The crowns of a wood's edge: how far apart, how far in from its outline and how large, m. */
const EDGE = { apart: 9, inset: 3.5, radius: 4 } as const;
/** The bushes along a bank, where no map has a tree: the same, from the water. */
const BANK = { apart: 24, inset: 3, radius: 3.5 } as const;

/** Too much goes on around a tree with more houses than this so near to it, or a street, m. */
const QUIET = { houses: 5, within: 60, street: 25, house: 12 } as const;

export type Shore = {
  /** What is water, by its outline or down its middle, and half its width there, m. */
  line: readonly TilePoint[];
  half: number;
  /** For a stretch of water, not a line: all of its outlines. */
  area?: readonly (readonly TilePoint[])[];
};

/** From `p` to the nearest place of a line, tile units. */
function toLine(p: TilePoint, line: readonly TilePoint[]): [number, number] {
  let [most, east, south] = [Infinity, 0, 0];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const on = Math.min(1, Math.max(0, t));
    const [x, y] = [a.x + dx * on - p.x, a.y + dy * on - p.y];
    const far = x * x + y * y;
    if (far < most) [most, east, south] = [far, x, y];
  }
  return [east, south];
}

/** Places on dry land along the banks. */
function* alongBanks(shores: readonly Shore[], unitMeters: number) {
  const areas = shores.flatMap(({ area }) => (area ? [area] : []));
  const wet = (p: TilePoint) => areas.some((area) => insidePolygon(area, p));
  for (const { line, half } of shores)
    for (const p of along([line], BANK.apart / unitMeters, (BANK.inset + half) / unitMeters, wet))
      yield p;
}

/** The box round a line, `more` wider on every side. */
function around(line: readonly TilePoint[], more: number) {
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of line) {
    west = Math.min(west, x - more);
    east = Math.max(east, x + more);
    north = Math.min(north, y - more);
    south = Math.max(south, y + more);
  }
  return ({ x, y }: TilePoint) => x >= west && x <= east && y >= north && y <= south;
}

/** Places so far apart along lines, so far to the one side of them or the other that isn't `out`. */
function* along(
  lines: readonly (readonly TilePoint[])[],
  apart: number,
  inset: number,
  out: (p: TilePoint) => boolean,
) {
  for (const line of lines) {
    let next = apart / 2;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!];
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      const [dx, dy] = [(b.x - a.x) / (long || 1), (b.y - a.y) / (long || 1)];
      for (; next < long; next += apart)
        for (const side of [inset, -inset]) {
          const p = { x: a.x + dx * next - dy * side, y: a.y + dy * next + dx * side };
          if (out(p)) continue;
          yield p;
          break;
        }
      next -= long;
    }
  }
}

/**
 * Whether it is quiet at a place: few houses around it, by their middles, none right beside it, and no
 * street with traffic near. A tile knows nothing of the houses past its own edge, and takes it that it goes on there as
 * on this side of it.
 */
export function quietPlaces(
  houses: readonly TilePoint[],
  streets: readonly (readonly TilePoint[])[],
  unitMeters: number,
  extent: number,
): (p: TilePoint) => boolean {
  const [within, street] = [QUIET.within / unitMeters, QUIET.street / unitMeters];
  const ways = streets.map((line) => ({ line, holds: around(line, street) }));
  const beside = QUIET.house / unitMeters;
  const known = (v: number) => Math.min(extent, v + within) - Math.max(0, v - within);
  return (p) => {
    const far = houses.map(({ x, y }) => Math.hypot(x - p.x, y - p.y)).filter((d) => d < within);
    const share = (known(p.x) * known(p.y)) / (2 * within) ** 2;
    return (
      far.length <= QUIET.houses * share &&
      far.every((d) => d >= beside) &&
      !ways.some(({ line, holds }) => holds(p) && Math.hypot(...toLine(p, line)) < street)
    );
  };
}

/** `extent`: a tile has the trees within it, and its neighbors have the others. */
export function shoreTrees(
  trees: readonly TreeRecord[],
  woods: readonly (readonly (readonly TilePoint[])[])[],
  shores: readonly Shore[],
  quiet: (p: TilePoint) => boolean,
  unitMeters: number,
  extent: number,
): Float32Array | undefined {
  if (!shores.length) return undefined;
  const near = shores.map(({ line, half }) => ({
    line,
    half,
    // The pipeline keeps a crown within 60 m across.
    holds: around(line, (SHORE_M + half + 30) / unitMeters),
  }));
  const out: number[] = [];
  const add = (p: TilePoint, radius: number) => {
    if (p.x < 0 || p.y < 0 || p.x >= extent || p.y >= extent) return;
    let [most, east, south] = [SHORE_M + radius, NaN, 0];
    for (const { line, half, holds } of near) {
      if (!holds(p)) continue;
      const [x, y] = toLine(p, line).map((units) => units * unitMeters) as [number, number];
      const long = Math.hypot(x, y);
      const far = Math.max(0, long - half);
      if (far > most) continue;
      const share = far / (long || 1);
      [most, east, south] = [far, x * share, y * share];
    }
    if (!Number.isNaN(east) && quiet(p)) out.push(p.x, p.y, radius, east, south);
  };
  for (const [x, y, radius] of trees) add({ x, y }, radius * unitMeters);
  for (const wood of woods)
    for (const p of along(
      wood,
      EDGE.apart / unitMeters,
      EDGE.inset / unitMeters,
      (at) => !insidePolygon(wood, at),
    ))
      add(p, EDGE.radius);
  for (const p of alongBanks(shores, unitMeters)) add(p, BANK.radius);
  return out.length ? Float32Array.from(out) : undefined;
}
