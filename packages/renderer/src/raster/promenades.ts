/**
 * Promenades (SPEC.md §4 "Promenades"): streets by the water that the city's pack names
 * (`streets.promenades`), with a row of lanterns along both curbs, two and two across from each other.
 * They are streetlights like any other from there on: they come on at dusk one after another, go out in
 * a brownout, answer a click and lie in the water. They stand on a lattice of the world, so a lamp is
 * where it is from whichever zoom or tile it is placed.
 */
import { DEFAULT_ROAD_WIDTH_M } from '@atlas/shared';
import { lampCondition, LampState } from '../life/lights';
import { crossings, type Lane } from './lone-lamps';
import { onSegment } from './road-lines';
import type { TilePoint } from './tile-space';

export const PROMENADE = {
  /** How far outside the curb a lantern stands, m, and how far over the walk its light is centered. */
  curb: 0.5,
  arm: 0.8,
  /** No nearer to the edge of another street, m: whoever turns there swings out over the curb. */
  clear: 2,
  /** Where the street turns, no two pairs are nearer to each other than this share of their distance. */
  apart: 0.5,
} as const;

/** One of them; `every` is how far it is from one pair of lanterns to the next, m. */
export type Promenade = Pick<Lane, 'points' | 'width'> & { every: number; street: number };

/**
 * `LAMP_STRIDE` numbers a lantern, as `placeTileLamps` has them, and the `street` of each. `others`:
 * the streets that may cross or end there. For `across` see `placeLoneLamps`.
 */
export function placePromenadeLamps(
  promenades: readonly Promenade[],
  others: readonly Pick<Lane, 'points' | 'width'>[],
  unitMeters: number,
  across: number,
  extent: number,
  origin: TilePoint = { x: 0, y: 0 },
): { lamps: number[]; streets: number[] } {
  const m = 1 / unitMeters;
  const lamps: number[] = [],
    streets: number[] = [];
  const half = (width: number) => (width || DEFAULT_ROAD_WIDTH_M) / 2;
  const on = (p: TilePoint, streets: typeof others, clear: number) =>
    streets.some(({ points, width }) => {
      const reach = (half(width) + clear) * m;
      return points.some((b, i) => i > 0 && onSegment(p, points[i - 1]!, b).off < reach);
    });
  // Nor in a promenade itself, round a bend or where it meets another.
  const inTheWay = (p: TilePoint) => on(p, others, PROMENADE.clear) || on(p, promenades, 0);
  for (const { points, width, every, street } of promenades) {
    const off = (half(width) + PROMENADE.curb) * m;
    let last: TilePoint | undefined;
    for (let i = 1; i < points.length; i++)
      for (const { foot, hx, hy } of crossings(
        points[i - 1]!,
        points[i]!,
        every / across,
        origin,
      )) {
        if (last && Math.hypot(foot.x - last.x, foot.y - last.y) < PROMENADE.apart * every * m) continue; // prettier-ignore
        last = foot;
        for (const side of [1, -1]) {
          const [nx, ny] = [-hy * side, hx * side];
          const p = { x: foot.x + nx * off, y: foot.y + ny * off };
          if (p.x < 0 || p.y < 0 || p.x >= extent || p.y >= extent || inTheWay(p)) continue;
          // None is out for good: they are looked after.
          const { seed } = lampCondition((origin.x + p.x) * unitMeters, (origin.y + p.y) * unitMeters); // prettier-ignore
          const arm = PROMENADE.arm * m;
          lamps.push(p.x, p.y, LampState.working, seed & 7, p.x + nx * arm, p.y + ny * arm, foot.x, foot.y); // prettier-ignore
          streets.push(street);
        }
      }
  }
  return { lamps, streets };
}
