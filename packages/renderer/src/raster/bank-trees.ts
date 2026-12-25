/**
 * The clumps of bamboo along a city's rivers (`climate.trees.banks`), which no map has: the tile worker
 * adds them to the finest tiles as trees like any other (raster/geometry.ts). They stand close together
 * for a stretch of the bank, their crowns out over the water, and then there are none for a while.
 * Where that is follows from the place alone. It is an impression, not a survey.
 */
import { cellHash } from '../glyphs/select';
import type { TileId } from '../tiles';
import { EXTENT, insidePolygon, type TilePoint } from './tile-space';

/** Meters. */
export const CLUMPS = {
  /** From a clump's middle to the tips of its culms: the least, and how much more. */
  radius: [4.6, 3.4],
  /** The smallest that still fits between two houses. */
  least: 3.4,
  /** How far its foot is from the water, and how much more by its size and by chance. */
  inset: [0.6, 0.22, 1.6],
  /** From one to the next, in radii of both. */
  apart: [0.62, 0.3],
  /** How long a stretch with or without them is, about. */
  stretch: 46,
  /** How closely a bank is walked along, and how high the culms are for so wide a crown. */
  step: 2.5,
  high: 2.6,
  /** What it keeps of its radius from a house, and from the edge of a street. */
  house: 0.92,
  street: 0.7,
} as const;

export type Clump = TilePoint & {
  /** Tile units; and m. */
  radius: number;
  high: number;
  hash: number;
};

/** A river's outline, or its middle line, and how far to either side of that its water goes, tile units. */
export type Edge = { line: readonly TilePoint[]; half: number };
/** What is in the way of a crown: how much of its own radius that takes, and how wide it is itself. */
export type Block = { line: readonly TilePoint[]; keeps: number; half: number };

/** All the outlines of a ground. */
type Area = readonly (readonly TilePoint[])[];

/** Even noise over the world, between 0 and 1 and as often high as low, by whole numbers of its own lattice. */
export function stretchAt(x: number, y: number): number {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const at = (dx: number, dy: number) => (cellHash(ix + dx, iy + dy + 0x3b9) & 0xffff) / 0xffff;
  const [u, v] = [x - ix, y - iy].map((t) => t * t * (3 - 2 * t)) as [number, number];
  const across = (dy: number) => at(0, dy) + (at(1, dy) - at(0, dy)) * u;
  const between = across(0) + (across(1) - across(0)) * v;
  return Math.min(0.999, Math.max(0.001, 0.5 + (between - 0.5) * 1.5));
}

/** How far a place is from a line, but no more than `far`. */
export function toLine({ x, y }: TilePoint, line: readonly TilePoint[], far: number): number {
  let most = far * far;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    if (Math.min(a.x, b.x) > x + far || Math.max(a.x, b.x) < x - far) continue;
    if (Math.min(a.y, b.y) > y + far || Math.max(a.y, b.y) < y - far) continue;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const on = Math.min(1, Math.max(0, t));
    most = Math.min(most, (a.x + dx * on - x) ** 2 + (a.y + dy * on - y) ** 2);
  }
  return Math.sqrt(most);
}

/**
 * The clumps of a tile: along `share` of its rivers' banks (`edges`), on dry ground that nobody has
 * built on. `taken`: areas they keep off altogether, whose outlines may be among the `blocks`.
 */
export function bankClumps(
  edges: readonly Edge[],
  {
    wet,
    taken,
    blocks,
  }: Record<'wet' | 'taken', readonly Area[]> & {
    blocks: readonly Block[];
  },
  share: number,
  tile: TileId,
  unitMeters: number,
): Clump[] {
  const m = 1 / unitMeters;
  const [least, more] = CLUMPS.radius;
  const far = (least + more) * m;
  const boxed = blocks.map((block) => {
    const [xs, ys] = [block.line.map((p) => p.x), block.line.map((p) => p.y)];
    const off = far + block.half;
    return {
      ...block,
      west: Math.min(...xs) - off,
      east: Math.max(...xs) + off,
      north: Math.min(...ys) - off,
      south: Math.max(...ys) + off,
    };
  });
  /** How wide a crown may be there. */
  const room = (p: TilePoint, radius: number) => {
    let left = radius;
    for (const { line, keeps, half, west, east, north, south } of boxed) {
      if (p.x < west || p.x > east || p.y < north || p.y > south) continue;
      left = Math.min(left, (toLine(p, line, left * keeps + half) - half) / keeps);
    }
    return left;
  };
  const inAny = (areas: readonly Area[], p: TilePoint) =>
    areas.some((area) => insidePolygon(area, p));
  const clumps: Clump[] = [];
  const crowded = ({ x, y }: TilePoint, radius: number) =>
    clumps.some((c) => Math.hypot(c.x - x, c.y - y) < 0.55 * (radius + c.radius));

  const step = CLUMPS.step * m;
  for (const { line, half } of edges)
    for (const side of half ? [1, -1] : [1]) {
      let next = 0;
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1]!, line[i]!];
        const long = Math.hypot(b.x - a.x, b.y - a.y);
        const [dx, dy] = [(b.x - a.x) / (long || 1), (b.y - a.y) / (long || 1)];
        for (; next < long; next += step) {
          const foot = { x: a.x + dx * next, y: a.y + dy * next };
          if (foot.x < -far || foot.y < -far || foot.x > EXTENT + far || foot.y > EXTENT + far)
            continue;
          const [wx, wy] = [tile.x * EXTENT + foot.x, tile.y * EXTENT + foot.y];
          const lattice = unitMeters / CLUMPS.stretch;
          if (stretchAt(wx * lattice, wy * lattice) > share) continue;
          const hash = cellHash(Math.round(wx * unitMeters), Math.round(wy * unitMeters));
          const [grown, off] = [(hash & 255) / 255, ((hash >>> 8) & 255) / 255];
          const wanted = (least + more * grown * grown) * m;
          const [near, own, chance] = CLUMPS.inset;
          const inset = half + near * m + own * wanted + chance * off * m;
          // An outline may go either way round its water, and has that on its other side.
          for (const way of half ? [side] : [1, -1]) {
            const p = { x: foot.x - dy * way * inset, y: foot.y + dx * way * inset };
            if (p.x < 0 || p.y < 0 || p.x >= EXTENT || p.y >= EXTENT) continue;
            if (inAny(wet, p) || inAny(taken, p)) continue;
            const radius = room(p, wanted);
            if (radius < CLUMPS.least * m || crowded(p, radius)) continue;
            const high = CLUMPS.high * radius * unitMeters * (0.9 + 0.3 * off);
            clumps.push({ ...p, radius, high, hash });
            const [tight, loose] = CLUMPS.apart;
            next += 2 * radius * (tight + loose * (((hash >>> 16) & 255) / 255)) - step;
            break;
          }
        }
        next -= long;
      }
    }
  return clumps;
}
