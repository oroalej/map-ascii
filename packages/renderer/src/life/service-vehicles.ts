/**
 * Vehicles that the city sends to work on its streets: one drives in from outside the view, stops
 * by the curb with its hazard lights on, stays as long as the work takes, and drives on, until it is
 * out of sight again. In traffic it is a vehicle like any other. What is done at a stop is up to
 * whoever sent it (life/garbage-round.ts).
 */
import type { VehicleType } from '@atlas/shared';
import { BIRTHS, outsideView, viewRect, type LifeViewContext } from './births';
import { FILLET, MAX_TILE_AGENTS, STALL } from './config';
import { inTile } from './geometry';
import type { Narrow } from './narrows';
import type { Point } from './occupancy';
import { INTERACTIONS } from './interactions';
import type { CurbSpot } from './hailing';
import { between, hashString, random } from './random';
import {
  SERVICE_ROADS,
  ServiceRoads,
  type Curb,
  type Lane,
  type Place,
  type Street,
  type Way,
  sameStreet,
} from './service-roads';
import type { Mover, TileLife } from './simulate';
import { VEHICLES, type EmergencyCraft, type ServiceCraft } from './vehicles';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';

export type ServiceOrder = {
  /** Stable for as long as it is the same job; one vehicle to an id. */
  id: string;
  craft: ServiceCraft | EmergencyCraft | VehicleType;
  paint: number;
  /** Decides whatever is left to chance about it. */
  seed: number;
  /** It comes with its siren on (`isUrgent`), until it is let go at a stop, called off, or leaves. */
  siren?: true;
  /** Those of one `party` stop closer to each other than others do (`SERVICE.apart`). */
  party?: string;
  /** It comes in where another one did, right behind it: that one's `id`. */
  behind?: string;
  /**
   * Where to stop next, asked when it comes in, after each stop, and again where it could not stop as
   * told. Without a place it drives on and is asked again a moment later; `done` has it leave. When
   * it comes in, it may be asked for several ways in before one is free: go by `run.made`, not by how
   * often it is asked.
   */
  next(run: DrivingRun): ServiceStop | 'on' | 'done';
  /** Nobody comes: it is only looked once whether there is a way to its first stop, and then it is `done`. */
  scout?: true;
  /** Where it comes from and goes back to, [lng, lat], in view or not: it comes in and leaves on that side. */
  home?: readonly [number, number];
  /** It is waited for: rather than come in by a long way round it waits for room at the shortest one. */
  soon?: true;
};

/** From so many m to fewer than so many from a place, [lng, lat]. */
export type StopRange = Readonly<{ of: readonly [number, number]; from: number; to: number }>;
export type ServiceStop = {
  /** On a street, or beside it: it stops at the right-hand curb nearest to this, [lng, lat]. */
  at: readonly [number, number];
  /** Only where it is so far, m, from what it comes for. */
  off?: StopRange;
  /** How long it stands there, s. `Infinity`: until `release`. */
  seconds: number;
  /** How far from there it may stop at most, m, if it isn't `SERVICE.reach`. */
  within?: number;
  /** The way it has to stand, x east and y south, where the curb across the street won't do. */
  heading?: readonly [number, number];
  /** It only drives by, over this place on the street itself, the way that `heading` says. */
  through?: true;
  /** It stands in its lane there, on the street itself, the way that `heading` says: nobody can pull over. */
  lane?: true;
  /** It does so if it can't get to the curb after all. */
  orLane?: true;
  /** It is taken off the street there: a dead end will do. */
  leaves?: true;
};

/** A vehicle at its job. */
export type ServiceRun = {
  readonly id: string;
  readonly order: ServiceOrder;
  /**
   * Where it is by now: the tile it belongs to, and itself. Both can change from step to step, and
   * there is neither until it comes in.
   */
  life?: TileLife;
  mover?: Mover;
  /** On its way, or standing at its stop, for so many seconds by now. */
  stop?: ServiceStop;
  standing?: number;
  /** How many stops it has made. */
  made: number;
  /** Set by whoever sent it: of a garbage truck, its hopper is open; of others, they bring sacks. */
  loading?: boolean;
  /** The same: how fast it drives where nothing keeps it, m/s, if not as they usually do. */
  pace?: number;
  /** The same: once it has waited at a corner for long, those who haven't set off yet let it go (life/junctions.ts). */
  goes?: true;
  /** The same: whether it won't go along a street, in the direction it has. */
  shuns?: (street: Street) => boolean;
  /** The same: whether it goes along a street, in the direction it has, only if all else is far longer. */
  avoids?: (street: Street) => boolean;
  /**
   * Nothing more comes of this order: it has left for good; it never found a way in, or none to
   * where it was to go; or it was left behind, as the view had moved on or the street was closed.
   */
  over?: 'done' | 'no-way' | 'lost';
};
export type DrivingRun = ServiceRun & { life: TileLife; mover: Mover };

export type ServiceBody = {
  /** Its middle, m in its tile, its way, and its size. */
  x: number;
  y: number;
  hx: number;
  hy: number;
  length: number;
  width: number;
};
/** A curb ahead where a vehicle could stop. */
export type ServiceSpot = {
  /** On the curb, [lng, lat], and there in its tile, m. */
  at: [number, number];
  life: TileLife;
  x: number;
  y: number;
  /** The way of the street, and how far it is still to go there, m. */
  hx: number;
  hy: number;
  ahead: number;
  /** Nobody can pull over there: it stands in its lane beside this place in the middle of the street, [lng, lat]. */
  lane?: [number, number];
};

/**
 * What such a vehicle has of its own among the traffic (`Mover.service`): whose it is, and its
 * streets in the tile it comes to next (`RoadAhead.code`), as its route is by those of its own.
 */
export type ServiceState = Readonly<{
  id: string;
  next?: Readonly<{ life: TileLife; streets: readonly number[] }>;
  goes?: true;
}>;

