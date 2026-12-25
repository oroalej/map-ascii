/** What the ground is like where a crowd walks, asked in the frame of its streets. */
import type { Body, Point } from '../occupancy';
import type { GroundTerrain } from '../world/shapes';
import type { Plan } from './streets';

/** `wall`: a building, which may have a door; `shut`: water, or what stands about in the season. */
export type Lie = 'open' | 'street' | 'wall' | 'shut';
/** `way`: which way whatever is so wide and `long` points. */
export type CrowdGround = {
  at(p: Point, wide?: number, way?: { hx: number; hy: number }, long?: number): Lie;
};

const EAST = { hx: 1, hy: 0 };

/** The ground of the loaded tiles. */
export function crowdGround(plan: Plan, terrain: GroundTerrain): CrowdGround | undefined {
  const { ref, blocked, water, seasonal, roadAccess } = terrain;
  if (!ref) return;
  const body: Body = { x: 0, y: 0, hx: 1, hy: 0, length: 0, width: 0 },
    bodies = [body];
  return {
    at(p, wide = 0.6, { hx, hy } = EAST, long = wide) {
      const { x, y } = plan.into(ref.tile, p);
      body.x = x / ref.perMeter;
      body.y = y / ref.perMeter;
      Object.assign(body, { hx, hy, length: long, width: wide });
      if (blocked.hits(bodies)) return 'wall';
      if (water.hits(bodies) || seasonal.hits(bodies)) return 'shut';
      return roadAccess.roads.hits(bodies) ? 'street' : 'open';
    },
  };
}
