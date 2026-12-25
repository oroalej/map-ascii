/**
 * The small maths of tile space and ids that the map itself, Life and the tile worker share. Apart
 * from raster/geometry.ts, which only the worker needs, so the startup download never carries that.
 */
export {
  TILE_EXTENT as EXTENT,
  MERCATOR_METERS,
  metersPerUnit,
  tileToLngLat,
  lngLatToTile,
} from '@atlas/shared';

import { MERCATOR_METERS, TILE_EXTENT, type TileAddress } from '@atlas/shared';

/** Structural subset of `@mapbox/vector-tile`, so tests can pass plain objects. */
export type TilePoint = { x: number; y: number };

/** Offset a mapped sidewalk's continuous center line, including its bends. */
export function sidewalkLine(line: readonly TilePoint[], offset: number): TilePoint[] {
  const points = line.filter((p, i) => i === 0 || p.x !== line[i - 1]!.x || p.y !== line[i - 1]!.y);
  if (points.length < 2) return points.map((p) => ({ ...p }));
  const normal = (a: TilePoint, b: TilePoint) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.y - a.y) / length, y: -(b.x - a.x) / length };
  };
  return points.flatMap((p, i) => {
    const before = normal(points[Math.max(0, i - 1)]!, points[Math.max(1, i)]!);
    const after = normal(
      points[Math.min(i, points.length - 2)]!,
      points[Math.min(i + 1, points.length - 1)]!,
    );
    const x = before.x + after.x,
      y = before.y + after.y;
    const dot = x * after.x + y * after.y;
    const scale = dot > 0 ? offset / dot : Infinity;
    if (dot > 0 && Math.hypot(x * scale, y * scale) <= 2 * Math.abs(offset))
      return [{ x: p.x + x * scale, y: p.y + y * scale }];
    return [before, after].map((n) => ({ x: p.x + n.x * offset, y: p.y + n.y * offset }));
  });
}
/** A feature index from the RGBA bytes of the id buffer (raster/geometry.ts `packId`). */
export const unpackId = ([r, g, b, a]: ArrayLike<number> & Iterable<number>): number =>
  ((r ?? 0) | ((g ?? 0) << 8) | ((b ?? 0) << 16) | ((a ?? 0) << 24)) >>> 0;

/** An id buffer texel's feature index, without the paint a roof's vertices carry above it. */
export const ID_BITS = 24;
export const featureIndex = (id: number): number => id & ((1 << ID_BITS) - 1);

/** A 32-bit FNV-1a hash of a string: a feature's seed, the same in every tile. */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Shoelace sum; the sign tells ring orientation (as in `@mapbox/vector-tile`). */
export function signedArea(ring: readonly TilePoint[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p1 = ring[i]!;
    const p2 = ring[j]!;
    sum += (p2.x - p1.x) * (p1.y + p2.y);
  }
  return sum;
}

/** Area-weighted centroid of a ring, or its vertex average when it has no area. */
export function ringCentroid(ring: readonly TilePoint[]): TilePoint {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p = ring[j]!;
    const q = ring[i]!;
    const cross = p.x * q.y - q.x * p.y;
    a += cross;
    cx += (p.x + q.x) * cross;
    cy += (p.y + q.y) * cross;
  }
  if (a !== 0) return { x: cx / (3 * a), y: cy / (3 * a) };
  const n = Math.max(1, ring.length);
  return {
    x: ring.reduce((s, p) => s + p.x, 0) / n,
    y: ring.reduce((s, p) => s + p.y, 0) / n,
  };
}

/** Whether `p` is inside a polygon (its outer ring, less its holes), evenâ€“odd. */
export function insidePolygon(polygon: readonly (readonly TilePoint[])[], p: TilePoint): boolean {
  let inside = false;
  for (const ring of polygon) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!;
      const b = ring[j]!;
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** A place on a polygon: its outer ring's centroid, or in the widest part of the line across there. */
export function placeOn(polygon: readonly (readonly TilePoint[])[]): TilePoint {
  const center = ringCentroid(polygon[0]!);
  if (insidePolygon(polygon, center)) return center;
  const { y } = center;
  const edges = polygon
    .flatMap((ring) =>
      ring.flatMap((b, i) => {
        const a = ring.at(i - 1)!;
        return a.y > y !== b.y > y ? [a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)] : [];
      }),
    )
    .sort((a, b) => a - b);
  let widest = 0;
  let { x } = center;
  for (let i = 1; i < edges.length; i += 2) {
    const wide = edges[i]! - edges[i - 1]!;
    if (wide > widest) [widest, x] = [wide, edges[i]! - wide / 2];
  }
  return { x, y };
}

/** Mercator meters in a unit of a tile. */
export const mercatorUnit = (z: number) => MERCATOR_METERS / 2 ** z / TILE_EXTENT;
/**
 * A place in a tile on the whole world's plane, Mercator meters. What goes by the place alone has to go
 * by these: a tile's own meters (`metersPerUnit`) differ from one row of tiles to the next, and so far
 * from the world's corner that moves a pattern by hundreds of them.
 */
export const mercatorAt = ({ z, x, y }: TileAddress, p: TilePoint): [number, number] => [
  (x * TILE_EXTENT + p.x) * mercatorUnit(z),
  (y * TILE_EXTENT + p.y) * mercatorUnit(z),
];

export type TileBox = { west: number; north: number; east: number; south: number };
/** What lines take up, and `off` more on every side. */
export function boxOf(lines: readonly (readonly TilePoint[])[], off = 0): TileBox {
  const box = { west: Infinity, north: Infinity, east: -Infinity, south: -Infinity };
  for (const line of lines)
    for (const { x, y } of line) {
      box.west = Math.min(box.west, x - off);
      box.east = Math.max(box.east, x + off);
      box.north = Math.min(box.north, y - off);
      box.south = Math.max(box.south, y + off);
    }
  return box;
}
export const boxHolds = ({ west, north, east, south }: TileBox, { x, y }: TilePoint) =>
  x >= west && x <= east && y >= north && y <= south;