export const SERVICE = Object.freeze({
  /**
   * How fast it drives where nothing keeps it, m/s: they go slowly from stop to stop. Any faster, and
   * one that comes straight through a crossroads can't stop at the first curb after it any more.
   */
  pace: [4, 4.4],
  /** The same with its siren on, until it is so near its curb, m, that it has to be able to stop there. */
  urgent: { pace: [9, 10], until: 35 },
  /**
   * With its siren on it isn't stopped by who stands at the curb: only by those who are so far
   * within its width, m. Others keep further off (`PEDESTRIAN.corridorPad`, life/config.ts).
   */
  brushes: 0.1,
  /** And where somebody is right before a corner of it for so many s, it backs up to go round them. */
  backs: 2.5,
  /**
   * It looks for a way in every so many s, at so many streets each time, for so long at most. If it
   * is to come `soon`, none that counts so many times the shortest will do for so many s; and by a
   * corner it comes in so many m farther out.
   */
  entry: { every: 0.5, ways: 16, within: 30, longer: 1.6, soon: 15, farther: [15, 30] },
  /** So far outside the view, m, nothing moves any more (`STEP_MARGIN_M`, life/world/shapes.ts). */
  still: 100,
  /** It keeps well within that, m, where it comes in and on its ways. */
  outside: 70,
  /** Told to drive on, it is asked again after so many s. */
  ask: 1,
  /** How far from the place it was sent to it may stop, m, and what each of them counts, in m of way. */
  reach: 60,
  off: 25,
  /** How far apart they stop, m, and those of one party. */
  apart: { others: 25, party: 12 },
  /**
   * A curb in view (`curbInView`) is so far inside of it at least, m, and counts so much for each m
   * that it is from the middle. The first one is so far within the edge: from there it works its way in.
   */
  inside: 4,
  inward: 0.4,
  edge: 45,
  /** One stands in its lane rather than at a curb that is so much farther off, m (`stopNear`). */
  pullsOver: 15,
  /** How hard it brakes for that, m/s², and it stands once it has no more than so much to go, m;
   * or `short` of it behind somebody who stands there; and at most so far past the curb that it
   * couldn't get to, m. */
  lane: { brakes: 1.6, there: 0.4, short: 1.5, over: 3, past: 15 },
  /** Without a way to where it is to go it looks again every so many s, and gives up after so long. */
  lost: { every: 3, within: 30 },
  /** It waits so long at most to get to a curb it has begun to pull over to, s. */
  arrival: 60,
  /**
   * What stops it for so long, s, on its way over to a curb or along a street, is there to stay. It
   * looks for another way before it would be gone for that (`STALL`).
   */
  walled: { curb: 3, street: STALL.terrainSeconds - 2 },
  /**
   * So many ways are tried for one past everything fixed. After it the streets go on for so many m at
   * least, or as far as they are known.
   */
  detours: 8,
  on: 600,
  /** Nearer to a corner than this, m, it is settled which way it goes there. */
  soon: 80,
  /**
   * Driving about, it knows its way so far ahead, m, or so many streets; a street in view it has not
   * been on is worth a way of so many m, and one is preferred to another by so much for no reason.
   */
  ahead: 150,
  streets: 8,
  roam: 600,
  whim: 40,
  /** What a way outside the view counts, as it does nothing there that anyone sees. */
  unseen: 3,
  /** What one counts where somebody has been stuck for so many s: they would only join them. */
  jam: { cost: 8, after: 20 },
  /** What a street that it would rather not take counts. */
  avoided: 5,
  /**
   * Out of sight for so long it is gone, s: when it leaves, when it is so far off that nothing moves
   * there, when it drives, and when it stands.
   */
  gone: { leaving: 4, far: 15, driving: 90, standing: 60 },
} as const);
/** Its own streams, apart from everyone else's. */
const SALT = 0x5e3d1c97;
const METERS_PER_DEGREE = 111_320;
const spotOf = (life: TileLife, spot: CurbSpot, ahead: number): ServiceSpot => ({
  at: tileToLngLat(life.tile, spot),
  life,
  x: spot.x / life.perMeter,
  y: spot.y / life.perMeter,
  hx: spot.hx,
  hy: spot.hy,
  ahead,
});

const metresTo = ([lng, lat]: readonly [number, number], there: readonly [number, number]) =>
  METERS_PER_DEGREE *
  Math.hypot((there[0] - lng) * Math.cos((lat * Math.PI) / 180), there[1] - lat);

type World = {
  lives(): Iterable<TileLife>;
  /** Whether it is in a tile that is only kept for a moment, out of view. */
  resting(m: Mover): boolean;
  owns(life: TileLife, p: Point): boolean;
  view(): LifeViewContext | undefined;
  /** Whether the pointer holds it. */
  held(m: Mover): boolean;
  narrows(): Iterable<Narrow>;
  /** As the traffic is now, this puts a vehicle in it, if there is room for it. */
  comingIn(): (life: TileLife, m: Mover) => boolean;
  takeAway(life: TileLife, m: Mover): void;
};

type Job = ServiceRun & {
  /** Its own chances. */
  rng: () => number;
  /** Seconds it has looked for a way in, or for one to its stop, and until it looks or asks again. */
  sought: number;
  wait: number;
  search?: {
    places: Place[];
    stop?: ServiceStop | 'on' | 'done';
    goals?: Curb[];
    open: { life: TileLife; mover: Mover; way: number; cost: number }[];
  };
  attempts: number;
  /** `pace` has set how fast it goes. */
  paced?: boolean;
  /** The curb it goes to, and whether it is pulling over to it, for so many s. */
  goal?: Curb;
  pulling?: number;
  /** An open-ended stop that has ended, whether or not it stands there yet. */
  released?: boolean;
  /** It had its siren on, and no longer needs it. */
  quiet?: true;
  /** It makes no more stops, and leaves; `no-way`, as it could not get to where it was to go. */
  leaving?: 'done' | 'no-way';
  /** The way it has planned, and where on it it is. */
  way?: Way & { life: TileLife; leg: number; to: number };
  /** When it was last on a street, in streets. */
  been: Map<string, number>;
  /** Seconds out of sight. */
  away: number;
  /** Where it came in. */
  entry?: Place;
};
type Driving = Job & { life: TileLife; mover: Mover };

export class ServiceVehicles {
  private readonly jobs = new Map<string, Job>();
  private readonly roads: ServiceRoads;
  /** Those that stop, or stand, in their lane, and how fast they may still be, m/s (`LifeEnv.slowed`). */
  readonly paces = new Map<Mover, number>();

  constructor(private readonly world: World) {
    this.roads = new ServiceRoads(
      (life, p) => world.owns(life, p),
      () => world.narrows(),
    );
  }
  get idle(): boolean {
    return !this.jobs.size;
  }
  /** Whether one of them is to come soon, or was and isn't gone yet. */
  get urgent(): boolean {
    for (const { order } of this.jobs.values()) if (order.soon) return true;
    return false;
  }

  /**
   * Sends one out. With an id that is still at its job, that one is meant. `from`: it doesn't come in,
   * as it is among the traffic already.
   */
  send(order: ServiceOrder, from?: { life: TileLife; mover: Mover }): ServiceRun {
    const running = this.jobs.get(order.id);
    if (running) return running;
    const job: Job = {
      id: order.id,
      order,
      made: 0,
      rng: random((hashString(`service/${order.id}`) ^ order.seed ^ SALT) >>> 0),
      sought: 0,
      wait: 0,
      attempts: 0,
      been: new Map(),
      away: 0,
    };
    this.jobs.set(order.id, job);
    if (from) {
      const out: Driving = Object.assign(job, from);
      from.mover.service = { id: order.id };
      from.mover.speed = this.paceOf(job) * from.life.perMeter;
      this.answer(out, order.next(out));
    }
    return job;
  }
  /** Those whose job is not over yet. */
  get(id: string): ServiceRun | undefined {
    return this.jobs.get(id);
  }
  /** The work at its stop is done: it drives on, or doesn't stay when it gets there. */
  release(id: string) {
    const job = this.jobs.get(id);
    if (job?.stop) job.released = true;
  }
  /** Called off: it goes, or never comes. */
  cancel(id: string) {
    const job = this.jobs.get(id);
    if (!job) return;
    if (!driving(job)) return this.end(job, 'done');
    this.leave(job, 'done');
  }
  /** Off the street at once, wherever it is. */
  remove(id: string) {
    const job = this.jobs.get(id);
    if (job) this.end(job, 'done');
  }
  clear() {
    for (const job of this.jobs.values()) this.end(job, 'lost');
  }

  /** Where its body is by now, once it has come in. */
  bodyOf(run: ServiceRun): ServiceBody | undefined {
    const { life, mover } = run;
    const body = life && mover && life.groundBodies(mover)[0];
    return (
      body && {
        x: body.x,
        y: body.y,
        hx: body.hx,
        hy: body.hy,
        length: body.length,
        width: body.width,
      }
    );
  }

