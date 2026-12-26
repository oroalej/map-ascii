/**
 * The roads department's trucks (SPEC.md §4 "The roads department's yard"): they bring gravel to the
 * crews that dig up a street, take the old street away, and fetch the branches of a storm. On the
 * streets one is a service vehicle (life/service-vehicles.ts) that comes from the side where the yard
 * is. In view of the yard itself it leaves its bay there, is loaded, drives out, and comes back.
 * The power company's yard has the trucks that mend its lines (life/line-repair.ts), and works the
 * same way. Which yards there are says the city's pack. Only in today's city.
 */
import { bandVisibility, type Depot, type DialogueWork, type EmojiMood } from '@atlas/shared';
import type { Pose } from '../../fields/way';
import type { Spot } from '../../fields/land';
import { apart } from '../../math';
import { lngLatToTile, tileToLngLat } from '../../raster/tile-space';
import { Bubbles, type Talk } from '../bubbles';
import { LIFE_ZOOM } from '../config';
import type { CrashWorld } from '../crash';
import { LifeLine } from '../geometry';
import type { LngLatBounds } from '../procession';
import { drawSeedOf, hashString, sample } from '../random';
import type { DrivingRun, ServiceOrder, ServiceRun, ServiceStop, ServiceVehicles } from '../service-vehicles'; // prettier-ignore
import type { LifeEnv, Mover, TileLife, VisibleAgent } from '../simulate';
import type { TapReply } from '../tap';
import { Paint } from '../vehicles';
import type { Call } from './calls';
import type { Haul } from './haul';
import { Loader, LOADS } from './loader';
import { Plan, type Bay } from './plan';
import { Rig } from './rig';

export const DEPOT = {
  /** The yard is at work from so far out of view on, m, and all of it is over after so long, s. */
  near: 60,
  gone: 12,
  /** Zoomed out further than this no truck is sent. */
  zoom: 16,
  /** So many are out at a time; who needs one gets it so soon, and again after so long, s. */
  out: 2,
  asks: 2,
  first: 4,
  again: 260,
  /** One that finds no way to who needs it gives up after so long, s. */
  tries: 90,
  /** With nobody who needs one, one leaves the yard after so long, s, and is back after so long. */
  rounds: [28, 70],
  away: [25, 60],
  /** How fast they drive, to a line that is down until so many m before it, slowly by a crew, and while one has to wait at the yard or stands beside a crew, m/s. */
  pace: 4.2,
  hurries: 8,
  calms: 35,
  slows: 2,
  creeps: 0.05,
  /** So near a crew it slows down, m, and there it stands, s; at a branch, longer, and so far from it at most, m. */
  comes: 22,
  there: 4.5,
  stands: 9,
  lifts: 15,
  beside: 16,
  /** It leaves the street within so many m of where it turns off, waits so far before that, and turns only while nobody else drives nearer than this. */
  within: 3,
  waits: 24,
  clears: 13,
  joins: 20,
  /** None sets off while one that comes back is nearer than this. */
  yields: 70,
  /** How often one tries to get back among the traffic, s, and after how many times it is given up; and how long one that is sent for waits in its bay for another to be out of its way, s. */
  retry: 0.5,
  holds: 25,
  stuck: 120,
  /** One says or shows something as often as this, 0-1. */
  says: 0.7,
  /** How much dust one raises, beside a car on a dirt road. */
  dust: 0.7,
} as const;
const METERS_PER_DEGREE = 111_320;
const LABELS = {
  starts: 'starting its engine',
  under: 'going to be loaded',
  loaded: 'being loaded',
  waits: 'waiting to leave the yard',
  out: 'leaving the yard',
  gone: 'leaving the yard',
  in: 'back in the yard',
  backs: 'backing into its place',
  home: 'in the yard',
} as const;
const NAMES = {
  dumptruck: 'Dump truck',
  grader: 'Road grader',
  excavator: 'Excavator',
  bulldozer: 'Bulldozer',
  roller: 'Road roller',
  linetruck: 'Repair truck',
} as const;
const THINGS = {
  gravel: 'Gravel',
  sand: 'Sand',
  blocks: 'Concrete blocks',
  bars: 'Steel bars',
  hut: 'Guard house',
  floodlight: 'Floodlight',
  reels: 'Reels of wire',
  poles: 'Concrete poles',
  transformers: 'Transformers',
} as const;
/**
 * Who goes out from a yard, and how many of these do; the rest are the second kind, which leaves as it
 * is. What they are loaded with, by whom, and in how many goes.
 */
