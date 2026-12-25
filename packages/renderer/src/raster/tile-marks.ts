/**
 * Where a tile has the small things the class buffer cannot tell apart, for the legend (in-view.ts):
 * the paint on its streets and the walks beside them, what furniture is drawn (`markVertex` in
 * shaders/drawings/streets.ts), and which walls have an awning or a row of plants.
 */
import { classId, Flags } from '../classes';
import { cellHash } from '../glyphs/select';
import type { TileGeometry } from './geometry';
import { ROAD_CODE, ROAD_STRIDE, RoadLine, RoadRank, RoadShape } from './road-records';
import { WALL_STRIDE } from './wall-records';

/** How wide a sidewalk is that nothing maps, m (shaders/drawings/streets.ts). */
export const WALK = 1.8;
/** An awning hangs over a street within so many steps, of so many m, of its wall (shaders/drawings/roofs.ts). */
export const AWNING = { steps: 4, step: 1.6 } as const;
/**
 * A row of plants comes up a meter from a wall at least so long, m, where so many of 256 dice fall,
 * and the ground is open that much farther out from its middle, m (shaders/drawings/trees.ts).
 */
export const HEDGE = { least: 4, share: 80, open: 1.6 } as const;

/** What each mark is, and its two ends in tile units. */
export const MARK_STRIDE = 5;
export const TileMark = {
  furniture: 0,
  crosswalk: RoadShape.crosswalk,
  stop: RoadShape.stop,
  arrow: RoadShape.arrow,
  /** Along the middle of a mapped sidewalk. */
  sidewalk: 6,
  /** Beside a street's kerb: a sidewalk is drawn there if nothing is mapped. */
  verge: 7,
  /** A shop's wall: an awning hangs from it if a street is before it. */
  awning: 8,
  /** A meter before a wall: a row of plants grows there if the ground is open. */
  hedge: 9,
  /** On the end of a crosswalk, which is drawn as sidewalk whether or not one is mapped there. */
  pad: 10,
  /** Across the street, on top of a speed hump (life/hump-sites.ts). */
  hump: 11,
  /** Down the middle of a dirt road. */
  dirt: 12,
  /** Down the middle of a bridge, and of a drive. */
  bridge: 13,
  drive: 14,
  /** From the front of an empty lot to its back. */
  lot: 15,
  /** Down the middle of a street of concrete. */
  concrete: 16,
} as const;
/** The variants of furniture that have a drawing: benches, fountains, stops and shelters. */
const DRAWN = new Set([1, 2, 4, 5, 6]);

/** The corners of a sidewalk's two triangles, from its first. */
const STRIP = [0, 1, 2, 0, 2, 3];

type Drawn = Pick<TileGeometry, 'roads' | 'walls'> & {
  points: Pick<TileGeometry['points'], 'positions' | 'meta'>;
  fills: Pick<TileGeometry['fills'], 'positions' | 'meta' | 'indices'>;
};

export function tileMarks({ roads, points, fills, walls }: Drawn): Float32Array | undefined {
  const out: number[] = [];
  const furniture = classId('furniture');
  for (let i = 0; i * 4 < points.meta.length; i++)
    if (points.meta[i * 4] === furniture && DRAWN.has(points.meta[i * 4 + 3]!)) {
      const [x, y] = [points.positions[i * 2]!, points.positions[i * 2 + 1]!];
      out.push(TileMark.furniture, x, y, x, y);
    }
  // A stretch of sidewalk has four corners, two at each end, in two triangles (raster/geometry.ts
  // `sideBand`). The pads at crossings are cut to any shape: a place on each of their triangles.
  const walk = classId('path');
  const { indices } = fills;
  for (let at = 0; at < indices.length; at += 3) {
    const i = indices[at]!;
    if (fills.meta[i * 4] !== walk || !(fills.meta[i * 4 + 2]! & Flags.sidewalk)) continue;
    if (!STRIP.every((corner, k) => indices[at + k] === i + corner)) {
      const [x, y] = [0, 1].map(
        (by) =>
          [0, 1, 2].reduce((sum, k) => sum + fills.positions[indices[at + k]! * 2 + by]!, 0) / 3,
      ) as [number, number];
      out.push(TileMark.pad, x, y, x, y);
      continue;
    }
    const [ax, ay, bx, by, cx, cy, dx, dy] = fills.positions.subarray(i * 2, i * 2 + 8);
    out.push(TileMark.sidewalk, (ax! + bx!) / 2, (ay! + by!) / 2, (cx! + dx!) / 2, (cy! + dy!) / 2); // prettier-ignore
    at += 3;
  }
  if (!roads) return out.length ? Float32Array.from(out) : undefined;

  const { records, bridges, concrete, drives, lots, unitMeters } = roads;
  for (const [kind, lines] of [
    [TileMark.bridge, bridges],
    [TileMark.drive, drives],
    [TileMark.lot, lots],
  ] as const)
    for (let at = 0; lines && at < lines.length; at += ROAD_STRIDE)
      out.push(kind, ...lines.subarray(at, at + 4));
  /** A line `from` and `to` m left of another at its ends, as that runs on the map. */
  const beside = (kind: number, [ax, ay, bx, by]: number[], from: number, to = from) => {
    const long = Math.hypot(bx! - ax!, by! - ay!) * unitMeters || 1;
    const [nx, ny] = [(by! - ay!) / long, (ax! - bx!) / long];
    out.push(kind, ax! + nx * from, ay! + ny * from, bx! + nx * to, by! + ny * to);
  };
  for (let at = 0; at < records.length; at += ROAD_STRIDE) {
    const [ax = 0, ay = 0, bx = 0, by = 0, half = 0, last = 0, code = 0] = records.subarray(at);
    const shape = code & 7;
    if (shape === RoadShape.arrow) out.push(shape, ax, ay, bx, by);
    else if (
      shape === RoadShape.crosswalk ||
      shape === RoadShape.stop ||
      shape === RoadShape.hump
    ) {
      // Its record runs along the street, and it lies across.
      const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
      const across = half / unitMeters / (Math.hypot(bx - ax, by - ay) || 1);
      const [dx, dy] = [(by - ay) * across, (ax - bx) * across];
      const kind = shape === RoadShape.hump ? TileMark.hump : shape;
      out.push(kind, x - dx, y - dy, x + dx, y + dy);
    } else if (shape === RoadShape.carriageway && ((code >> ROAD_CODE.line) & 3) === RoadLine.dirt)
      out.push(TileMark.dirt, ax, ay, bx, by);
    else if (shape === RoadShape.carriageway) {
      if (concrete?.[at / ROAD_STRIDE]) out.push(TileMark.concrete, ax, ay, bx, by);
      if (((code >> ROAD_CODE.rank) & 3) === RoadRank.service) continue;
      for (const side of [1, -1])
        beside(TileMark.verge, [ax, ay, bx, by], side * (half + WALK / 2), side * (last + WALK / 2)); // prettier-ignore
    }
  }
  // A wall has its building on the right.
  for (let at = 0; walls && at < walls.length; at += WALL_STRIDE) {
    const [ax = 0, ay = 0, bx = 0, by = 0, , shop = 0] = walls.subarray(at);
    const wall = [ax, ay, bx, by];
    if (shop & 1) out.push(TileMark.awning, ...wall);
    if (
      Math.hypot(bx - ax, by - ay) * unitMeters >= HEDGE.least &&
      (cellHash(bx - ax, by - ay) & 255) <= HEDGE.share
    )
      beside(TileMark.hedge, wall, 1);
  }
  return out.length ? Float32Array.from(out) : undefined;
}
