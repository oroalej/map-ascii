/**
 * The bands of trees along a city's creeks (`climate.trees.creeks`), which no map has: the tile worker
 * adds them as woods (raster/geometry.ts), so that a creek can be told from afar by the dark strip
 * around it. They widen and narrow on either bank by itself, and are gone for a stretch here and there.
 * Where that is follows from the place alone. It is an impression, not a survey.
 */
import type { TileId } from '../tiles';
import { stretchAt } from './bank-trees';
import {
  boxHolds,
  boxOf,
  insidePolygon,
  mercatorAt,
  metersPerUnit,
  type TilePoint,
} from './tile-space';

/** Meters. */
const BAND = {
  /** How far apart a band's width is measured, and by how many units of a tile at least. */
  step: 7,
  units: 24,
  /** From the water to its edge, at least and at most. */
  wide: [6, 16],
  /** How long a stretch of one width is, and how long the bays in its edge are and how deep. */
  stretch: 58,
  bays: 17,
  deep: 5,
} as const;
/** The noise of the other bank lies so many stretches away. */
const OTHER = 4099;

type Area = readonly (readonly TilePoint[])[];
const boxed = (area: Area) => ({ area, box: boxOf(area.slice(0, 1)) });
const within = (areas: readonly ReturnType<typeof boxed>[], p: TilePoint) =>
  areas.some(({ area, box }) => boxHolds(box, p) && insidePolygon(area, p));

/**
 * The bands along a tile's creeks, in convex pieces. `share` of their banks have one, but none where
 * the ground is `taken`.
 */
export function creekBands(
  creeks: readonly (readonly TilePoint[])[],
  taken: readonly Area[],
  share: number,
  tile: TileId,
): TilePoint[][] {
  if (!creeks.length) return [];
  const unitMeters = metersPerUnit(tile);
  const m = 1 / unitMeters;
  const stride = Math.max(BAND.step * m, BAND.units);
  const kept = taken.map(boxed);
  const noise = (p: TilePoint, size: number, bank: number) => {
    const [x, y] = mercatorAt(tile, p);
    return stretchAt(x / size + (bank < 0 ? OTHER : 0), y / size);
  };
  /** How wide the band is there, on the bank to the left (1) or the right (-1) of the way (dx, dy). */
  const wide = (p: TilePoint, dx: number, dy: number, bank: 1 | -1): number => {
    const own = noise(p, BAND.stretch, bank);
    if (own >= share) return 0;
    const [least, most] = BAND.wide;
    const bay = (noise(p, BAND.bays, bank) - 0.5) * BAND.deep;
    const far = least + (most - least) * (1 - own / share) + bay;
    const middle = { x: p.x + (dy * bank * far * m) / 2, y: p.y - (dx * bank * far * m) / 2 };
    return within(kept, middle) ? 0 : far * m;
  };

  const pieces: TilePoint[][] = [];
  for (const creek of creeks) {
    const line = creek.filter((p, i) => i === 0 || p.x !== creek[i - 1]!.x || p.y !== creek[i - 1]!.y); // prettier-ignore
    if (line.length < 2) continue;
    const ways = line.slice(1).map((b, i) => {
      const a = line[i]!;
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      return { long, dx: (b.x - a.x) / long, dy: (b.y - a.y) / long };
    });
    /** Both edges of the band across from a place, where the creek goes the way (dx, dy). */
    const across = (p: TilePoint, dx: number, dy: number) =>
      ([1, -1] as const).map((bank) => {
        const off = wide(p, dx, dy, bank);
        return { off, edge: { x: p.x + dy * bank * off, y: p.y - dx * bank * off } };
      });
    let last: ReturnType<typeof across> | undefined;
    const next = (p: TilePoint, dx: number, dy: number) => {
      const own = across(p, dx, dy);
      if (last && [...last, ...own].some(({ off }) => off > 0))
        pieces.push([last[0]!.edge, own[0]!.edge, own[1]!.edge, last[1]!.edge]);
      last = own;
    };
    ways.forEach(({ long, dx, dy }, i) => {
      const a = line[i]!;
      // Where it bends, the edge goes halfway between the two ways.
      const before = ways[i - 1] ?? { dx, dy };
      const [mx, my] = [dx + before.dx, dy + before.dy];
      const turn = Math.hypot(mx, my) || 1;
      next(a, mx / turn, my / turn);
      const steps = Math.max(1, Math.round(long / stride));
      for (let k = 1; k < steps; k++)
        next({ x: a.x + dx * ((long * k) / steps), y: a.y + dy * ((long * k) / steps) }, dx, dy);
    });
    const end = ways.at(-1)!;
    next(line.at(-1)!, end.dx, end.dy);
  }
  return pieces;
}
