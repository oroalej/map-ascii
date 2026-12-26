/**
 * What the city itself does on its streets (SPEC.md §4 "Street works"): the garbage round, road
 * repairs, new concrete, new buildings beside them, and the police's checkpoints at night. Only where
 * the city's pack has them, and only in today's city, the last stop of the timeline; without them
 * nothing here runs, and nobody's day is any different.
 */
import type { RuntimeStreetWorks } from '@atlas/shared';
import type { CrewAsphalt } from '../pavement';
import type { LifeViewContext } from './births';
import { Checkpoints } from './checkpoint';
import type { Call } from './depot/calls';
import { Concreting } from './concreting';
import { Construction } from './construction';
import { CrewStreets } from './crew-asphalt';
import { GarbageRound } from './garbage-round';
import type { Point } from './occupancy';
import type { LngLatBounds } from './procession';
import { RoadRepair } from './road-repair';
import { Potholes, type HoleHit } from './potholes';
import type { LifeEnv, LifeWorld, Mover, TileLife, VisibleAgent } from './simulate';

/**
 * What someone at work on the street is doing: `lift` and `load`, once, pick a bag up from the ground
 * and throw it into the truck; a flagger holds out red or green. Who hauls has both hands on something
 * and pulls it along, walking backward (life/branches.ts); who pushes leans on it and walks on
 * (life/stalled.ts). After an accident (life/crash.ts) someone calls for help, the police write down
 * what happened and sweep up, and the driver of the tow truck bends down to hook it on. At a house on
 * fire (life/fire-crew.ts) some hold a hose, and some throw a bucket of water, once. A traffic enforcer
 * (life/enforcers.ts) faces a street and halts it with the palm of a hand, beckons it on with one arm,
 * or both of its ways with two.
 */
export type StreetWork =
  | (
      | 'dig'
      | 'drill'
      | 'rake'
      | 'hammer'
      | 'lean'
      | 'lift'
      | 'load'
      | 'stop'
      | 'go'
      | 'haul'
      | 'push'
    )
  | ('phone' | 'note' | 'sweep' | 'mow' | 'hook')
  | ('hose' | 'bucket')
  | ('halt' | 'beckon' | 'beckon-both');
/** What of that is done with something in their hands; the others have a figure of their own. */
export type Tool = Exclude<StreetWork, 'haul' | 'push' | 'halt' | 'beckon' | 'beckon-both'>;

/**
 * What lies or stands where the street is dug up. Its place is its middle, `ahead` its length and
 * `side` its width, both in m. `amount` is how much of it there is, 0-1: how deep a pit is, how high
 * a pile.
 */
export type WorksThing = {
  kind: RepairThing | SlabThing | 'sack' | 'dump' | CheckpointThing | BuildingThing | CrashThing | StoreThing; // prettier-ignore
  length: number;
  width: number;
  amount?: number;
  /** Of a building: what is being done, how high it stands, m, and which of the roofs it gets. */
  stage?: BuildingStage;
  high?: number;
  look?: number;
  flat?: true;
  /** Of a crane: how high up its hook is, m (`high`), and what hangs from it. */
  load?: BuildingThing;
  /** Of a cone or a floodlight: it is lit at night. */
  lamp?: true;
  /** It lies in a yard (life/depot/), and nobody works on a street there. */
  yard?: true;
  /** Of what is fenced off: how far along the street from its middle its gate is, m. */
  gate?: number;
  /** Of a pothole, whose `amount` is how full of water it is: how deep, 0-1, and what a wheel just did. */
  depth?: number;
  hit?: HoleHit;
};
export type RepairThing = 'pit' | 'soil' | 'gravel' | 'cone' | 'pothole';
/**
 * Where a street of concrete is rebuilt (concreting.ts): its old slabs in pieces, the gravel under the
 * new ones, their steel, and the concrete, whose `amount` is how dry it is. Of its `look`, 1 has its
 * joints, and 2 the paw prints of a dog.
 */
export type SlabThing = 'rubble' | 'bed' | 'mesh' | 'slab';
/** At a checkpoint (checkpoint.ts): a striped barrier, and the light on a stand. */
export type CheckpointThing = 'barrier' | 'floodlight';
/** After an accident: the black marks of tires that braked, and the bits that broke off. */
export type CrashThing = 'skid' | 'shards';
/** In the yard of a power company (depot/). */
export type StoreThing = 'poles' | 'reels' | 'transformers';
/** On a building site: all that is fenced off, the building, and what stands about. */
export type BuildingThing =
  'lot' | 'building' | 'sand' | 'gravel' | 'blocks' | 'bars' | 'hut' | 'mixer' | 'crane';
/**
 * How far a building is: staked out, and its footings in; then for every floor its columns, the
 * boards the next floor is cast on, its steel, and the concrete; at last the roof.
 */
export type BuildingStage =
  'clear' | 'pit' | 'columns' | 'deck' | 'steel' | 'slab' | 'rafters' | 'sheets' | 'done';

