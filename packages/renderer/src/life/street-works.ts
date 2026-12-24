/**
 * What the city itself does on its streets (SPEC.md §4 "Street works"): the garbage round, road
 * repairs, and new buildings beside them. Only where the city's pack has them, and only in today's
 * city, the last stop of the timeline; without them nothing here runs, and nobody's day is any
 * different.
 */
import type { RuntimeStreetWorks } from '@atlas/shared';
import type { LifeViewContext } from './births';
import { Construction } from './construction';
import { GarbageRound } from './garbage-round';
import type { Point } from './occupancy';
import type { LngLatBounds } from './procession';
import { RoadRepair } from './road-repair';
import type { LifeEnv, LifeWorld, TileLife, VisibleAgent } from './simulate';

/**
 * What someone at work on the street is doing; a flagger holds out red or green. Who hauls has both
 * hands on something and pulls it along, walking backward (life/branches.ts); who pushes leans on it
 * and walks on (life/stalled.ts).
 */
export type StreetWork =
  'dig' | 'drill' | 'rake' | 'hammer' | 'lean' | 'load' | 'stop' | 'go' | 'haul' | 'push';

/**
 * What lies or stands where the street is dug up. Its place is its middle, `ahead` its length and
 * `side` its width, both in m. `amount` is how much of it there is, 0-1: how deep a pit is, how high
 * a pile, how fresh a patch.
 */
export type WorksThing = {
  kind: RepairThing | 'sack' | BuildingThing;
  length: number;
  width: number;
  amount?: number;
  /** Of a building: what is being done, how high it stands, m, and which of the roofs it gets. */
  stage?: BuildingStage;
  high?: number;
  look?: number;
  /** Of what is fenced off: how far along the street from its middle its gate is, m. */
  gate?: number;
};
export type RepairThing = 'pit' | 'soil' | 'gravel' | 'patch' | 'cone';
/** On a building site: all that is fenced off, the building, and what stands about. */
export type BuildingThing =
  'lot' | 'building' | 'sand' | 'gravel' | 'blocks' | 'bars' | 'hut' | 'mixer' | 'crane';
/**
 * How far a building is: staked out, and its footings in; then for every floor its columns, the
 * boards the next floor is cast on, its steel, and the concrete; at last the roof.
 */
export type BuildingStage =
  'clear' | 'pit' | 'columns' | 'deck' | 'steel' | 'slab' | 'rafters' | 'sheets' | 'done';

export class StreetWorks {
  private readonly round?: GarbageRound | undefined;
  private readonly repairs?: RoadRepair | undefined;
  private readonly construction?: Construction | undefined;
  constructor(config: RuntimeStreetWorks, world: LifeWorld) {
    this.round = config.collection && new GarbageRound(config.collection, world);
    this.repairs = config.repairs && new RoadRepair(config.repairs, world);
    this.construction = config.construction && new Construction(config.construction, world);
  }

  step(dt: number, env: LifeEnv, zoom?: number, view?: LifeViewContext) {
    this.round?.step(dt, env, zoom);
    this.repairs?.step(dt, env, view);
    this.construction?.step(dt, env, view);
  }
  /** Whether a place in a tile, in its meters, is fenced off beside the street. */
  fenced(life: TileLife, at: Point): boolean {
    return !!this.construction?.covers(life, at);
  }
  /** Whether a way in a tile, in its units, comes nearer than `room`, m, to what is fenced off so. */
  crossed(life: TileLife, from: Point, to: Point, room: number): boolean {
    return !!this.construction?.crossed(life, from, to, room);
  }
  /**
   * Adds whoever and whatever is to be seen of them. They are few, and all are shown however many
   * others there are: the traffic goes round them in any case.
   */
  show(admitted: VisibleAgent[], zoom: number, bounds: LngLatBounds | undefined) {
    this.round?.show(admitted, zoom);
    this.repairs?.show(admitted, zoom, bounds);
    this.construction?.show(admitted, zoom, bounds);
  }
  clear() {
    this.round?.clear();
    this.repairs?.clear();
    this.construction?.clear();
  }
}
