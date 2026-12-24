/**
 * Wheels that go through a pothole (potholes.ts): a full one splashes whoever walks beside it, and a
 * dry one shakes the driver.
 */
import type { Hole } from './potholes';
import type { TileLife } from './simulate';

/** What it needs of the world (life/simulate.ts `LifeWorld`). */
export type HitWorld = {
  /** Its own clock, s, which `hurry` goes by. */
  clock(): number;
};

export class PotholeHits {
  constructor(private readonly world: HitWorld) {}
  step(_dt: number, _tiles: Iterable<readonly [TileLife, readonly Hole[]]>) {}
  clear() {}
}