  /** The curb it goes to, or stands at, once it knows. */
  goalOf({ id }: ServiceRun): ServiceSpot | undefined {
    const goal = this.jobs.get(id)?.goal;
    return goal && spotOf(goal.street.life, goal.spot, 0);
  }

  /** How far it still is to the curb it goes to, m along its way; none while it has no way there. */
  wayLeft({ id }: ServiceRun): number | undefined {
    const job = this.jobs.get(id);
    if (!job?.way || !job.goal || !driving(job)) return;
    const { street, at } = job.goal,
      { streets, leg, to } = job.way,
      next = streets.slice(leg + 1, to + 1);
    let gone = 0;
    for (const [i, place] of [this.roads.placeOf(job.life, job.mover), ...next].entries()) {
      // Behind it on its own street, or too near, it gets there once it has been round the block.
      if (i === next.length && place.street === street && place.at <= at)
        return gone + at - place.at;
      gone += this.roads.endOf(place.street, place.at) - place.at;
    }
    return;
  }

  /**
   * The first curb on its way where it could stop, in view, no nearer than `from` m and no farther
   * than `to` m from where it is, but for those that `skips`.
   */
  spotAhead(
    run: ServiceRun,
    from = 30,
    to = 60,
    skips?: (spot: ServiceSpot) => boolean,
  ): ServiceSpot | undefined {
    const job = this.jobs.get(run.id),
      view = this.world.view();
    if (!job || !driving(job) || !view) return;
    const here = this.roads.placeOf(job.life, job.mover);
    const legs = job.way ? job.way.streets.slice(job.way.leg + 1) : [];
    let gone = 0;
    for (const { street, at } of [here, ...legs]) {
      gone -= at;
      const end = this.roads.endOf(street, at),
        { step } = SERVICE_ROADS;
      // The same places each time, as whether there is room at one is known from then on.
      const first = Math.ceil(Math.max(at, from - gone) / step) * step;
      for (let there = first; there <= Math.min(end, to - gone); there += step) {
        const spot = this.roads.curbAt(street, there);
        if (!spot || this.taken(job, street.life, spot)) continue;
        if (this.outside(street.life, this.roads.pointAt(street, there), view)) continue;
        const found = spotOf(street.life, spot, gone + there);
        if (!skips?.(found)) return found;
      }
      gone += end;
      if (gone > to) return;
    }
  }

  /**
   * Whether one of a kind could stop there at all, going by the streets and what stands at their
   * curbs, and for one that is out already by who else is to stop there. Whether there is a way there
   * takes longer to find out (`ServiceOrder.scout`).
   */
  couldStop(
    stop: Omit<ServiceStop, 'seconds'>,
    craft: ServiceOrder['craft'],
    run?: Pick<ServiceRun, 'id'>,
  ): boolean {
    if (this.idle) this.roads.update(this.world.lives());
    const { at, off, within = SERVICE.reach } = stop,
      job = run && this.jobs.get(run.id);
    return this.curbsFor(stop, craft, job).some(
      (curb) => this.roads.roomAt(curb, true) || this.roads.curbBy(curb.street, at, within, off),
    );
  }

  /**
   * What the way of one that is among the traffic counts to a place to drive by, m; undefined if there
   * is none. For whoever chooses who is to be sent there (`send`, `from`).
   */
  wayFor(life: TileLife, mover: Mover, stop: ServiceStop): number | undefined {
    const view = this.world.view();
    if (!view) return;
    if (this.idle) this.roads.update(this.world.lives());
    return this.first({ life, mover } as Driving, this.goalsFor({} as Job, stop), view)?.way.cost;
  }

  /**
   * The curb in view where a `craft` could stop, but for those that `skips`: one that is easy to get
   * to from outside, or for `run` the one it gets to first, with what its way there counts as `ahead`.
   * None if there is no such curb, or no way to one.
   */
  curbInView(
    craft: ServiceOrder['craft'],
    skips: (spot: ServiceSpot) => boolean,
    run?: ServiceRun,
  ): ServiceSpot | undefined {
    const { roads, world } = this,
      view = world.view();
    if (!view) return;
    if (this.idle) roads.update(world.lives());
    const [w, s, e, n] = view.bounds,
      middle = [(w + e) / 2, (s + n) / 2] as const,
      job = run && this.jobs.get(run.id);
    const goals = roads
      .curbsIn((life) => viewRect(life, view, -SERVICE.inside), middle, VEHICLES[craft].width)
      .filter(({ street: { life }, spot }) => {
        if (job && this.taken(job, life, spot)) return false;
        return !skips(spotOf(life, spot, 0));
      });
    if (!job) {
      const high = ((n - s) * METERS_PER_DEGREE) / 2,
        ring = Math.max(
          0,
          Math.min(
            high,
            ((e - w) * METERS_PER_DEGREE * Math.cos((middle[1] * Math.PI) / 180)) / 2,
          ) - SERVICE.edge,
        );
      const goal = goals
        .sort((a, b) => Math.abs(a.off - ring) - Math.abs(b.off - ring))
        .find((goal) => roads.roomAt(goal, true));
      return goal && spotOf(goal.street.life, goal.spot, 0);
    }
    if (!driving(job)) return;
    while (goals.length) {
      const first = this.first(job, goals, view, SERVICE.inward);
      if (!first) return;
      const { goal, way } = first,
        ahead = way.cost - goal.off * SERVICE.inward;
      if (roads.roomAt(goal, true)) return spotOf(goal.street.life, goal.spot, ahead);
      goals.splice(goals.indexOf(goal), 1);
    }
    return;
  }
  /** The curb nearest to a place, up to so many m from it, where a `craft` could stop, but for those that `skips`. */
  curbNear(
    at: ServiceStop['at'],
    within: number,
    craft: ServiceOrder['craft'],
    skips: (spot: ServiceSpot) => boolean,
  ): ServiceSpot | undefined {
    const { roads } = this;
    if (this.idle) roads.update(this.world.lives());
    let best: ServiceSpot | undefined,
      off = Infinity;
    for (const { street } of roads.curbsNear(at, within, VEHICLES[craft].width))
      for (let by = 0; by <= street.length; by += SERVICE_ROADS.step) {
        const { x, y } = roads.pointAt(street, by),
          { life } = street;
        const far = metresTo(at, tileToLngLat(life.tile, { x: x * life.perMeter, y: y * life.perMeter })); // prettier-ignore
        if (far >= Math.min(off, within)) continue;
        const spot = roads.curbAt(street, by),
          found = spot && spotOf(life, spot, 0);
        if (found && !skips(found)) [best, off] = [found, far];
      }
    return best;
  }
  /**
   * The place nearest to one, up to so many m from it, where a `craft` could stop, but for those that
   * `skips`: a curb, or its lane where the nearest curb is so much farther off than that.
   */
  stopNear(
    at: ServiceStop['at'],
    within: number,
    craft: ServiceOrder['craft'],
    skips: (spot: ServiceSpot) => boolean,
  ): ServiceSpot | undefined {
    const curb = this.curbNear(at, within, craft, skips),
      off = curb ? metresTo(at, curb.at) - SERVICE.pullsOver : within;
    if (off <= 0) return curb;
    let best: ServiceSpot | undefined,
      least = off;
    for (const lane of this.roads.lanesNear(at, off, VEHICLES[craft].width)) {
      if (lane.off >= least) continue;
      const spot = this.beside(lane);
      if (skips(spot)) continue;
      [best, least] = [spot, lane.off];
    }
    return best ?? curb;
  }
  private beside({ street: { life }, spot, curb }: Lane): ServiceSpot {
    return { ...spotOf(life, { ...spot, ...curb }, 0), lane: tileToLngLat(life.tile, spot) };
  }
  /** Where one could stand that can't get on: in its lane right there, but not in anybody's way at a corner. */
  stopHere({ id }: ServiceRun): ServiceSpot | undefined {
    const job = this.jobs.get(id);
    if (!job || !driving(job) || job.pulling !== undefined || job.standing !== undefined) return;
    const { street, at } = this.roads.placeOf(job.life, job.mover);
    // What is right beside it, or behind it, it only gets to once it has been round the block.
    const lane = this.roads.laneAt({ street, at: at + this.brakesIn(job) });
    return lane && this.beside(lane);
  }
  /** How far on it can stand in its lane, m. */
  private brakesIn({ life, mover }: Driving): number {
    const v = (mover.v ?? 0) / life.perMeter;
    return (v * v) / (2 * SERVICE.lane.brakes) + 1;
  }
  /** The street that one is on, and the next on its way: for another one to go round what holds it there. */
  heldOn({ id }: ServiceRun): Street[] {
    const job = this.jobs.get(id),
      next = job?.way?.streets[job.way.leg + 1]?.street;
    if (!job || !driving(job)) return [];
    const { street } = this.roads.placeOf(job.life, job.mover);
    return next ? [street, next] : [street];
  }
  /** Whether one is to go from the first of two streets into the other. */
  turnsFrom({ id }: ServiceRun, [from, to]: readonly Street[]): boolean {
    const { streets, to: goal = 0 } = this.jobs.get(id)?.way ?? { streets: [] };
    return streets.some(
      ({ street }, i) =>
        i < goal &&
        !!from &&
        !!to &&
        sameStreet(street, from) &&
        sameStreet(streets[i + 1]!.street, to),
    );
  }
  /** Asks again where one is to stop that is on its way to a stop, though it isn't there yet. */
  askAgain({ id }: ServiceRun) {
    const job = this.jobs.get(id);
    if (job?.stop && job.pulling === undefined && job.standing === undefined) this.settle(job);
  }

