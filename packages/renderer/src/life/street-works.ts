/**
 * What the city itself does on its streets (SPEC.md §4 "Street works"): the garbage round and road
 * repairs. Only where the city's pack has them, and only in today's city; without them nothing here
 * runs, and nobody's day is any different.
 */
import type { RuntimeStreetWorks } from '@atlas/shared';
import { GarbageRound } from './garbage-round';
import type { LngLatBounds } from './procession';
import { RoadRepair } from './road-repair';
import type { LifeEnv, LifeWorld, VisibleAgent } from './simulate';

/**
 * What someone at work on the street is doing; a flagger holds out red or green. Who hauls has both
 * hands on something and pulls it along, walking backward (life/branches.ts).
 */
export type StreetWork = 'dig' | 'drill' | 'rake' | 'lean' | 'load' | 'stop' | 'go' | 'haul';

/**
 * What lies or stands where the street is dug up. Its place is its middle, `ahead` its length and
 * `side` its width, both in m. `amount` is how much of it there is, 0-1: how deep a pit is, how high
 * a pile, how fresh a patch.
 */
export type WorksThing = {
  kind: 'pit' | 'soil' | 'gravel' | 'patch' | 'cone' | 'sack';
  length: number;
  width: number;
  amount?: number;
};

export class StreetWorks {
  private readonly round?: GarbageRound | undefined;
  private readonly repairs?: RoadRepair | undefined;
  constructor(config: RuntimeStreetWorks, world: LifeWorld) {
    this.round = config.collection && new GarbageRound(config.collection, world);
    this.repairs = config.repairs && new RoadRepair(config.repairs, world);
  }

  step(dt: number, env: LifeEnv, zoom: number | undefined) {
    this.round?.step(dt, env, zoom);
    this.repairs?.step(dt, env);
  }
  /** Adds whoever and whatever is to be seen of them. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
  ) {
    this.round?.show(admitted, maxAgents);
    this.repairs?.show(admitted, zoom, bounds, maxAgents);
  }
  clear() {
    this.round?.clear();
    this.repairs?.clear();
  }
}
