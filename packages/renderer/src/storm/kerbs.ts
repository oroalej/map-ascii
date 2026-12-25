/**
 * The streets of a tile as what stands or floats at their kerbs asks for them: lines in meters east
 * and south of the tile's corner. Worked out once for each tile.
 */
import { LifeLine } from '../life/geometry';
import type { LngLatBounds } from '../life/procession';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { TileId } from '../tiles';
import type { WideStreets } from './sights';

type LngLat = readonly [number, number];
/** How far it is from one place to another, m. */
export const metersApart = (a: LngLat, b: LngLat) =>
  Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111_320;
export type Point = { x: number; y: number };
/** A street without its corners: its vertices, how far along it each is, half its width, m, and what it spans. */
export type Street = {
  points: readonly Point[];
  along: readonly number[];
  half: number;
  from: Point;
  to: Point;
  line: number;
};
/** Somewhere on a street: a place in the middle of it, and which way it runs there. */
export type Along = Point & { way: Point };

/** The streets that vehicles use; the least of them, half their width, m. */
const LEAST = 1.8;
const known = new WeakMap<WideStreets['life'], readonly Street[]>();

export function streetsOf({ tile, life }: WideStreets): readonly Street[] {
  const before = known.get(life);
  if (before) return before;
  const scale = metersPerUnit(tile);
  const streets: Street[] = [];
  life.kinds.forEach((kind, line) => {
    const half = life.widths[line]! / 2;
    if (kind > LifeLine.roadMinor || half < LEAST) return;
    const points: Point[] = [];
    const along: number[] = [];
    for (let v = life.starts[line]!; v < life.starts[line + 1]!; v++) {
      const at = { x: life.coords[v * 2]! * scale, y: life.coords[v * 2 + 1]! * scale };
      const last = points.at(-1);
      const step = last ? Math.hypot(at.x - last.x, at.y - last.y) : 0;
      if (last && !step) continue;
      points.push(at);
      along.push((along.at(-1) ?? 0) + step);
    }
    if (points.length < 2) return;
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    const from = { x: Math.min(...xs), y: Math.min(...ys) };
    streets.push({
      points,
      along,
      half,
      from,
      to: { x: Math.max(...xs), y: Math.max(...ys) },
      line,
    });
  });
  known.set(life, streets);
  return streets;
}

/** So many m along a street from its start. */
export function placeOn({ points, along }: Street, far: number): Along {
  let v = 1;
  while (v < points.length - 1 && along[v]! < far) v++;
  const [a, b] = [points[v - 1]!, points[v]!];
  const long = along[v]! - along[v - 1]!;
  const way = { x: (b.x - a.x) / long, y: (b.y - a.y) / long };
  const on = far - along[v - 1]!;
  return { x: a.x + way.x * on, y: a.y + way.y * on, way };
}
/** So many m to the right of it, seen the way it runs. */
export const beside = ({ x, y, way }: Along, right: number): Point => ({
  x: x - way.y * right,
  y: y + way.x * right,
});

/** Where a place is by a street: how far off its middle, how far along it, and how far to its right, m. */
export function placeBy({ points, along }: Street, { x, y }: Point) {
  let best = { off: Infinity, far: 0, right: 0 };
  for (let v = 1; v < points.length; v++) {
    const [a, b] = [points[v - 1]!, points[v]!];
    const long = along[v]! - along[v - 1]!;
    const way = { x: (b.x - a.x) / long, y: (b.y - a.y) / long };
    const [px, py] = [x - a.x, y - a.y];
    const on = Math.max(0, Math.min(long, px * way.x + py * way.y));
    const off = Math.hypot(px - way.x * on, py - way.y * on);
    if (off < best.off) best = { off, far: along[v - 1]! + on, right: py * way.x - px * way.y };
  }
  return best;
}
/** Whether a place is within so many m of a street, its kerbs included. */
export const nearTo = (street: Street, at: Point, within: number) => {
  const { from, to, half } = street;
  const far = half + within;
  // Most of a tile's streets are nowhere near.
  if (at.x < from.x - far || at.x > to.x + far || at.y < from.y - far || at.y > to.y + far)
    return false;
  return placeBy(street, at).off < far;
};
/** Whether another street meets this one within so many m of a place. */
export const crossed = (streets: readonly Street[], own: Street, at: Point, within: number) =>
  streets.some((street) => street !== own && nearTo(street, at, within));

/** A place of a tile's on the map. */
export const lngLatOf = (tile: TileId, { x, y }: Point): LngLat => {
  const scale = metersPerUnit(tile);
  return tileToLngLat(tile, { x: x / scale, y: y / scale });
};
/** And a place on the map as one of a tile's. */
export function placeIn(tile: TileId, [lng, lat]: LngLat): Point {
  const scale = metersPerUnit(tile);
  const { x, y } = lngLatToTile(tile, lng, lat);
  return { x: x * scale, y: y * scale };
}
/** Whether a place is on the tile itself, and not in what it repeats of the next one, m from its edge. */
export function onTile(tile: TileId, { x, y }: Point, inside: number): boolean {
  const side = EXTENT * metersPerUnit(tile) - inside;
  return x >= inside && y >= inside && x < side && y < side;
}
/** Whether any of a tile is in view. */
export function inView(tile: TileId, [west, south, east, north]: LngLatBounds) {
  const [left, top] = tileToLngLat(tile, { x: 0, y: 0 });
  const [right, bottom] = tileToLngLat(tile, { x: EXTENT, y: EXTENT });
  return left < east && right > west && bottom < north && top > south;
}