  /**
   * Has one that is on its way ask for its next stop now, and choose its way there anew, even from the
   * corner it waits at. Whether it can: not once it has begun to go round that corner, nor if there is
   * no way there that counts for less than `most` m; it goes on as before then.
   */
  thinkAgain({ id }: ServiceRun, most: number = SERVICE.roam): boolean {
    const job = this.jobs.get(id);
    if (!job || !driving(job) || job.pulling !== undefined || job.standing !== undefined)
      return false;
    const { life, mover: m } = job;
    const view = this.world.view();
    if (!view || m.junctionRoute?.key || life.junctionTable?.granted(m)) return false;
    const { routing, next, junctionRoute } = m;
    if (routing) m.routing = { seed: routing.seed, turns: routing.turns };
    m.next = m.junctionRoute = undefined;
    const what = job.order.next(job),
      way =
        typeof what === 'object'
          ? this.wayTo(job, this.goalsFor(job, what), what)
          : this.wayOut(job, view);
    const good = !!way && way.cost < most;
    if (good) this.settle(job);
    else [m.routing, m.next, m.junctionRoute] = [routing, next, junctionRoute];
    return good;
  }
  /** Has one that can't get on at a corner go another way from there, if there is one: whether it does. */
  goesElsewhere(run: ServiceRun): boolean {
    const way = this.jobs.get(run.id)?.way,
      next = way?.streets[way.leg + 1]?.street,
      { shuns } = run;
    if (!next) return false;
    const { life, code } = next;
    run.shuns = (street) => (street.life === life && street.code === code) || !!shuns?.(street);
    if (this.thinkAgain(run)) return true;
    if (shuns) run.shuns = shuns;
    else delete run.shuns;
    return false;
  }
  /** A place to drive by so far on after another one, m, on the next street that isn't out of reach. */
  beyond(
    at: ServiceStop['at'],
    heading: NonNullable<ServiceStop['heading']>,
    metres: number,
  ): ServiceStop | undefined {
    const { roads } = this,
      view = this.world.view(),
      [start] = roads.placesAt(at, heading);
    if (!start || !view) return;
    const way = roads.way(start, [], (place, cost) =>
      place.street !== start.street &&
      cost + roads.endOf(place.street, place.at) - place.at > metres
        ? 0
        : undefined,
    );
    const { street, at: from } = way?.streets.at(-1) ?? start;
    if (street === start.street) return;
    const { life } = street,
      p = roads.pointAt(street, Math.min(roads.endOf(street, from) - 1, from + FILLET.maxM + 4));
    if (this.outside(life, p, view) > SERVICE.outside / 2) return;
    const { perMeter: pm } = life;
    return {
      at: tileToLngLat(life.tile, { x: p.x * pm, y: p.y * pm }),
      ...{ heading: [p.hx, p.hy], through: true, seconds: 0 },
    };
  }

  step(dt: number) {
    if (this.idle) return;
    const view = this.world.view();
    if (!view) return;
    const moved = this.roads.update(this.world.lives());
    for (const job of [...this.jobs.values()]) {
      if (!driving(job)) this.enter(job, dt, view);
      else if (this.find(job)) this.drive(job, dt, view, moved);
    }
    this.roads.rest();
  }

  private end(job: Job, over: NonNullable<ServiceRun['over']>) {
    if (driving(job) && over !== 'lost') this.world.takeAway(job.life, job.mover);
    if (job.mover) this.paces.delete(job.mover);
    job.over = over;
    job.stop = job.standing = undefined;
    this.jobs.delete(job.id);
  }

  // Coming in ---------------------------------------------------------------------------------