const FLEETS = {
  roads: { crafts: ['dumptruck', 'grader'], first: 0.6, load: 'gravel', goes: LOADS.buckets, loader: 'excavator', named: 'Excavator', paint: Paint.yellow },
  power: { crafts: ['linetruck', 'linetruck'], first: 1, load: 'reel', goes: 2, loader: 'linetruck', named: 'Crane truck', paint: Paint.white },
} as const; // prettier-ignore

/** What it needs of the world (life/world/works.ts `depotWorld`). */
export type DepotWorld = Pick<
  CrashWorld,
  'tiles' | 'takeOver' | 'handBack' | 'forget' | 'view' | 'owns'
> & {
  readonly service: Pick<
    ServiceVehicles,
    'send' | 'cancel' | 'remove' | 'release' | 'thinkAgain' | 'wayLeft' | 'bodyOf'
  >;
  /** Who needs a truck now, and tells them how far that is: on its way, or there. */
  calls(): Iterable<Call>;
  tell(call: Call, truck: 'comes' | 'there'): void;
};

type LngLat = readonly [number, number];
/** A place on a street, `on` its middle, going one way: so many m along it. */
type Lane = { life: TileLife; line: number; dir: 1 | -1; at: number; on: LngLat };
type Craft = 'dumptruck' | 'grader' | 'linetruck';
type Trip = {
  id: string;
  craft: Craft;
  /** Who it is for; without them it only drives out of view and comes back. */
  call?: Call | undefined;
  /** What else it was sent to do, by whoever asked for one (`lends`). */
  errand?: Errand & { lent: Lent };
  /** Whether it has been there, or can't get there: it tries twice. */
  done: boolean;
  again?: true;
  hauls: Haul | undefined;
  /** On the streets, or away for so many s more. */
  run?: ServiceRun | undefined;
  away?: number;
  /** How long it has been on its way, and beside whom it is for, s. */
  age: number;
  there: number;
  /** It goes back to the yard, into this bay, which nobody else gets. */
  back?: boolean;
  bay?: Bay | undefined;
};

/** Where one goes that somebody asked for, and how it does; its `run` is there once it is on the streets. */
type Errand = Pick<ServiceOrder, 'id' | 'next'>;
export type Lent = { run?: ServiceRun };

/** The machines in view of the yard. */
class Yard {
  readonly plan: Plan;
  readonly box: LngLatBounds;
  readonly loader: Loader;
  readonly fleet: (typeof FLEETS)[keyof typeof FLEETS];
  /** The bays that nobody is in, and what lies on the trucks in the others. */
  readonly empty = new Set<Bay>();
  readonly left = new Map<Bay, Haul>();
  rigs: { rig: Rig; trip: Trip }[] = [];
  constructor(
    readonly depot: Depot,
    readonly seed: number,
  ) {
    this.plan = new Plan(depot);
    this.fleet = FLEETS[depot.serves ?? 'roads'];
    this.loader = new Loader(this.plan.digger, this.plan.heap, seed, this.fleet.goes);
    const [lngs, lats] = [0, 1].map((axis) => depot.yard.map((at) => at[axis]!)) as [number[], number[]]; // prettier-ignore
    this.box = [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
  }
}

export class DepotWork {
  private yard: Yard;
  /** Whether the yard is near enough to the view. */
  private near = false;
  private readonly seed: number;
  private trips: Trip[] = [];
  private readonly served = new Map<string, number>();
  private readonly bubbles: Bubbles;
  private time = 0;
  private gone = 0;
  private sent = 0;
  private asks: number = DEPOT.first;
  private wait: number | undefined;
  private joining = 0;
  private tried = 0;

  constructor(
    readonly depot: Depot,
    private readonly world: DepotWorld,
  ) {
    this.seed = hashString(`depot/${depot.id}`) >>> 0;
    this.yard = new Yard(depot, this.seed);
    this.bubbles = new Bubbles('depot');
  }

