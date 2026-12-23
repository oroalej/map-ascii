/**
 * Branches that a strong gust breaks off the trees by the streets (SPEC.md §4 "Storms"). One falls on
 * the road, the traffic goes round it, and after a while a few neighbors come out, take hold of it and
 * drag it to the roadside, where it withers.
 */
import type { LngLatBounds } from './procession';
import type { LifeEnv, LifeWorld, VisibleAgent } from './simulate';

/** A branch, with `prop: 'branch'`. Its place is its middle, and `ahead` is toward its twigs. */
export type FallenBranch = {
  /** How long and wide it is, m. */
  length: number;
  width: number;
  /** What tells it from others. */
  seed: number;
  /** How far down it is, 0-1; from 1 on it lies on the ground. */
  fallen: number;
  /** How dry its leaves are by now, 0-1. */
  withered: number;
};

export class Branches {
  constructor(private readonly world: LifeWorld) {}

  /** `gustAt` is how hard the wind blows at a place, 0 to its strength (life/gusts.ts). */
  step(
    dt: number,
    env: LifeEnv,
    zoom: number | undefined,
    gustAt: ((lng: number, lat: number) => number) | undefined,
  ) {
    void [dt, env, zoom, gustAt, this.world];
  }
  /** Adds whoever and whatever is to be seen of them. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
  ) {
    void [admitted, zoom, bounds, maxAgents];
  }
  clear() {}
}