/** What the repairs and the building sites go by. */
export type WorksEnv = Pick<LifeEnv, 'today' | 'minutes' | 'rain'> & {
  /** The city's real day, where `today` is one that lies months ahead; else they are the same. */
  since?: number;
  /** Whether the days fly by right now, on the way to a month that was picked. */
  flying?: boolean;
};
/** A leap to another month: when it has come to rest, and how long it clears the street for, s. */
export const LEAP = { rests: 0.3, clears: 2.5 } as const;

export class StreetWorks {
  /** How many days ahead they are, and since when, s. */
  private ahead?: number | undefined;
  private rested = Infinity;
  private readonly round?: GarbageRound | undefined;
  private readonly repairs?: RoadRepair | undefined;
  private readonly streets?: CrewStreets | undefined;
  private readonly construction?: Construction | undefined;
  private readonly potholes?: Potholes | undefined;
  private readonly concreting?: Concreting | undefined;
  private readonly checkpoints?: Checkpoints | undefined;
  /** What both kinds of crews have made of the streets, put together once for as long as neither changes. */
  private laid?: {
    asphalt: CrewAsphalt | undefined;
    slabs: readonly number[];
    all: CrewAsphalt | undefined;
  };
  constructor(
    readonly config: RuntimeStreetWorks,
    world: LifeWorld,
  ) {
    this.round = config.collection && new GarbageRound(config.collection, world);
    this.repairs = config.repairs && new RoadRepair(config.repairs, world);
    this.concreting = config.concreting && new Concreting(config.concreting, world);
    this.checkpoints = config.checkpoints && new Checkpoints(config.checkpoints, world);
    this.construction = config.construction && new Construction(config.construction, world);
    const { repairs } = config;
    if (repairs && this.repairs) this.streets = new CrewStreets(repairs, world, this.repairs);
    if (repairs?.potholes && this.repairs)
      this.potholes = new Potholes({ ...repairs, potholes: repairs.potholes }, world, this.repairs);
  }

  step(dt: number, env: LifeEnv, zoom?: number, view?: LifeViewContext) {
    const { today, ahead = 0 } = env;
    if (today === undefined) {
      // Back from an earlier year they are there at once, as when the page opens.
      this.rested = Infinity;
      this.ahead = undefined;
    } else {
      this.rested = ahead === (this.ahead ?? ahead) ? this.rested + dt : 0;
      this.ahead = ahead;
    }
    // The garbage is of today, whatever month they show.
    this.round?.step(dt, env, zoom);
    const shown: WorksEnv =
      today === undefined || (!ahead && this.rested >= LEAP.rests)
        ? env
        : { ...env, today: today + ahead, since: today, flying: this.flying };
    this.repairs?.step(dt, shown, view);
    this.potholes?.step(dt, shown, view, this.leaps, zoom);
    this.streets?.step(shown);
    this.concreting?.step(dt, shown, view);
    // The night's, whatever month they show.
    this.checkpoints?.step(dt, env);
    this.construction?.step(dt, shown, view);
  }
  /** Whether the days fly by right now, on the way to a month that was picked. */
  get flying(): boolean {
    return this.rested < LEAP.rests;
  }
  /** What a vehicle does for the officers at a checkpoint. */
  dress(m: Mover, agent: VisibleAgent) {
    this.checkpoints?.dress(m, agent);
  }
  /** The streets where the crews work, the same object while they are as they were. */
  get asphalt(): CrewAsphalt | undefined {
    const asphalt = this.streets?.asphalt,
      slabs = this.concreting?.slabs ?? [];
    if (!slabs.length) return asphalt;
    if (this.laid?.asphalt !== asphalt || this.laid?.slabs !== slabs) {
      const { streets = [], patches = [] } = asphalt ?? {};
      const all = { streets, patches: Float64Array.from([...patches, ...slabs]) };
      this.laid = { asphalt, slabs, all };
    }
    return this.laid.all;
  }
  /** The crews that need a truck now (depot/). */
  *calls(): Generator<Call> {
    if (this.flying) return;
    if (this.repairs) yield* this.repairs.calls();
    if (this.concreting) yield* this.concreting.calls();
  }
  /** Whether a month was picked just now: whoever is in the way of a crew then is gone with it. */
  get leaps(): boolean {
    return this.rested < LEAP.clears;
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
    // They are under the crew and its heaps.
    this.potholes?.show(admitted, zoom, bounds);
    this.repairs?.show(admitted, zoom, bounds);
    this.concreting?.show(admitted, zoom, bounds);
    this.checkpoints?.show(admitted, zoom, bounds);
    this.construction?.show(admitted, zoom, bounds);
  }
  clear() {
    this.round?.clear();
    this.repairs?.clear();
    this.concreting?.clear();
    this.checkpoints?.clear();
    this.streets?.clear();
    this.potholes?.clear();
    this.construction?.clear();
    delete this.ahead;
    this.rested = Infinity;
  }
}