  step(
    dt: number,
    { today, minutes, windPreset }: Pick<LifeEnv, 'today' | 'minutes' | 'windPreset'>,
    zoom = Infinity,
  ) {
    if (today === undefined || minutes === undefined) return this.clear();
    this.time += dt;
    const { yard } = this;
    const near = this.inReach(yard);
    this.gone = near ? 0 : this.gone + dt;
    if (near && !this.near) this.opens(yard, this.works(yard, minutes, windPreset));
    else if (!near && this.near && this.gone > DEPOT.gone) this.shut();
    if (near) this.near = true;
    if (zoom >= DEPOT.zoom) this.answers(dt);
    for (const trip of [...this.trips]) this.follow(trip, dt);
    if (this.near) {
      const works = this.works(yard, minutes, windPreset);
      if (works && zoom >= DEPOT.zoom) this.rounds(yard, dt);
      this.drives(yard, dt, works);
    }
  }
  /** Where they come from and go back to: the gate. */
  private get home(): LngLat {
    const [lng, lat] = this.depot.in;
    return [lng, lat];
  }
  private works({ depot: { hours } }: Yard, minutes: number, wind: LifeEnv['windPreset']) {
    return minutes >= hours[0] * 60 && minutes < hours[1] * 60 && wind !== 'storm';
  }
  private between([least, most]: readonly [number, number], tag: number) {
    return least + (most - least) * sample(this.seed, this.sent, tag);
  }
  private inReach({ box }: Yard): boolean {
    const view = this.world.view();
    if (!view) return false;
    const [west, south, east, north] = view.bounds,
      off = DEPOT.near / METERS_PER_DEGREE;
    return box[0] < east + off && box[2] > west - off && box[1] < north + off && box[3] > south - off; // prettier-ignore
  }

  /** As one comes there they are at it: a truck is being loaded, or has just been. */
  private opens(yard: Yard, works: boolean) {
    if (!works || this.out >= DEPOT.out) return;
    const trip = this.trip(yard.fleet.crafts[0]);
    if (!this.sends(yard, trip, 'loaded')) this.drop(trip);
  }
  private trip(craft: Craft, call?: Call): Trip {
    const id = `depot/${this.seed}/${++this.sent}`;
    const trip: Trip = { id, craft, call, done: !call, hauls: undefined, age: 0, there: 0 };
    this.trips.push(trip);
    return trip;
  }
  /** How many are in the yard or on the streets now. */
  private get out() {
    return this.trips.filter(({ away }) => away === undefined).length;
  }
  private drop(trip: Trip) {
    this.trips = this.trips.filter((one) => one !== trip);
  }

  // Who needs one -----------------------------------------------------------------------------