  /**
   * Looks for a street to come in by, out of sight, that leads to its first stop: at one of them each
   * step, as it takes a while, and by the nearest of a few it comes.
   */
  private enter(job: Job, dt: number, view: LifeViewContext) {
    job.sought += dt;
    job.wait -= dt;
    if (job.wait > 0) return;
    if (job.sought > SERVICE.entry.within) return this.end(job, 'no-way');
    // One that comes behind another comes in where that one did.
    const { behind } = job.order,
      first = behind && this.jobs.get(behind)?.entry;
    if (behind && !first) return;
    const search = (job.search ??= {
      places: first ? [first] : shuffled(this.waysIn(job, view), job.rng),
      open: [],
    });
    const place = search.places.pop();
    if (place && search.open.length < SERVICE.entry.ways) {
      const { life } = place.street,
        mover = this.driverBefore(job, place);
      if (!mover || !this.unseen(life, mover, view)) return;
      const trial: Driving = Object.assign(job, { life, mover });
      search.stop ??= job.order.next(trial);
      const { stop } = search;
      if (!search.goals && stop !== 'on' && stop !== 'done') {
        search.goals = this.goalsFor(job, stop);
        this.nearestLast(search.places, stop.at, job.order.home);
      }
      const way =
        stop !== 'done' &&
        this.past(
          trial,
          () =>
            search.goals
              ? this.wayTo(trial, search.goals, stop as ServiceStop)
              : this.wayAbout(trial, view),
          typeof stop === 'object' && !!stop.leaves,
        );
      if (way) {
        this.take(trial, way);
        const { home } = job.order;
        const more = home ? metresTo(home, tileToLngLat(life.tile, mover)) : 0;
        search.open.push({ life, mover, way: way.cost, cost: way.cost + more });
      } else if (this.roads.spent) search.places.push(place);
      Object.assign(job, NOWHERE);
      if (stop === 'done' || (way && job.order.scout)) this.end(job, 'done');
      return;
    }
    if (job.order.scout) return this.end(job, 'no-way');
    job.search = undefined;
    job.wait = SERVICE.entry.every;
    const comeIn = this.world.comingIn();
    const ways = search.open.sort((a, b) => a.cost - b.cost),
      waits = job.order.soon && job.sought < SERVICE.entry.soon;
    const shortest = Math.min(...ways.map(({ way }) => way));
    for (const { life, mover, way } of ways) {
      if (waits && way > SERVICE.entry.longer * shortest) {
        job.search = search;
        return;
      }
      if (!this.roads.lives.includes(life) || !this.unseen(life, mover, view)) continue;
      if (!comeIn(life, mover)) continue;
      const entry = this.roads.placeOf(life, mover);
      Object.assign(job, { life, mover, entry, sought: 0, wait: 0 });
      return this.answer(job as Driving, search.stop!);
    }
  }

  /**
   * Where streets come in. Nobody is ever let in at a corner: one that is to come soon starts
   * farther out there.
   */
  private waysIn(job: Job, view: LifeViewContext): Place[] {
    const { length, width } = VEHICLES[job.order.craft];
    const off = marginOf(view) + length / 2 + 1;
    const at = (more: number) =>
      this.roads.waysIn((life) => viewRect(life, view, off + more), width);
    const found = at(0);
    if (!job.order.soon) return found;
    const place = (it: Place) => {
      const { life } = it.street,
        mover = this.driverAt(job, it);
      const [lng, lat] = mover ? tileToLngLat(life.tile, mover) : [0, 0];
      return { it, lng, lat, free: !!mover && life.junctionIndex.canSpawnVehicle(mover) };
    };
    const all = found.map(place),
      corners = all.filter(({ free }) => !free);
    if (corners.length)
      for (const more of SERVICE.entry.farther)
        for (const one of at(more).map(place))
          if (corners.some(({ lng, lat }) => Math.hypot(one.lng - lng, one.lat - lat) * METERS_PER_DEGREE < 1.5 * more)) all.push(one); // prettier-ignore
    return all.flatMap(({ it, free }) => (free ? [it] : []));
  }

  /** Has the ways in that are the nearest to where it goes come first, from the end. */
  private nearestLast(places: Place[], to: ServiceStop['at'], home?: ServiceOrder['home']) {
    const off = (place: Place) => {
      const there = this.lngLatAt(place);
      return metresTo(to, there) + (home ? metresTo(home, there) : 0);
    };
    const offs = new Map(places.map((place) => [place, off(place)]));
    places.sort((a, b) => offs.get(b)! - offs.get(a)!);
  }

  private lngLatAt({ street, at }: Place): [number, number] {
    const { tile, perMeter } = street.life,
      { x, y } = this.roads.pointAt(street, at);
    return tileToLngLat(tile, { x: x * perMeter, y: y * perMeter });
  }

  /** One on that place of a street, or a little before it if that is in a corner, where nobody can come in. */
  private driverBefore(job: Job, { street, at }: Place): Mover | undefined {
    const { junctionIndex } = street.life;
    for (let from = at; from >= 0; from -= SERVICE_ROADS.look) {
      const mover = this.driverAt(job, { street, at: from });
      if (mover && junctionIndex.canSpawnVehicle(mover)) return mover;
    }
    return;
  }
  /** One on that place of a street, before it is among the traffic. */
  private driverAt(job: Job, { street, at }: Place): Mover | undefined {
    const { craft, paint, id } = job.order,
      { life, code, length } = street,
      back = !!(code & 1),
      speed = this.paceOf(job) * life.perMeter;
    return life.placeSeed(
      {
        service: { id },
        kind: 'vehicle',
        vehicle: craft,
        line: code >> 1,
        dir: back ? -1 : 1,
        from: 0,
        d: 0,
        speed,
        // On a call it is under way already.
        ...(job.order.siren && { siren: 'on' as const }),
        v: job.order.siren ? speed : 0,
        paint,
        lane: 0,
        pause: 0,
        rank: 0,
        x: 0,
        y: 0,
        hx: 1,
        hy: 0,
        routing: { seed: hashString(`${id}/${job.order.seed}`), turns: 0 },
      },
      (back ? length - at : at) * life.perMeter,
    );
  }
  /** How fast it drives where nothing keeps it, m/s. */
  private paceOf(job: Job): number {
    const { order, quiet, goal, pace } = job;
    if (pace !== undefined) return pace;
    const fast =
      order.siren && !quiet && !(goal && (this.wayLeft(job) ?? Infinity) < SERVICE.urgent.until);
    return between(random((order.seed ^ SALT) >>> 0), fast ? SERVICE.urgent.pace : SERVICE.pace);
  }
  /** It drives as fast, and goes before others at a corner, as whoever sent it has it do by now. */
  private hurry(job: Driving) {
    const { mover: m, life, goes } = job,
      paced = job.pace !== undefined;
    if (paced || job.paced) m.speed = this.paceOf(job) * life.perMeter;
    job.paced = paced;
    if (m.service && m.service.goes !== goes) {
      const { goes: _, ...service } = m.service;
      m.service = goes ? { ...service, goes } : service;
    }
  }
  /** Its siren goes with what it is at. */
  private sound(job: Driving) {
    const { mover: m, life } = job;
    if (!job.order.siren || (job.quiet && !m.siren)) return;
    if (job.quiet) {
      m.siren = undefined;
      m.creep = undefined;
    } else m.siren = job.standing === undefined ? 'on' : 'stands';
    m.speed = this.paceOf(job) * life.perMeter;
  }
  /** Whether one could come in there now: in a tile with room for it, and with nobody to see it. */
  private unseen(life: TileLife, m: Mover, view: LifeViewContext): boolean {
    const bodies = life.birthBodies(m);
    return (
      life.population < MAX_TILE_AGENTS &&
      inTile(m) &&
      this.world.owns(life, m) &&
      outsideView(life, bodies, view, marginOf(view)) &&
      !outsideView(life, bodies, view, SERVICE.outside)
    );
  }

  // On the way --------------------------------------------------------------------------------

  /** Which tile it is in by now. One that is in none of them has been left behind. */
  private find(job: Driving): boolean {
    const m = job.mover;
    if (this.roads.lives.includes(job.life) && job.life.movers.includes(m)) return true;
    const life = this.roads.lives.find((other) => other.movers.includes(m));
    if (life) {
      job.life = life;
      return true;
    }
    // It may come back with its tile, for a moment.
    if (this.world.resting(m)) return false;
    // A closed street has it wait out of sight for as long as that lasts, which is too long.
    for (const other of this.roads.lives) for (const hidden of other.residentMovers()) if (hidden === m) this.world.takeAway(other, m); // prettier-ignore
    this.end(job, 'lost');
    return false;
  }

