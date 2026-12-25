/**
 * The old giants of a city (`climate.trees.old`). The map says where trees stand and hardly ever how
 * large they are, so the tile worker lets a few of them have grown old, in the finest tiles only
 * (raster/geometry.ts): the one with the most room in a block here and there, with a crown as wide as
 * that room allows. Which ones follows from the place alone. It is an impression, not a survey.
 */
import { cellHash } from '../glyphs/select';
import type { TileId } from '../tiles';
import { EXTENT, insidePolygon, type TilePoint } from './tile-space';

/** Meters. */
export const GIANTS = {
  /** A crown's radius: the least that is one, and what one grows to, and up to how much more. */
  least: 9.5,
  radius: [12.5, 4.5],
  /** How far it reaches over the houses beside it, and how far its trunk is from them at least. */
  over: 4,
  trunk: 3.5,
  /** One at most to a square of so many to a tile's side, and none closer to the next in its tile than that, m. */
  blocks: 2,
  apart: 110,
  /**
   * How far from its tile's edge it stands, crown radii and m past them: the tile beside it has the
   * same tree in its margin, and would draw it as it was.
   */
  inset: [1.3, 14],
  /** How high it is for so wide a crown, and how much more by chance. */
  high: [1.25, 0.35],
  /** How much chance weighs beside room as one is chosen, m. */
  chance: 3,
} as const;

/** One that has grown old: which of the candidates, of which of the kinds, its radius in tile units and height in m. */
export type Giant = { index: number; kind: number; radius: number; high: number };

/** How far a place is from a house's wall, tile units, but no more than `far`; 0 inside of it. */
export function toHouse(
  p: TilePoint,
  rings: readonly (readonly TilePoint[])[],
  far: number,
): number {
  let most = far;
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
      const on = Math.min(1, Math.max(0, t));
      most = Math.min(most, Math.hypot(a.x + dx * on - p.x, a.y + dy * on - p.y));
    }
  return insidePolygon(rings, p) ? 0 : most;
}

/**
 * The giants among a tile's trees. `share`: of the places with room for one; `kinds`: up to which
 * share of the giants each kind goes, in their order.
 */
export function giantsAmong(
  trees: readonly TilePoint[],
  houses: readonly (readonly (readonly TilePoint[])[])[],
  { share, kinds }: { share: number; kinds: readonly number[] },
  tile: TileId,
  unitMeters: number,
): Giant[] {
  const m = 1 / unitMeters;
  const [grown, more] = GIANTS.radius;
  const far = grown + more;
  const boxed = houses.map((rings) => {
    const [xs, ys] = [rings[0]!.map(({ x }) => x), rings[0]!.map(({ y }) => y)];
    const off = far * m;
    return {
      rings,
      west: Math.min(...xs) - off,
      east: Math.max(...xs) + off,
      north: Math.min(...ys) - off,
      south: Math.max(...ys) + off,
    };
  });
  type Choice = Giant & TilePoint & { score: number };
  const best = new Map<number, Choice>();
  trees.forEach((p, index) => {
    const block =
      Math.floor((p.x / EXTENT) * GIANTS.blocks) +
      GIANTS.blocks * Math.floor((p.y / EXTENT) * GIANTS.blocks);
    const [wx, wy] = [tile.x * EXTENT + p.x, tile.y * EXTENT + p.y];
    const hash = cellHash(Math.round(wx), Math.round(wy));
    const dice = (shift: number) => ((hash >>> shift) & 255) / 256;
    let radius = grown + more * dice(0);
    const inset = (GIANTS.inset[0] * radius + GIANTS.inset[1]) * m;
    if (Math.min(p.x, p.y) < inset || Math.max(p.x, p.y) > EXTENT - inset) return;
    for (const { rings, west, east, north, south } of boxed) {
      if (p.x < west || p.x > east || p.y < north || p.y > south) continue;
      const off = toHouse(p, rings, far * m) * unitMeters;
      if (off < GIANTS.trunk) return;
      radius = Math.min(radius, off + GIANTS.over);
      if (radius < GIANTS.least) return;
    }
    const score = radius + GIANTS.chance * dice(8);
    if (score <= (best.get(block)?.score ?? 0)) return;
    const kind = kinds.findIndex((to) => dice(16) < to);
    if (kind < 0) return;
    const high = radius * (GIANTS.high[0] + GIANTS.high[1] * dice(24));
    best.set(block, { ...{ index, kind, high, score }, ...p, radius: radius * m });
  });
  const kept: Choice[] = [];
  for (const one of [...best.values()].sort((a, b) => b.score - a.score)) {
    const [column, row] = [one.x, one.y].map((at) => Math.floor((at / EXTENT) * GIANTS.blocks));
    const lot = cellHash(tile.x * GIANTS.blocks + column!, tile.y * GIANTS.blocks + row! + 0x51d);
    if ((lot & 0xffff) / 0x10000 >= share) continue;
    if (kept.some(({ x, y }) => Math.hypot(x - one.x, y - one.y) < GIANTS.apart * m)) continue;
    kept.push(one);
  }
  return kept.map(({ index, kind, radius, high }) => ({ index, kind, radius, high }));
}