  /** Sends one to whoever in view needs it: from its bay, or in from the side where the yard is. */
  private answers(dt: number) {
    if ((this.asks -= dt) > 0) return;
    this.asks = DEPOT.asks;
    this.callsOff();
    const { world, served, time, yard } = this,
      view = world.view();
    if (!view || this.out >= DEPOT.out) return;
    const [west, south, east, north] = view.bounds;
    for (const call of world.calls()) {
      const [lng, lat] = call.at;
      if (lng < west || lng > east || lat < south || lat > north) continue;
      const key = keyOf(call);
      if ((served.get(key) ?? -Infinity) > time - DEPOT.again) continue;
      // While one drives about in the yard the next one waits.
      if (this.near && yard.rigs.length) return;
      for (const [one, at] of served) if (at <= time - DEPOT.again) served.delete(one);
      served.set(key, time);
      const trip = this.trip('dumptruck', call);
      world.tell(call, 'comes');
      if (this.near && this.sends(yard, trip, call.takes ? 'bay' : 'under')) return;
      trip.hauls = call.takes ? undefined : call.hauls;
      return this.launches(trip);
    }
  }
  /**
   * One goes where it is asked to, stop by stop, and then comes home: from the yard if that is in view,
   * the one that is about to leave anyway if there is one, or else from the side where the yard is.
   */
  lends(errand: Errand): Lent {
    const { yard, near } = this,
      lent: Lent = {};
    const ready = yard.rigs.find(({ rig, trip }) => !trip.errand && ['starts', 'under', 'loaded', 'waits', 'out'].includes(rig.part)); // prettier-ignore
    const trip = ready?.trip ?? this.trip(yard.fleet.crafts[0]);
    Object.assign(trip, { id: errand.id, errand: { ...errand, lent }, done: false });
    // While another one drives in, it waits for that in its bay, but not for long.
    if (near && !ready) trip.away = DEPOT.holds;
    else if (!ready) this.launches(trip);
    return lent;
  }
  /** Nobody waits for it any more: it goes home, or for a drive if it hasn't left yet. */
  recalls(id: string) {
    const trip = this.trips.find((one) => one.id === id);
    if (!trip?.errand || trip.done) return;
    if (trip.away !== undefined && !trip.bay) return this.drop(trip);
    trip.done = true;
    if (trip.run && !this.world.service.thinkAgain(trip.run)) this.world.service.cancel(id);
  }
  /** Whoever is on its way to someone who no longer needs it doesn't stop there. */
  private callsOff() {
    const { world, trips } = this;
    const onTheirWay = trips.filter(({ call, done, there, run }) => call && !done && !there && run?.standing === undefined); // prettier-ignore
    if (!onTheirWay.length) return;
    const wanted = new Set([...world.calls()].map(keyOf));
    for (const trip of onTheirWay) {
      if (wanted.has(keyOf(trip.call!))) continue;
      trip.done = true;
      if (trip.run?.mover && !world.service.thinkAgain(trip.run)) world.service.release(trip.id);
    }
  }
  /** Out on the streets, from the yard's gate or from out of view. */
  private launches(trip: Trip, from?: { life: TileLife; mover: Mover }) {
    trip.run = this.world.service.send(this.order(trip), from);
    if (trip.errand && !trip.done) trip.errand.lent.run = trip.run;
  }
  private order(trip: Trip) {
    const { id, craft } = trip,
      seed = hashString(id) >>> 0;
    return {
      ...{ id, craft, seed, paint: this.yard.fleet.paint },
      ...(trip.errand && { soon: true as const }),
      // In view of the yard they come from there, or from wherever they have been.
      ...(!this.near && { home: this.home }),
      next: (run: DrivingRun) => this.next(trip, run),
    };
  }
  /** First to whoever it is for, then home, or out of view if that isn't there. */
  private next(trip: Trip, run: DrivingRun): ServiceStop | 'on' | 'done' {
    const { made } = run;
    const { call, errand } = trip;
    if (errand && !trip.done) {
      const to = errand.next(run);
      if (to !== 'done') return to;
      trip.done = true;
    }
    if (made && call && !trip.back) trip.done = true;
    if (call && !trip.done && trip.age < DEPOT.tries) {
      const { at, beside } = call;
      return beside
        ? this.passing(at, beside)
        : { at, off: { of: at, from: 0, to: DEPOT.beside }, seconds: DEPOT.lifts };
    }
    trip.done = true;
    const { yard } = this;
    if (!this.near || !this.bayFor(yard, trip)) return 'done';
    // One that has only just left it goes for good, and is back in a while.
    if (!call && !errand && !trip.back) return 'done';
    trip.back = true;
    const { at, way } = yard.plan.in;
    return this.passing(yard.plan.lngLat(at), way);
  }
  /** By a place on a street, that way: such a stop is on the middle of it. */
  private passing(at: LngLat, way: LngLat): ServiceStop {
    return { at: this.laneAt(at, way)?.on ?? at, heading: way, through: true, seconds: 0 };
  }