  private drive(job: Driving, dt: number, view: LifeViewContext, moved: boolean) {
    this.goOn(job, dt, view, moved);
    if (!this.jobs.has(job.id)) return;
    this.hurry(job);
    this.sound(job);
  }
  private goOn(job: Driving, dt: number, view: LifeViewContext, moved: boolean) {
    const { life, mover: m } = job;
    if (this.world.held(m)) return;
    if (this.gone(job, dt, view)) return;
    if (this.atWork(job, dt)) return;
    if (!job.stop && !job.leaving) {
      job.wait -= dt;
      if (job.wait <= 0) this.answer(job, job.order.next(job));
      if (!this.jobs.has(job.id)) return;
    }
    if (job.goal && moved) {
      // Another tile has the curb by now, or knows of a nearer one.
      job.goal = undefined;
      job.way = undefined;
    }
    if (job.stop && !job.goal && (job.wait -= dt) <= 0) {
      job.way = undefined;
      job.wait = SERVICE.lost.every;
    }
    // Between it and what is behind them, whoever is in its way can't step aside either.
    if (m.siren === 'on' && (m.guardWait ?? 0) >= SERVICE.backs) life.askBack(m);
    if (walled(m, SERVICE.walled.street)) this.roads.close(this.roads.placeOf(life, m).street);
    if (this.offRoute(job)) this.plan(job, view);
    const { goal } = job,
      here = this.roads.placeOf(life, m);
    if (goal?.through && job.stop?.lane) {
      const left = goal.street === here.street ? goal.at - here.at : Infinity,
        there = !!job.way && job.way.leg >= job.way.to,
        stands = (m.v ?? 0) < 0.1 * life.perMeter;
      if (!there || left === Infinity) this.paces.delete(m);
      else if (left < -SERVICE.lane.over) this.giveUp(job);
      else if (left > SERVICE.lane[stands ? 'short' : 'there'])
        this.paces.set(m, Math.max(0.3, Math.sqrt(2 * SERVICE.lane.brakes * left)));
      else {
        this.paces.set(m, 0);
        job.standing = 0;
      }
    } else if (goal?.through) {
      // One that is behind it on its own street it has been by. Its way may still be sought, though.
      const there = !!job.way && job.way.leg >= job.way.to;
      if (there && goal.street === here.street && goal.at <= here.at) {
        job.made++;
        this.settle(job);
      }
    } else if (goal && goal.street === here.street) {
      const left = goal.at - here.at,
        // Round the block first, or it is still looking for the way there.
        around = !job.way || job.way.leg < job.way.to;
      // Someone may have parked there since.
      const free = this.roads.curbAt(goal.street, goal.at) && !this.taken(job, life, goal.spot);
      const now = !free
        ? 'missed'
        : // Not out of the corner yet, or on the straight stretch before the curb.
          around || here.at < FILLET.maxM || left > this.roads.straightBefore(goal.street)
          ? 'ahead'
          : life.scenes.pullOver(m, goal.spot, dt);
      if (now === 'pulling') job.pulling = 0;
      else if (now === 'missed') this.missed(job);
    } else if (job.stop && !goal) {
      job.sought += dt;
      if (job.sought > SERVICE.lost.within) this.leave(job, 'no-way');
    }
  }

  /** Whether it has been out of sight for long enough to be gone. */
  private gone(job: Driving, dt: number, view: LifeViewContext): boolean {
    const { life, mover } = job;
    const seen = inTile(mover) && !outsideView(life, life.groundBodies(mover), view, 0);
    job.away = seen ? 0 : job.away + dt;
    if (seen || job.away < this.patience(job, view)) return false;
    if (job.leaving) this.end(job, job.leaving);
    else {
      this.world.takeAway(life, mover);
      this.end(job, 'lost');
    }
    return true;
  }

  /** How long it can be out of sight before it is gone, s. */
  private patience(job: Driving, view: LifeViewContext): number {
    const { life, mover, leaving, standing, order } = job;
    const { gone } = SERVICE;
    if (leaving) return gone.leaving;
    // Whoever came on a call stays until they are let go: what they came for may well be in view.
    if (standing !== undefined) return order.siren ? Infinity : gone.standing;
    const at = { x: mover.x / life.perMeter, y: mover.y / life.perMeter };
    return this.outside(life, at, view) > SERVICE.still ? gone.far : gone.driving;
  }

  /** Pulling over, standing, and setting off again. Whether that is what it is at. */
  private atWork(job: Driving, dt: number): boolean {
    const { mover: m } = job,
      { scenes } = job.life;
    if (job.pulling === undefined && job.standing === undefined) return false;
    const service = scenes.services.get(m);
    if (job.standing !== undefined) {
      job.standing += dt;
      if ((service || job.stop!.lane) && job.standing < job.stop!.seconds && !job.released)
        return true;
      scenes.driveOn(m);
      job.made++;
      job.quiet = true;
      this.settle(job);
      return true;
    }
    if (service && !service.arriving) {
      job.pulling = undefined;
      job.standing = 0;
    } else {
      const stuck = walled(m, SERVICE.walled.curb);
      job.pulling = job.pulling! + dt;
      if (service && !stuck && job.pulling <= SERVICE.arrival) return true;
      if (stuck && job.goal) this.roads.closeCurb(job.goal);
      scenes.driveOn(m);
      this.missed(job);
    }
    return true;
  }

  private settle(job: Job) {
    if (job.mover) this.paces.delete(job.mover);
    job.stop = job.goal = job.pulling = job.standing = job.released = job.way = undefined;
    job.sought = job.wait = 0;
  }
  /** It can't pull over there: it stands in its lane instead, right there or as soon as it can. */
  private missed(job: Driving) {
    const { stop, goal, mover: m, life } = job;
    if (!stop?.orLane || !goal) return this.giveUp(job);
    const { street } = goal,
      here = this.roads.placeOf(life, m),
      at = Math.max(goal.at, here.at + this.brakesIn(job));
    const fits = at - goal.at <= SERVICE.lane.past && at < street.length - SERVICE_ROADS.lane;
    if (here.street !== street || !fits) return this.giveUp(job);
    const { x, y, hx, hy } = this.roads.pointAt(street, at),
      spot = { ...goal.spot, x: x * life.perMeter, y: y * life.perMeter, hx, hy };
    job.stop = { ...stop, at: tileToLngLat(life.tile, spot), heading: [hx, hy], lane: true };
    job.goal = { ...goal, at, spot, through: true };
    job.pulling = undefined;
  }
  /** It couldn't stop there; whoever sent it says what now. */
  private giveUp(job: Job) {
    this.settle(job);
    job.wait = SERVICE.ask;
  }
  private leave(job: Driving, how: NonNullable<Job['leaving']>) {
    job.quiet = true;
    job.life.scenes.driveOn(job.mover);
    this.settle(job);
    job.leaving ??= how;
  }
  private answer(job: Driving, what: ServiceStop | 'on' | 'done') {
    if (what === 'done') this.leave(job, 'done');
    else if (what === 'on') job.wait = SERVICE.ask;
    else {
      job.stop = what;
      job.goal = job.way = undefined;
      job.sought = 0;
      job.wait = SERVICE.lost.every;
    }
  }

  // Finding the way ---------------------------------------------------------------------------