  /** One of them on the streets, or away. */
  private follow(trip: Trip, dt: number) {
    const { world, yard } = this,
      { run, call } = trip;
    if (trip.away !== undefined) {
      if (trip.errand && !trip.bay && this.near && !yard.rigs.length && this.sends(yard, trip, 'bay')) return void delete trip.away; // prettier-ignore
      if ((trip.away -= dt) > 0) return;
      delete trip.away;
      Object.assign(trip, { back: trip.done, age: 0 });
      // Whoever sent it on an errand knows it by its name.
      if (trip.done || !trip.errand) trip.id += trip.done ? '/back' : '/again';
      return this.launches(trip);
    }
    if (!run) return;
    trip.age += dt;
    if (run.over) {
      trip.run = undefined;
      // Its bay is empty: it comes back to it from wherever it went, and with nothing on it.
      if (trip.again || trip.errand) trip.done = true;
      trip.again = true;
      if (trip.done) trip.hauls = undefined;
      if (this.near && this.bayFor(yard, trip)) trip.away = this.between(DEPOT.away, 4);
      else this.drop(trip);
      return;
    }
    const { life, mover } = run;
    if (!life || !mover) return;
    if (trip.hauls) mover.hauls = trip.hauls;
    else delete mover.hauls;
    const hurries = trip.errand && !trip.done && (world.service.wayLeft(run) ?? Infinity) > DEPOT.calms; // prettier-ignore
    run.pace = hurries ? DEPOT.hurries : DEPOT.pace;
    if (trip.back) return this.comesHome(trip, run as DrivingRun);
    if (!call || trip.done) return;
    world.tell(call, run.standing === undefined ? 'comes' : 'there');
    const { beside, takes, hauls } = call;
    if (!beside) {
      if ((run.standing ?? 0) > DEPOT.lifts * 0.6) trip.hauls = hauls;
      return;
    }
    // Slowly along what is dug up, and there it stands for a moment.
    const left = world.service.wayLeft(run) ?? Infinity;
    if (left < DEPOT.comes) run.pace = DEPOT.slows;
    if (left > DEPOT.there) return;
    if (!trip.there) this.remark(mover, 'thumbs', takes ? undefined : 'gravel-here');
    trip.there += dt;
    if (trip.there > DEPOT.stands * 0.6) trip.hauls = takes ? hauls : undefined;
    if (trip.there < DEPOT.stands) run.pace = DEPOT.creeps;
  }

  // The yard ----------------------------------------------------------------------------------

  /** The bay that it left, or an empty one that nobody comes back to: it is kept for it from now on. */
  private bayFor({ plan, empty }: Yard, trip: Trip): Bay | undefined {
    const kept = new Set(this.trips.map(({ bay }) => bay));
    return (trip.bay ??= plan.bays.find((bay) => bay.craft === trip.craft && empty.has(bay) && !kept.has(bay))); // prettier-ignore
  }
  /** Has one leave its bay; false if none can. */
  private sends(yard: Yard, trip: Trip, from: 'bay' | 'under' | 'loaded'): boolean {
    const { plan, empty, rigs, left } = yard;
    // One that still has something on its bed goes last.
    const all = plan.bays.filter((bay) => bay.craft === trip.craft && !empty.has(bay));
    const free = all.filter((bay) => !left.has(bay)),
      bays = free.length ? free : all;
    const bay = bays[Math.floor(sample(this.seed, this.sent, 6) * bays.length)];
    const mover = bay && this.driver(yard, trip);
    if (!mover) return false;
    empty.add(bay);
    trip.bay = bay;
    left.delete(bay);
    rigs.push({ rig: new Rig(mover, plan, bay, trip.craft, undefined, from), trip });
    return true;
  }
  private rounds(yard: Yard, dt: number) {
    this.wait ??= this.between(DEPOT.rounds, 3);
    if ((this.wait -= dt) > 0) return;
    this.wait = undefined;
    if (yard.rigs.length || this.trips.length >= DEPOT.out) return;
    const { crafts, first } = yard.fleet,
      one = sample(this.seed, this.sent, 7) < first;
    const trip = this.trip(crafts[one ? 0 : 1]);
    if (!this.sends(yard, trip, one ? 'under' : 'bay')) this.drop(trip);
  }