  /** Whether another of them already has that part of the street, on either side of it. */
  private taken(job: Job, life: TileLife, spot: Point): boolean {
    const { party } = job.order;
    for (const other of this.jobs.values()) {
      const goal = other !== job && other.goal;
      if (!goal || !other.stop || goal.street.life !== life) continue;
      const apart = SERVICE.apart[party && other.order.party === party ? 'party' : 'others'];
      if (Math.hypot(goal.spot.x - spot.x, goal.spot.y - spot.y) < apart * life.perMeter)
        return true;
    }
    return false;
  }
  private goalsFor(job: Job, stop: ServiceStop): Curb[] {
    if ((stop.through || stop.lane) && stop.heading)
      return this.roads.placesAt(stop.at, stop.heading);
    return this.curbsFor(stop, job.order.craft, job);
  }
  private curbsFor(
    { at, within = SERVICE.reach, off, heading }: Omit<ServiceStop, 'seconds'>,
    craft: ServiceOrder['craft'],
    job?: Job,
  ): Curb[] {
    return this.roads
      .curbsNear(at, within, VEHICLES[craft].width, off)
      .filter(
        ({ street, spot }) =>
          !(heading && spot.hx * heading[0] + spot.hy * heading[1] <= 0) &&
          !(job && this.taken(job, street.life, spot)),
      );
  }

  /** Whether it has no plan, or has turned off it: somebody was in its way, or its tile changed. */
  private offRoute(job: Driving): boolean {
    const { way, life, mover: m } = job;
    if (!way || way.life !== life) return true;
    const code = m.line * 2 + (m.dir === 1 ? 0 : 1);
    if (way.streets[way.leg]?.street.code === code) return false;
    if (way.streets[way.leg + 1]?.street.code !== code) return true;
    way.leg++;
    // Driving about, it looks on ahead at every corner.
    return !job.goal;
  }

  private plan(job: Driving, view: LifeViewContext) {
    const { life, mover: m } = job;
    this.note(job);
    job.way = undefined;
    let way: Way | undefined,
      to = 0;
    if (job.stop) {
      const goals = this.goalsFor(job, job.stop),
        there = this.past(job, () => this.wayTo(job, goals, job.stop!), job.stop.leaves),
        last = there?.streets.at(-1);
      job.goal = goals.find(({ street }) => street === last?.street);
      way = there;
      if (there) to = there.streets.length - 1;
      // It settles on an exit there before it has its next stop.
      if (there) way = this.past(job, () => this.wayAbout(job, view, there)) ?? way;
    } else if (job.leaving) way = this.past(job, () => this.wayOut(job, view));
    if (!way && !this.roads.spent) way = this.past(job, () => this.wayAbout(job, view));
    if (this.roads.spent) return;
    way ??= this.wayAbout(job, view);
    job.way = { ...(way ?? { streets: [this.roads.placeOf(life, m)], cost: 0 }), life, leg: 0, to }; // prettier-ignore
    if (way) this.take(job, way);
  }
  private take({ id, life, mover: m, goes }: Driving, way: Way) {
    const [road] = life.scenes.roadsAhead(m, 0),
      streets = [...way.streets, ...(way.on ?? [])],
      next = streets.find(({ street }) => street.life !== life)?.street.life,
      there = streets.filter(({ street }) => street.life === next);
    m.service = {
      id,
      ...(next && { next: { life: next, streets: there.map(({ street }) => street.code) } }),
      ...(goes && { goes }),
    };
    if (road) life.scenes.takeRoad(m, { ...road, route: this.roads.exitsOf(streets) });
  }
  /** It is on this street now. */
  private note(job: Driving) {
    const { street } = this.roads.placeOf(job.life, job.mover);
    job.been.delete(this.nameOf(street));
    job.been.set(this.nameOf(street), (job.attempts += 1));
  }
  /** The same for either direction, and in every tile that has the whole of it. */
  private nameOf(street: Street): string {
    const { life, length } = street,
      { x, y } = this.roads.pointAt(street, length / 2);
    const [lng, lat] = tileToLngLat(life.tile, { x: x * life.perMeter, y: y * life.perMeter });
    return `${Math.round(lng * 2e4)}/${Math.round(lat * 2e4)}`;
  }

  /** The exits it still has before it of those it was told to take. */
  private told({ mover: { routing } }: Driving): readonly number[] {
    return routing?.route?.exits.slice(routing.turns - routing.route.from) ?? [];
  }
  /**
   * The exits it can no longer change its mind about: others go by them, and near a corner so does
   * where its lane runs.
   */
  private settled(job: Driving): readonly number[] {
    const { life, mover: m } = job,
      plan = m.routing?.plan?.exit;
    const exits = [...(m.junctionRoute?.exits ?? (plan === undefined ? [] : [plan]))],
      told = this.told(job);
    if (exits.some((exit, i) => told[i] !== undefined && told[i] !== exit)) return exits;
    const { street, at } = this.roads.placeOf(life, m);
    let left = street.length - at;
    for (let i = 0; i < told.length && left < FILLET.lookaheadM; i++) {
      exits[i] = told[i]!;
      left += this.roads.street(life, told[i]!).length;
    }
    return exits;
  }
  /** Those, and the rest of the way it has planned. */
  private planned(job: Driving): readonly number[] {
    const settled = this.settled(job),
      told = this.told(job);
    return told.length > settled.length && settled.every((exit, i) => told[i] === exit)
      ? told
      : settled;
  }

  /** How far outside the view a point is, m. */
  private outside(life: TileLife, { x, y }: Point, view: LifeViewContext): number {
    const [w, s, e, n] = view.bounds;
    const a = lngLatToTile(life.tile, w, n),
      b = lngLatToTile(life.tile, e, s);
    return Math.max(
      a.x / life.perMeter - x,
      x - b.x / life.perMeter,
      a.y / life.perMeter - y,
      y - b.y / life.perMeter,
      0,
    );
  }
  /** The streets where somebody other than it is stuck. */
  private jammed(but: Mover): Set<Street> {
    const jams = new Set<Street>();
    for (const life of this.roads.lives)
      for (const m of life.movers)
        if (m !== but && m.kind === 'vehicle' && (m.waiting ?? 0) > SERVICE.jam.after)
          jams.add(this.roads.placeOf(life, m).street);
    return jams;
  }
  /** Nothing moves far outside the view, so no way leads there; and what a way counts elsewhere. */
  private near(view: LifeViewContext, { mover, shuns, avoids }: Driving) {
    const jams = this.jammed(mover);
    return ({ street, at }: Place) => {
      const out = this.outside(street.life, this.roads.pointAt(street, this.roads.endOf(street, at)), view); // prettier-ignore
      if (out > SERVICE.outside || shuns?.(street)) return Infinity;
      const cost = jams.has(street) ? SERVICE.jam.cost : out > 0 ? SERVICE.unseen : 1;
      return avoids?.(street) ? cost * SERVICE.avoided : cost;
    };
  }

  /**
   * The way that `find` finds, or the next one if something fixed is in its way, or if it only leads
   * into a corner that nobody gets out of. None, too, if `roads.spent`: the next step goes on with it.
   */
  private past(job: Driving, find: () => Way | undefined, ends = false): Way | undefined {
    const leaves = this.leaves(job, this.world.view()!, false);
    const goesOn = (place: Place, cost: number) =>
      cost > SERVICE.on || this.roads.leavesMap(place)
        ? 0
        : job.leaving
          ? leaves(place)
          : undefined;
    for (let i = 0, last = ''; i < SERVICE.detours; i++) {
      const way = find(),
        end = way?.streets.at(-1);
      if (!end) return;
      const on = ends ? { ...way!, streets: [end] } : this.roads.way(end, [], goesOn),
        streets = [...way!.streets, ...(on?.streets.slice(1) ?? [])],
        codes = streets.map(({ street }) => street.code).join();
      // The same again, as it can't do otherwise any more.
      if (codes === last) return;
      if (!on) this.roads.close(end.street);
      else if (this.roads.clears(job.mover, streets))
        return { ...way!, on: this.soonAfter(end, on) };
      if (this.roads.spent) return;
      last = codes;
    }
    return;
  }

  /** The streets after the last of a way whose exits are settled by the time it gets there. */
  private soonAfter({ street, at }: Place, on: Way): Place[] {
    let left = this.roads.endOf(street, at) - at,
      count = 1;
    for (; count < on.streets.length && left < SERVICE.soon; count++) {
      const next = on.streets[count]!;
      left += this.roads.endOf(next.street, next.at) - next.at;
    }
    return on.streets.slice(1, count);
  }

  private wayTo(
    job: Driving,
    goals: Curb[],
    { at, within = SERVICE.reach, off }: ServiceStop,
  ): Way | undefined {
    while (goals.length) {
      const first = this.first(job, goals, this.world.view()!);
      if (!first) return;
      const { way, goal } = first;
      if (this.roads.roomAt(goal)) return way;
      // Another curb of that street then, or none of them.
      const other = this.roads.curbBy(goal.street, at, within, off);
      if (this.roads.spent) return;
      if (other) Object.assign(goal, other);
      else goals.splice(goals.indexOf(goal), 1);
    }
    return;
  }

  /** The curb with the cheapest way to it, and that way; what each counts for being `off`. */
  private first(
    job: Driving,
    goals: readonly Curb[],
    view: LifeViewContext,
    off: number = SERVICE.off,
  ): { goal: Curb; way: Way } | undefined {
    const { life, mover: m } = job,
      from = this.roads.placeOf(life, m),
      // What it needs to come over to the curb, and a little more for one it isn't on its way to yet:
      // or it would give that up right before it, where it looks again.
      room = life.scenes.curbReach(m) + (job.goal ? 0 : INTERACTIONS.stopPad);
    const best = ({ street, at }: Place) => {
      const over = street === from.street && at === from.at ? Math.max(at, FILLET.maxM) + room : at;
      let found: { goal: Curb; cost: number } | undefined;
      for (const goal of goals) {
        if (goal.street !== street || goal.at < (goal.through ? at : over)) continue;
        const cost = goal.at - at + goal.off * off;
        if (cost < (found?.cost ?? Infinity)) found = { goal, cost };
      }
      return found;
    };
    const settled = this.settled(job),
      way = this.roads.way(from, settled, (at) => best(at)?.cost, this.near(view, job)),
      goal = way && best(way.streets.at(-1)!)?.goal;
    return goal && { goal, way };
  }

  /**
   * How far it is along a street until one is out of the view, m, if that is before its end, and by how
   * much that is a detour if it has a home to go to: never less than 0, and small, or the search for
   * the way out would go through every street.
   */
  private leaves(job: Driving, view: LifeViewContext, homeward = true) {
    const [west, south, east, north] = view.bounds,
      home = homeward ? job.order.home : undefined,
      here = home && metresTo(home, tileToLngLat(job.life.tile, job.mover)),
      nearest = here === undefined ? 0 : here - metresTo([west, south], [east, north]),
      clear = VEHICLES[job.order.craft].length + 5;
    return ({ street, at }: Place) => {
      const end = this.roads.endOf(street, at);
      for (let there = at; there <= end; there += 5)
        if (this.outside(street.life, this.roads.pointAt(street, there), view) >= clear)
          return (
            there -
            at +
            (home ? Math.max(0, metresTo(home, this.lngLatAt({ street, at: there })) - nearest) : 0)
          );
      return;
    };
  }
  /** Out of the view, the nearest way. */
  private wayOut(job: Driving, view: LifeViewContext): Way | undefined {
    const from = this.roads.placeOf(job.life, job.mover);
    const { shuns } = job,
      pass = shuns && (({ street }: Place) => (shuns(street) ? Infinity : 1));
    return this.roads.way(from, this.settled(job), this.leaves(job, view), pass);
  }

  /** About the streets in view, first those it has not been on; after `first`, if it goes that way. */
  private wayAbout(job: Driving, view: LifeViewContext, first?: Way): Way | undefined {
    const near = this.near(view, job),
      names = new Set(job.been.keys());
    let way = first,
      gone = 0;
    for (const { street } of first?.streets ?? []) names.add(this.nameOf(street));
    const fresh = ({ street, at }: Place) => {
      const name = this.nameOf(street);
      if (names.has(name) || this.roads.deadEnd(street, at)) return;
      if (this.hidden({ street, at }, view)) return;
      // From one that leads out of the view it would have to come back.
      const end = this.roads.pointAt(street, this.roads.endOf(street, at)),
        back = this.outside(street.life, end, view) * SERVICE.unseen;
      return back + SERVICE.whim * random(hashString(`${job.order.seed}/${name}`))();
    };
    let start = first?.streets.at(-1) ?? this.roads.placeOf(job.life, job.mover),
      settled = first ? (first.streets.length > 1 ? [] : this.settled(job)) : this.planned(job);
    for (let i = 0; i < SERVICE.streets; i++) {
      const next = this.roads.way(start, settled, fresh, near);
      if (!next || next.cost > SERVICE.roam) break;
      way = way
        ? {
            streets: [...way.streets, ...next.streets.slice(1)],
            cost: way.cost + next.cost,
          }
        : next;
      start = next.streets.at(-1)!;
      settled = [];
      names.add(this.nameOf(start.street));
      if ((gone += next.cost) > SERVICE.ahead) break;
    }
    return way ?? this.wayAgain(job, view, near);
  }
  /** Whether a street is outside the view for the most part. */
  private hidden({ street, at }: Place, view: LifeViewContext): boolean {
    const middle = this.roads.pointAt(street, (at + this.roads.endOf(street, at)) / 2);
    return this.outside(street.life, middle, view) > 0;
  }
  /** Where it has been everywhere: the street in view it was on the longest ago. */
  private wayAgain(
    job: Driving,
    view: LifeViewContext,
    near: (place: Place) => number,
  ): Way | undefined {
    const when = [...job.been.keys()],
      from = this.roads.placeOf(job.life, job.mover);
    return this.roads.way(
      from,
      this.planned(job),
      (place) => {
        if (place.street === from.street) return;
        const ago = Math.max(0, when.indexOf(this.nameOf(place.street))) * SERVICE.whim;
        const blind = this.roads.deadEnd(place.street, place.at) || this.hidden(place, view);
        return ago + (blind ? SERVICE.roam : 0);
      },
      near,
    );
  }
}

const marginOf = (view: LifeViewContext) => Math.max(BIRTHS.margin, view.spawnMarginM);
/** In an order of its own chances. */
function shuffled<T>(all: T[], rng: () => number): T[] {
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  return all;
}
const NOWHERE = { life: undefined, mover: undefined };
const walled = (m: Mover, seconds: number) => (m.terrainWait ?? 0) > seconds;
const driving = (job: Job): job is Driving => !!job.life && !!job.mover;