  /** Those in the yard, one after the other, and the excavator. */
  private drives(yard: Yard, dt: number, works: boolean) {
    const { rigs, loader, plan } = yard;
    for (const one of rigs) {
      const { rig, trip } = one,
        was = rig.part;
      rig.step(dt);
      if (rig.part !== was && rig.part === 'backs') this.remark(rig.mover, 'slowly', 'backing-up');
      if (rig.part !== 'home') continue;
      yard.empty.delete(rig.bay);
      if (rig.hauls) yard.left.set(rig.bay, rig.hauls);
      this.world.forget(rig.mover);
      this.drop(trip);
    }
    yard.rigs = rigs.filter(({ rig }) => rig.part !== 'home');
    const loaded = rigs.find(({ rig }) => rig.part === 'loaded')?.rig;
    const full = loader.step(dt, loaded && plan.loads, works);
    if (loaded && loader.given) loaded.hauls = yard.fleet.load;
    if (loaded && full) {
      loaded.full();
      this.remark(loaded.mover, 'thumbs', 'loaded');
    }
    const next = rigs.find(({ rig }) => rig.part === 'waits')?.rig;
    if (next && !this.moving(yard) && !this.comes(yard) && this.free(yard, plan.out, DEPOT.joins)) next.leave(); // prettier-ignore
    this.joins(yard, dt);
  }
  private moving({ rigs }: Yard) {
    return rigs.some(({ rig }) => rig.moves);
  }
  /** Whether one is about to turn in, which has the gate for itself. */
  private comes({ plan }: Yard) {
    return this.trips.some(({ back, run }) => {
      if (!back || !run?.life || !run.mover) return false;
      return apart(plan.meters(tileToLngLat(run.life.tile, run.mover)), plan.in.at) < DEPOT.yields;
    });
  }
  /** Whether nobody but `but` drives on the street nearer than so many m to a place. */
  private free({ plan }: Yard, { at }: Pose, metres: number, but?: Mover): boolean {
    const [lng, lat] = plan.lngLat(at);
    for (const { movers, tile, perMeter } of this.world.tiles.values()) {
      const { x, y } = lngLatToTile(tile, lng, lat);
      for (const m of movers)
        if (m !== but && m.kind === 'vehicle' && Math.hypot(m.x - x, m.y - y) < metres * perMeter)
          return false;
    }
    return true;
  }
  /** One that is at the street goes on among the traffic. */
  private joins(yard: Yard, dt: number) {
    const one = yard.rigs.find(({ rig }) => rig.part === 'gone');
    if (!one) this.tried = 0;
    if (!one || (this.joining -= dt) > 0) return;
    this.joining = DEPOT.retry;
    const { rig, trip } = one,
      { world } = this,
      { out } = yard.plan,
      lane = this.laneAt(yard.plan.lngLat(out.at), out.way);
    // One of the city's own may go where others would be stuck.
    rig.mover.service = { id: trip.id };
    const back =
      !!lane && world.handBack(lane.life, rig.mover, lane.line, lane.dir, lane.at, rig.v);
    if (!back && lane && ++this.tried < DEPOT.stuck) {
      rig.v = 0;
      return;
    }
    yard.rigs = yard.rigs.filter((other) => other !== one);
    trip.hauls = rig.hauls;
    if (rig.hauls) rig.mover.hauls = rig.hauls;
    if (back) return this.launches(trip, { life: lane.life, mover: rig.mover });
    world.forget(rig.mover);
    // Whoever is waited for comes in from out of view at once.
    if (trip.errand && !trip.done) this.launches(trip);
    else trip.away = this.between(DEPOT.away, 5);
  }
  /** One that comes back waits before the gate until there is room, and turns off the street. */
  private comesHome(trip: Trip, run: DrivingRun) {
    const { yard, world } = this,
      { life, mover } = run,
      body = world.service.bodyOf(run);
    if (!this.near || !body) return;
    const { perMeter: pm, tile } = life,
      { plan } = yard;
    const pose: Pose = {
      at: plan.meters(tileToLngLat(tile, { x: body.x * pm, y: body.y * pm })),
      way: [body.hx, body.hy],
    };
    const { at, way } = plan.in,
      far = apart(pose.at, at);
    // Not one that is past it, or on another street.
    const before = (at[0] - pose.at[0]) * way[0] + (at[1] - pose.at[1]) * way[1];
    if (pose.way[0] * way[0] + pose.way[1] * way[1] < 0.9 || before < -DEPOT.within) return;
    const across: Spot = [at[0] + way[0] * 6, at[1] + way[1] * 6];
    const bay = this.bayFor(yard, trip),
      ready = !this.moving(yard) && this.free(yard, { at: across, way }, DEPOT.clears, mover); // prettier-ignore
    // With no place for it there, it doesn't wait for one.
    if (!bay) {
      trip.back = false;
      return world.service.cancel(trip.id);
    }
    if (far < DEPOT.waits && !ready) run.pace = far < DEPOT.within + 3 ? DEPOT.creeps : DEPOT.slows;
    if (far > DEPOT.within || !ready) return;
    const v = (mover.v ?? 0) / pm;
    // Its run is over by itself once it is off the street, and whoever follows it with the camera stays with it.
    world.takeOver(life, mover);
    delete mover.service;
    Object.assign(mover, { extra: true, speed: DEPOT.pace * pm });
    trip.run = undefined;
    yard.rigs.push({ rig: new Rig(mover, plan, bay, trip.craft, trip.hauls, { pose, v }), trip });
  }
  /** The lane on which one comes to a place, going its way. */
  private laneAt([lng, lat]: LngLat, way: LngLat): Lane | undefined {
    for (const life of this.world.tiles.values()) {
      const { geo, perMeter: pm } = life,
        { x, y } = lngLatToTile(life.tile, lng, lat);
      if (!this.world.owns(life, { x: x / pm, y: y / pm })) continue;
      let best: (Lane & { off: number }) | undefined;
      for (let line = 0; line < geo.kinds.length; line++) {
        let along = 0;
        for (let i = geo.starts[line]!; i < geo.starts[line + 1]! - 1; i++) {
          const [ax, ay, bx, by] = [0, 1, 2, 3].map((k) => geo.coords[2 * i + k]!) as [number, number, number, number]; // prettier-ignore
          const [dx, dy] = [bx - ax, by - ay],
            long = Math.hypot(dx, dy) || 1;
          const on = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long ** 2)),
            off = Math.hypot(ax + dx * on - x, ay + dy * on - y) / pm,
            straight = (dx * way[0] + dy * way[1]) / long;
          if (
            off < Math.min(4, best?.off ?? Infinity) &&
            Math.abs(straight) > 0.8 &&
            geo.kinds[line]! <= LifeLine.roadMinor
          ) {
            const from = (along + long * on) / pm;
            const dir = straight > 0 ? 1 : -1;
            best = {
              ...{ life, line, dir, off, at: dir === 1 ? from : life.lineLength(line) / pm - from },
              on: tileToLngLat(life.tile, { x: ax + dx * on, y: ay + dy * on }),
            };
          }
          along += long;
        }
      }
      if (best) return best;
    }
    return undefined;
  }
  /** One on its lane on the way out, before it is among the traffic. */
  private driver(yard: Yard, { id, craft }: Trip): Mover | undefined {
    const { out } = yard.plan,
      lane = this.laneAt(yard.plan.lngLat(out.at), out.way);
    if (!lane) return undefined;
    const { life, line, dir, at } = lane,
      { perMeter: pm } = life;
    return life.placeSeed(
      {
        ...{ kind: 'vehicle', vehicle: craft, line, dir, from: 0, d: 0, extra: true },
        ...{ speed: DEPOT.pace * pm, v: 0, paint: yard.fleet.paint, lane: 0, pause: 0, rank: 0 },
        ...{ x: 0, y: 0, hx: 1, hy: 0, routing: { seed: hashString(id) >>> 0, turns: 0 } },
      },
      (dir === 1 ? at : life.lineLength(line) / pm - at) * pm,
    );
  }

  // What there is to see ----------------------------------------------------------------------

  private remark(owner: object, mood: EmojiMood, says?: DialogueWork) {
    if (sample(this.seed, Math.round(this.time * 10), 8) < DEPOT.says)
      this.bubbles.give(owner, this.time, mood, says);
  }
  /** Somebody clicks on a machine in the yard: its driver waves, or who is in the cab sweats at the levers. */
  tapped(owner: object): TapReply | undefined {
    const { yard } = this;
    const mood = yard.rigs.some(({ rig }) => rig.mover === owner) ? 'wave' : yard.loader === owner && yard.loader.busy ? 'working' : undefined; // prettier-ignore
    if (!mood) return;
    this.bubbles.give(owner, this.time, mood, undefined, true);
    return { mood, temper: 0 };
  }

  /** Adds all there is to see of it. `present` has whoever is a vehicle be there for a click. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    present: (owner: object, agent: VisibleAgent) => VisibleAgent,
    talk?: Talk,
    /** Whoever is on the streets, by their mover. */
    streets?: ReadonlyMap<object, VisibleAgent>,
  ) {
    this.bubbles.pass(this.time);
    for (const { run } of this.trips) {
      const agent = run?.mover && streets?.get(run.mover);
      if (agent) this.bubbles.dress(run.mover!, agent, talk);
    }
    const { yard, near, seed } = this;
    if (!near || bandVisibility(LIFE_ZOOM.vehicle, zoom) < 1) return;
    const { plan, loader, rigs, empty, left, depot, fleet } = yard,
      { paint } = fleet;
    const [west, south, east, north] = bounds ?? [-180, -90, 180, 90],
      margin = 12 / METERS_PER_DEGREE;
    const place = ({ at, way: [x, y] }: Pose) => {
      const [lng, lat] = plan.lngLat(at);
      if (lng < west - margin || lng > east + margin) return;
      if (lat < south - margin || lat > north + margin) return;
      const [ahead, side] = [plan.lngLat([at[0] + x, at[1] + y]), plan.lngLat([at[0] - y, at[1] + x])]; // prettier-ignore
      return { lng, lat, ahead, side, flap: 0 };
    };
    // What lies there is under those who drive about.
    for (const [i, { kind, at, long: length, wide: width }] of depot.things.entries()) {
      const where = place(plan.pose(at));
      if (where) admitted.push({ ...where, kind: 'person', prop: 'works', drawSeed: drawSeedOf(seed, 40 + i), works: { kind, length, width, amount: 1, yard: true, ...(kind === 'floodlight' && { lamp: true }) }, fieldLabel: `${THINGS[kind]} (simulated)` }); // prettier-ignore
    }
    const parked = (craft: keyof typeof NAMES, pose: Pose, i: number, hauls?: Haul) => {
      const where = place(pose);
      if (!where) return;
      const reach: Spot = [pose.at[0] + pose.way[0] * 5, pose.at[1] + pose.way[1] * 5];
      admitted.push({
        ...{ ...where, kind: 'vehicle', vehicle: craft, paint, parked: true },
        ...{ drawSeed: drawSeedOf(seed, 60 + i), fieldLabel: `${NAMES[craft]} (simulated)` },
        ...(hauls && { hauls }),
        // Its arm is folded, the bucket on the ground.
        ...(craft === 'excavator' && { arm: { to: plan.lngLat(reach), high: 0, full: false } }),
      });
    };
    for (const [i, bay] of plan.bays.entries())
      if (!empty.has(bay)) parked(bay.craft, bay.pose, i, left.get(bay));
    for (const [i, { craft, at }] of depot.stands.entries()) parked(craft, plan.pose(at), 40 + i);
    const says = (owner: object, agent: VisibleAgent) => {
      this.bubbles.dress(owner, agent, talk);
      return present(owner, agent);
    };
    for (const { rig } of rigs) {
      const { mover, pose, part, craft, v, hauls } = rig,
        where = place(pose);
      if (!where) continue;
      admitted.push(
        says(mover, {
          ...{ ...where, kind: 'vehicle', vehicle: craft, paint },
          ...(v > 1 && { dusty: DEPOT.dust }),
          ...(part === 'backs' && { backs: true }),
          ...(part === 'starts' && { starts: true }),
          ...(hauls && { hauls }),
          fieldLabel: `${NAMES[craft]} ${LABELS[part]} (simulated)`,
        }),
      );
    }
    const digs = place(plan.digger);
    if (digs)
      admitted.push(
        says(loader, {
          ...{ ...digs, kind: 'vehicle', vehicle: fleet.loader, paint },
          ...(!loader.busy && { parked: true }),
          arm: { to: plan.lngLat(loader.to), high: loader.high, full: loader.full },
          fieldLabel: `${fleet.named} ${loader.busy ? `moving ${THINGS[depot.things[depot.heap]!.kind].toLowerCase()}` : 'waiting'} (simulated)`, // prettier-ignore
        }),
      );
  }
  /** All of the yard is as it was, as nobody looks; whoever is waited for comes all the same. */
  private shut() {
    const { yard, world } = this;
    this.near = false;
    this.wait = undefined;
    for (const { rig, trip } of yard.rigs) {
      world.forget(rig.mover);
      if (trip.errand && !trip.done) this.launches(trip);
      else this.drop(trip);
    }
    for (const trip of [...this.trips]) {
      trip.bay = undefined;
      if (trip.away !== undefined)
        if (trip.errand && !trip.done) trip.away = 0;
        else this.drop(trip);
      else if (trip.back) {
        trip.back = false;
        world.service.cancel(trip.id);
      }
    }
    this.yard = new Yard(yard.depot, yard.seed);
  }
  clear() {
    if (this.near || this.trips.length) this.shut();
    for (const { id } of this.trips) this.world.service.remove(id);
    this.trips = [];
    this.served.clear();
    this.bubbles.clear();
    this.asks = DEPOT.first;
  }
}
/** What somebody needs is another thing once they need something else. */
const keyOf = ({ id, hauls }: Call) => `${id}/${hauls}`;
