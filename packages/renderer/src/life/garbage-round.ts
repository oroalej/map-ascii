/**
 * The garbage round (SPEC.md §4 "Street works"): in the city's collection hours a truck comes by,
 * stops every few houses, and the neighbors hurry out with their bags. The crew that rides along
 * gets down and throws them in; then the truck drives on to the next few doors. How it gets through
 * the traffic is up to life/service-vehicles.ts, and how people get about to life/outings.ts.
 */
import {
  lngLatToTile,
  localMetricProjection,
  tileToLngLat,
  type RuntimeStreetWorks,
} from '@atlas/shared';
import { dist } from '../math';
import { PARKED } from './config';
import type { Point } from './occupancy';
import type { Call, Outing, OutingState, OutingStop, Outings } from './outings';
import { drawSeedOf, hashString, sample } from './random';
import { sameStreet, type Street } from './service-roads';
import type { ServiceBody, ServiceRun, ServiceSpot, ServiceVehicles } from './service-vehicles';
import type { LifeEnv, VisibleAgent } from './simulate';
import { Paint, VEHICLES } from './vehicles';

export const ROUND = {
  craft: 'garbagetruck',
  /** Zoomed out further than this nobody could tell what it is there for. */
  zoom: 16,
  /** How many stops one makes, and for how long it looks for the next where there is none, s. */
  stops: [6, 10],
  patience: 24,
  /**
   * One that somebody calls to a street (life/orders.ts) first goes to the nearest place to stop there,
   * up to so far off, m, and makes so many stops in all. It has so long to get there, s, and so much
   * longer if it has no more than this to go by then, m, and still comes nearer. It drives so fast
   * until it has so much left to go, m/s and m. Lost out of sight it is sent again after so many
   * s. One that hasn't come so much nearer, m, for so long, s, stops right where it is if that is near
   * enough; and one that still has so far to go round the block, m, but comes by within so much of the
   * place, m, stops there. If it isn't near, another one comes by another way after so long, so many
   * times. It may stand so far from where it was told to, m; and where no neighbor can come out so
   * many bags lie at the curb, so far apart, m.
   */
  called: {
    reach: 60,
    stops: 3,
    patience: 300,
    longer: 90,
    nearly: 120,
    pace: 9.5,
    slows: 45,
    again: 0.5,
    moves: 2,
    stuck: 18,
    round: 60,
    by: 15,
    jammed: 45,
    others: 2,
    off: 18,
    bags: 3,
    apart: 0.8,
  },
  /** When the first one comes, s, and the next: when one is done, or was left behind. */
  first: [2, 8],
  again: { done: [90, 180], lost: [4, 12], 'no-way': [2, 6] },
  /** It looks for a curb with houses by it so far ahead, m, every so many s, and stops where it has
   * at least so many m left to go. Where nobody lives it drives on for so many s. */
  ahead: [40, 75],
  looks: 0.5,
  least: 24,
  /** With none ahead for so many s it heads for one it knows of in view, and stops on its way there
   * at whichever comes ahead if it has more than so many m left. It goes somewhere else instead when
   * it finds no way there for so many s. */
  aims: 3,
  onTheWay: 110,
  noWay: 7,
  /** And once its way there is so much longer than it was, m: it went past. */
  detour: 60,
  /** When the next one is farther off than this by road, m, it leaves, and comes in again nearer to
   * where it goes on. */
  far: 260,
  /** So near to a curb it is told of it stops there or nowhere, m. */
  there: 6,
  /** Nearer to where it has been, m, nobody has anything left to bring. */
  afresh: 30,
  nobody: 3,
  /** Neighbors come out once it has no more than this to go, m, one after another within so many s;
   * and in again if it still isn't there after so many. */
  near: 32,
  within: 7,
  late: 25,
  /** How many of them have something to bring, and at most. */
  share: 0.7,
  neighbors: 4,
  /** m/s: with a bag, over to the truck when it is their turn, and home again. */
  hurry: [1.9, 2.5],
  hand: 1.4,
  home: 1.2,
  /** m/s: the crew, who do this all day. */
  strolls: 1.15,
  /** How long someone holds on to their bag at the truck, and stays bent over it, s. */
  holds: 0.35,
  puts: 0.8,
  /** How long one of the crew takes to pick it up, and to throw it in (`WORK.load`,
   * drawings/works.ts), s. */
  lifts: 0.55,
  throws: 1.6,
  /** Below this zoom nobody sees one. */
  sacks: 17.5,
  /** Standing no further than this from where they were told to come, m, it stands so long at least
   * and waits so long at most, s, or if they stand in line by then, so long; and then so long at most
   * for its crew to get in. */
  off: 4.5,
  stands: [6, 28, 60],
  boards: 9,
  /** The crew get down so long after it stops, s, the second of them so long after the first, and up
   * again in the same way; and it drives on once they have stood on its step for so long. */
  down: 0.4,
  second: 0.6,
  aboard: 0.6,
} as const;

/** Where things are, m: behind the rear of the truck, and to its right. */
const PLACE = {
  /** On the step at its back; and where the crew wait for a bag and throw it in: a good step from
   * the sidewalk, and not in each other's way. */
  step: { behind: 0.45, aside: 0.6 },
  crew: [
    { behind: 1.75, aside: 0.55 },
    { behind: 2.2, aside: -1.2 },
  ],
  /** So far behind it they bring their bags to the curb, and so far apart they wait along it, give
   * or take so much. */
  corner: 4.2,
  apart: 1.9,
  loose: 0.25,
  /** A bag on the ground, from whoever put it there toward the truck; and from who picks it up. */
  bag: 0.8,
  reach: 0.9,
} as const;
const HALF = VEHICLES[ROUND.craft].length / 2;
const PAINTS = [Paint.green, Paint.white, Paint.blue] as const;
const SALT = 0x67617262;

type LngLat = readonly [number, number];
/** One that was called: on its way to a place, `here` once it has been there, or `lost` if it can't get there. */
export type CalledTruck = { at: LngLat; how: 'comes' | 'here' | 'lost' };

const over = ({ state }: OutingState) => state === 'over' || state === 'lost';
/** Whether whoever was to bring something is gone, or found no way out. */
const nobody = ({ neighbors, left }: Stop) =>
  !left && !!neighbors?.every(({ how }) => how && over(how));
type Held = ReturnType<ServiceVehicles['heldOn']>;

/** Whether one of the crew is where they were sent, and done with what they do there. */
const free = ({ how, stops, since, sack }: Mate) =>
  how.state === 'there' &&
  how.stop === stops.length - 1 &&
  !sack &&
  since >= (stops.at(-1)!.work === 'load' ? ROUND.throws : 0);
/** Where one of the crew has their place, on that `side` of the truck. */
const waitsAt = (at: At, side: number) => {
  const { behind, aside } = PLACE.crew[side < 0 ? 1 : 0];
  return at(behind, aside);
};
/** How far two places are from each other, m. */
const apart = (a: LngLat, b: LngLat) => Math.hypot(...localMetricProjection(a).to(b));
/** So many m from one place toward another. */
const toward = (from: Point, to: Point, by: number): Point => {
  const far = dist(from, to) || 1;
  return { x: from.x + ((to.x - from.x) * by) / far, y: from.y + ((to.y - from.y) * by) / far };
};

/** What a round needs of the world (life/simulate.ts `LifeWorld`). */
export type RoundWorld = {
  readonly service: Pick<
    ServiceVehicles,
    | 'send'
    | 'release'
    | 'bodyOf'
    | 'spotAhead'
    | 'wayLeft'
    | 'remove'
    | 'curbInView'
    | 'stopNear'
    | 'stopHere'
    | 'askAgain'
    | 'heldOn'
    | 'turnsFrom'
    | 'cancel'
  >;
  readonly outings: Pick<Outings, 'send' | 'onward' | 'recall' | 'callOut'>;
};

/** Someone with a bag: when they come out, whether it is their turn at the truck by now, and the bag
 * once they are there. */
type Neighbor = { from: Point; wait: number; how?: OutingState; called?: boolean; sack?: Sack };
/** Where it is put, or is going to be until it is `down`. */
type Sack = { at: Point; seed: number; down?: boolean };
/** One of the crew: where they go, as it turns out, and which side of the truck is theirs. */
type Mate = {
  how: OutingState;
  stops: OutingStop[];
  side: number;
  /** For how long they have been where they were last sent, s. */
  since: number;
  /** The bag they go for, until they have it. */
  sack?: Sack | undefined;
  /** They get in again. */
  boards?: boolean;
};
/** So many m behind the rear of the truck, and to its right. */
type At = (behind: number, aside: number) => Point;
/** The next stop, from when it is thought of until the truck drives on. */
type Stop = {
  spot: ServiceSpot;
  call: Call;
  /** The truck has been told to stop there. */
  told?: boolean;
  /** It isn't on its way as it is: the truck goes there from wherever it is. */
  aimed?: boolean;
  /** How long there has been no way to it, s. */
  noWay: number;
  /** How near it has been to it on its way, m. */
  nearest: number;
  /** For how long it has come no nearer, s, and how near that was, m. */
  still: number;
  last: number;
  neighbors?: Neighbor[] | undefined;
  /** How long they have been expecting it, s; and whether they no longer do. */
  expected: number;
  late?: boolean;
  /** It stands there. */
  stood?: boolean;
  /** What those who wait look at: the truck, and then its crew. */
  looks: Point;
  /** Whose turn it is next first. */
  crew: Mate[];
  /** What is on the ground, or is to be put there next. */
  sacks: Sack[];
  /** Their bags lie at the curb already, as nobody can come out with one. */
  left?: boolean;
  /** The crew is at the back of the truck. */
  ready?: boolean;
  /** How long the crew has been getting in again, s. */
  boarding?: number;
};
type Truck = {
  run: ServiceRun;
  /** Seconds until it looks again, and with no stop to go to, by now and when it last aimed at one. */
  wait: number;
  aimless: number;
  aimed: number;
  done?: boolean;
  /** It is a long way to the next one from here. */
  away?: boolean;
  /** It was called, but couldn't stop where it was to: it goes on to another place from there. */
  elsewhere?: boolean;
  /** A stop it comes by on its way to one farther on. */
  nearer?: Stop | undefined;
};

export class GarbageRound {
  private truck?: Truck | undefined;
  private stop?: Stop | undefined;
  /** The round under way, which the same truck goes on with if it was out of sight for a while: its
   * chances, how many stops are left, and where it has been. */
  private round?: { seed: number; stops: number; been: ServiceSpot['at'][] } | undefined;
  /** How often one has been sent, and seconds until the next time. */
  private sent = 0;
  private wait?: number;
  private open = false;
  private age = 0;

  constructor(
    /** Its hours; none if it is `called`, by a name of its own, to a place. */
    private readonly config:
      Pick<NonNullable<RuntimeStreetWorks['collection']>, 'hours'> | undefined,
    private readonly world: RoundWorld,
    private readonly called?: { id: string; at: LngLat },
  ) {}

  /** Of one that was called: how it is getting on, and where it goes; or that it can't get there. */
  get answer(): CalledTruck | 'none' | undefined {
    if (!this.first) return this.closed ? 'none' : undefined;
    const lost = this.closed || this.truck?.done;
    return { at: this.first, how: this.arrived ? 'here' : lost ? 'lost' : 'comes' };
  }
  private first?: LngLat;
  /** It has been where it was called to. */
  private arrived = false;
  /** Its time is over, but it is driving up to the place already. */
  private get nearly(): boolean {
    const { patience, longer, nearly, stuck } = ROUND.called,
      { stop, truck, age } = this;
    return (
      !!truck && !!stop?.told && stop.last < nearly && stop.still < stuck && age < patience + longer
    );
  }
  /** Its trucks that got stuck on their way there, where the last of them did, and on which streets all did; until it is known whether the next one would come by the same corner. */
  private stuck?: { ids: string[]; on: Held; avoid: Held; asks: boolean } | undefined; // prettier-ignore
  /** Where it couldn't stop there, and which way that would have been. */
  private readonly tried: Pick<ServiceSpot, 'at' | 'hx' | 'hy'>[] = [];
  /** It goes to where it was called, and nowhere else before that. */
  private get calledFor(): LngLat | undefined {
    return this.arrived ? undefined : this.called?.at;
  }
  /** One that was called has been there, or never got there. */
  closed = false;

  step(dt: number, { today, minutes }: Pick<LifeEnv, 'today' | 'minutes'>, zoom = Infinity) {
    if (today === undefined || minutes === undefined) return this.clear();
    const { config, called } = this;
    this.age += dt;
    if (this.closed) return;
    this.open = config
      ? minutes >= config.hours.from * 60 && minutes < config.hours.to * 60
      : !!this.arrived || this.age < ROUND.called.patience || this.nearly;
    const { truck } = this;
    if (called && !this.open && !truck) this.closed = true;
    else if (!truck) this.next(dt, today, called ? Infinity : zoom);
    else if (truck.run.over) this.gone(truck.run, truck.run.over);
    else if (truck.run.life) this.drive(truck, dt, today);
  }

  private between([least, most]: readonly [number, number], tag: number) {
    return least + (most - least) * sample(SALT, this.sent, tag);
  }

  /** It is out of sight. Unless its round is done, it goes on with it before long. */
  private gone({ made }: ServiceRun, over: NonNullable<ServiceRun['over']>) {
    const how = this.truck?.away ? 'lost' : over;
    // It may only have been out of sight on its way.
    if (this.calledFor && over === 'lost') this.leave();
    else this.skip();
    this.truck = undefined;
    if (how === 'done' || (this.round!.stops -= made) <= 0) this.round = undefined;
    this.wait = this.calledFor
      ? ROUND.called.again
      : this.between(ROUND.again[this.round ? how : 'done'], 3);
    if (this.calledFor && over === 'done') this.closed = true;
    if (this.called && !this.round) this.closed = true;
  }

  /** Sends the next one, when it is time for that. */
  private next(dt: number, today: number, zoom: number) {
    this.wait ??= this.called ? 0 : this.between(ROUND.first, 1);
    if (this.wait > 0) this.wait -= dt;
    if (!this.open || zoom < ROUND.zoom || this.wait > 0) return;
    const id = `garbage/${this.called?.id ?? today}/${this.sent + 1}`;
    const { seed } = (this.round ??= this.start(hashString(id) >>> 0));
    // It comes in where it gets to somebody's door from, if there is one by a street in view.
    if (!this.stop && !this.aim()) {
      // It has been to all of them, or there is none here, though the visitor may move on.
      const all = this.round.been.length > 0;
      if (all) this.round = undefined;
      if (this.called) this.closed = true;
      this.wait = this.between(ROUND.again[all ? 'done' : 'lost'], 3);
      return;
    }
    if (this.stop && !this.knock(this.stop)) return;
    this.sent++;
    const run = this.world.service.send({
      ...{
        id,
        seed,
        craft: ROUND.craft,
        ...(this.called && { soon: true as const }),
      },
      paint: PAINTS[Math.floor(sample(seed, 0, 1) * PAINTS.length)]!,
      next: (run) => this.where(run),
    });
    this.truck = { run, wait: 0, aimless: 0, aimed: 0 };
    // Somebody waits for it.
    if (this.calledFor) [run.pace, run.goes] = [ROUND.called.pace, true];
    const { stuck } = this;
    if (this.calledFor && stuck) run.avoids = (street) => stuck.avoid.some((on) => sameStreet(on, street)); // prettier-ignore
  }
  private start(seed: number) {
    if (this.called) return { seed, stops: ROUND.called.stops, been: [] };
    const [least, most] = ROUND.stops;
    return { seed, stops: least + Math.floor(sample(seed, 0, 2) * (most - least + 1)), been: [] };
  }

  /** What the driver is told: on to the next stop once there is one. */
  private where(run: ServiceRun): ReturnType<Parameters<ServiceVehicles['send']>[0]['next']> {
    const { truck, stop, round } = this;
    if (!truck) return 'on';
    const over = !this.open || run.made >= round!.stops || truck.aimless > ROUND.patience;
    if (over || truck.away || truck.done) {
      this.ends(truck);
      if (over) truck.away = false;
      return 'done';
    }
    if (!stop || !(stop.left || stop.call.doors?.length)) return 'on';
    if (!stop.aimed && this.left(run, stop) < ROUND.least) {
      this.leave();
      return 'on';
    }
    stop.told = true;
    truck.aimless = truck.aimed = 0;
    const { at, hx, hy, lane } = stop.spot,
      told = { seconds: Infinity, heading: [hx, hy] as const };
    if (lane) return { ...told, at: lane, lane: true };
    return { ...told, at, within: ROUND.there, ...(this.calledFor && { orLane: true as const }) };
  }

  private drive(truck: Truck, dt: number, today: number) {
    const { run } = truck,
      { stop } = this,
      body = this.world.service.bodyOf(run);
    if (!body) return;
    if (run.standing !== undefined) {
      if (stop) this.stand(run, stop, body, run.standing, dt, today);
      // It was pulling over as its stop was given up.
      else this.world.service.release(run.id);
      return;
    }
    if (!stop?.told) truck.aimless += dt;
    if (!stop) {
      if (!truck.done) this.look(truck, dt);
    } else if (!stop.told) {
      if (stop.call.doors && !this.knock(stop) && !stop.aimed) truck.wait = ROUND.nobody;
    } else if (run.stop) {
      const left = this.world.service.wayLeft(run);
      // There is no other way there, and that corner may never let anything so wide through. So it goes
      // to another place, as at the other side of the street.
      if (this.calledFor && this.stuck?.asks && left !== undefined) {
        this.stuck.asks = false;
        if (this.world.service.turnsFrom(run, this.stuck.on)) {
          this.skip();
          return this.world.service.askAgain(run);
        }
      }
      stop.noWay = left === undefined ? stop.noWay + dt : 0;
      stop.still += dt;
      if (left !== undefined && left < stop.last - ROUND.called.moves)
        [stop.still, stop.last] = [0, left];
      stop.nearest = Math.min(stop.nearest, left ?? Infinity);
      // It went past, and would have to come all the way round again.
      const past = !this.calledFor && left !== undefined && left > stop.nearest + ROUND.detour;
      // Nobody else comes out once it is past the hours.
      // It drives up no faster than any other.
      if (this.calledFor && left !== undefined && left < ROUND.called.slows) delete run.pace;
      if (this.calledFor && nobody(stop)) this.putOut(stop);
      // It stops where it comes by the place itself, rather than go round the block for its other side,
      // or past it while it has no way to where it was to stop.
      const round = left === undefined || left > ROUND.called.round,
        held = stop.still > ROUND.called.stuck;
      if (this.calledFor && (round || held) && this.stayHere(run, held)) return;
      const others = (this.stuck?.ids.length ?? 0) < ROUND.called.others;
      if (this.calledFor && others) {
        if (stop.still > ROUND.called.jammed)
          return this.another(run, this.world.service.heldOn(run));
        // From where it is now it would have to go all round the neighborhood.
        if (truck.elsewhere && (left ?? 0) > ROUND.far) return this.another(run, []);
      }
      if (stop.noWay > ROUND.noWay || past || !(this.open || stop.neighbors) || nobody(stop)) {
        this.skip();
        this.world.service.askAgain(run);
        return;
      }
      if (stop.aimed && !this.calledFor) this.passBy(truck, dt);
      if (this.stop === stop) this.expect(run, stop, dt, today);
    }
    // It couldn't stop there, or isn't coming any more.
    else this.skip();
  }

  /** Whether somebody lives by a stop, as far as is known by now. If nobody does, it isn't one. */
  private knock(stop: Stop): boolean {
    const { doors } = stop.call;
    if (doors?.length || stop.left) return true;
    if (!doors) return false;
    if (this.calledFor) this.putOut(stop);
    else this.skip();
    return !!stop.left;
  }
  /** Nobody can come out there, but they have left their bags at the curb. */
  private putOut(stop: Stop) {
    const { bags, apart } = ROUND.called,
      { spot, call, sacks } = stop,
      seed = hashString(this.called!.id) >>> 0;
    stop.left = true;
    for (let i = 0; i < bags; i++) {
      const by = (i - (bags - 1) / 2) * apart;
      const at = { x: call.at.x + spot.hx * by, y: call.at.y + spot.hy * by };
      sacks.push({ seed: (seed + i) >>> 0, at, down: true });
    }
  }
  private stopAt(spot: ServiceSpot): Stop {
    const { x, y } = spot,
      back = HALF + PLACE.corner;
    const corner = { x: x - spot.hx * back, y: y - spot.hy * back };
    return {
      ...{ spot, call: this.world.outings.callOut(spot.life, corner) },
      ...{
        noWay: 0,
        nearest: Infinity,
        still: 0,
        last: Infinity,
        expected: 0,
        looks: { x, y },
        crew: [],
        sacks: [],
      },
    };
  }
  /** Heads for a curb in view that isn't on its way as it is, if there is one left. */
  private aim(truck?: Truck): boolean {
    const { service } = this.world,
      been = (spot: ServiceSpot) => this.beenAt(spot);
    const { calledFor } = this;
    const spot = calledFor
      ? service.stopNear(calledFor, ROUND.called.reach, ROUND.craft, (spot) => this.failed(spot))
      : service.curbInView(ROUND.craft, been, truck?.run);
    if (calledFor && spot) this.first = spot.at;
    if (!spot || (truck && spot.ahead > ROUND.far)) {
      if (truck) truck.away = true;
      return false;
    }
    this.stop = { ...this.stopAt(spot), aimed: true };
    return true;
  }
  /** It stops right there, if that is near enough to where it was called: farther off only if it is `held`. */
  private stayHere(run: ServiceRun, held: boolean): boolean {
    const { reach, by } = ROUND.called,
      spot = this.world.service.stopHere(run);
    if (!spot || apart(spot.at, this.called!.at) > (held ? reach : by)) return false;
    this.leave();
    this.first = spot.at;
    this.stop = { ...this.stopAt(spot), aimed: true };
    this.world.service.askAgain(run);
    return true;
  }
  /** That one is too far away: it leaves when it can, and another one comes, not by the streets it is stuck `on`. */
  private another(run: ServiceRun, on: Street[]) {
    const { ids, avoid } = this.stuck ?? { ids: [], avoid: [] };
    this.stuck = { ids: [...ids, run.id], on, avoid: [...avoid, ...on], asks: true };
    this.leave();
    this.truck = undefined;
    this.wait = 0;
    this.calm(run);
    this.world.service.cancel(run.id);
  }
  /** It makes no stop any more, and has no hurry to get away. */
  private ends(truck: Truck) {
    truck.done = true;
    this.calm(truck.run);
  }
  /** Nobody waits for that one any more: it drives like any other. */
  private calm(run: ServiceRun) {
    delete run.pace;
    delete run.goes;
  }
  /** On its way to a stop far off it takes one that comes before that. */
  private passBy(truck: Truck, dt: number) {
    const { run, nearer } = truck,
      { service } = this.world;
    if (!nearer) {
      if ((truck.wait -= dt) > 0) return;
      truck.wait = ROUND.looks;
      if ((service.wayLeft(run) ?? 0) < ROUND.onTheWay) return;
      const spot = service.spotAhead(run, ...ROUND.ahead, (spot) => this.beenAt(spot));
      if (spot) truck.nearer = this.stopAt(spot);
      return;
    }
    const { doors } = nearer.call;
    if (!doors) return;
    truck.nearer = undefined;
    if (!doors.length) return void (truck.wait = ROUND.nobody);
    this.leave();
    this.stop = nearer;
    service.askAgain(run);
  }

  /** Those who live there come out as it comes near, but not to wait for one that is stuck. */
  private expect(run: ServiceRun, stop: Stop, dt: number, today: number) {
    if (!stop.late && (this.world.service.wayLeft(run) ?? Infinity) < ROUND.near)
      stop.neighbors ??= this.neighbors(stop, today);
    if (!stop.neighbors) return;
    const body = this.world.service.bodyOf(run);
    if (body && run.life === stop.spot.life) Object.assign(stop.looks, { x: body.x, y: body.y });
    this.comeOut(stop, dt);
    if ((stop.expected += dt) < ROUND.late) return;
    this.home(stop);
    stop.neighbors = undefined;
    stop.late = true;
  }

  /** How far it still is to a stop, m, as the crow flies: the truck may be in another tile yet. */
  private left(run: ServiceRun, { spot }: Stop): number {
    const { life } = spot,
      body = this.world.service.bodyOf(run);
    if (!body || !run.life) return Infinity;
    if (run.life === life) return dist(body, spot);
    const { perMeter: pm } = run.life;
    const place = tileToLngLat(run.life.tile, { x: body.x * pm, y: body.y * pm });
    const { x, y } = lngLatToTile(life.tile, ...place);
    return dist({ x: x / life.perMeter, y: y / life.perMeter }, spot);
  }

  private beenAt({ life, x, y }: ServiceSpot): boolean {
    return this.round!.been.some((at) => {
      const was = lngLatToTile(life.tile, ...at);
      const { perMeter } = life;
      return dist({ x: was.x / perMeter, y: was.y / perMeter }, { x, y }) < ROUND.afresh;
    });
  }

  /** Whether it couldn't stop near there, that way. */
  private failed({ life, x, y, hx, hy }: ServiceSpot): boolean {
    return this.tried.some((one) => {
      const was = lngLatToTile(life.tile, ...one.at),
        p = { x: was.x / life.perMeter, y: was.y / life.perMeter };
      return dist(p, { x, y }) < ROUND.afresh && hx * one.hx + hy * one.hy > 0;
    });
  }

  /** Looks for the next curb with houses by it. */
  private look(truck: Truck, dt: number) {
    if (this.calledFor) {
      if (!this.aim(truck)) this.ends(truck);
      truck.elsewhere = true;
      this.world.service.askAgain(truck.run);
      return;
    }
    if ((truck.wait -= dt) > 0) return;
    truck.wait = ROUND.looks;
    const { service } = this.world;
    const spot = service.spotAhead(truck.run, ...ROUND.ahead, (spot) => this.beenAt(spot));
    if (spot) this.stop = this.stopAt(spot);
    else if (truck.aimless - truck.aimed > ROUND.aims) {
      truck.aimed = truck.aimless;
      this.aim(truck);
    }
  }

  /** Whose turn it is to bring something out today, by their doors. */
  private neighbors({ spot, call }: Stop, today: number): Neighbor[] {
    const { life } = spot,
      { perMeter } = life,
      seed = hashString(this.truck!.run.id) >>> 0;
    const wait = (i: number) => ROUND.within * sample(seed, this.truck!.run.made * 8 + i, 5);
    const some = call.doors!.filter(({ x, y }) => {
      const [lng, lat] = tileToLngLat(life.tile, { x: x * perMeter, y: y * perMeter });
      const door = hashString(`${lng.toFixed(5)}/${lat.toFixed(5)}`) >>> 0;
      return sample(door, today, 4) < ROUND.share;
    });
    return (some.length ? some : call.doors!.slice(0, 1))
      .slice(0, ROUND.neighbors)
      .map((from, i) => ({ from, wait: wait(i) }));
  }

  private comeOut({ spot, call, looks, neighbors = [] }: Stop, dt: number) {
    const { outings } = this.world,
      { life, hx, hy } = spot,
      { at } = call;
    /** How many wait before the place where they put their bags down, and behind it: each on the
     * side that they come from, but not where the crew come for the bags. */
    const waits = [0, 0];
    for (const [i, one] of neighbors.entries()) {
      const before = (one.from.x - at.x) * hx + (one.from.y - at.y) * hy > 0;
      const rank = ++waits[+before]!;
      if (one.how || (one.wait -= dt) > 0) continue;
      const seed = hashString(`${this.truck!.run.id}/${this.truck!.run.made}/${i}`) >>> 0;
      const loose = (tag: number) => PLACE.loose * (2 * sample(seed, i, tag) - 1);
      const place = before ? -1 - rank : rank;
      // Nobody waits any nearer to the street.
      const [back, off] = [place * PLACE.apart + loose(8), PLACE.loose + loose(9)];
      const pace = ROUND.hurry[0] + (ROUND.hurry[1] - ROUND.hurry[0]) * sample(seed, i, 6);
      const bring = { facing: looks, bag: true, pace: ROUND.hand } as const;
      const outing: Outing = {
        ...{
          life,
          seed,
          from: one.from,
          pace: ROUND.home,
          who: 'neighbor',
          looks: [{ kind: 'home' }],
        },
        stops: [
          {
            ...{ ...bring, pace, stay: Infinity },
            to: { x: at.x - hx * back - hy * off, y: at.y - hy * back + hx * off },
          },
          { ...bring, to: at, stay: ROUND.holds },
          { ...bring, to: at, stay: ROUND.puts, work: 'lift' },
        ],
      };
      one.how = outings.send(outing);
    }
  }

  /** The crew gets down, takes one bag after another, and gets in again. */
  private stand(
    run: ServiceRun,
    stop: Stop,
    body: ServiceBody,
    standing: number,
    dt: number,
    today: number,
  ) {
    const { crew, sacks, spot } = stop;
    const at: At = (behind, aside) => ({
      x: body.x - body.hx * (HALF + behind) - body.hy * aside,
      y: body.y - body.hy * (HALF + behind) + body.hx * aside,
    });
    if (!stop.stood) {
      // It had to stop somewhere else: nobody takes their bags that far.
      this.round!.been.push(spot.at);
      const across = body.hx * spot.hx + body.hy * spot.hy <= 0,
        [dx, dy] = [body.x - spot.x, body.y - spot.y];
      // Where cars are parked along the street it stands beside those.
      const along = Math.abs(dx * spot.hx + dy * spot.hy),
        beside = spot.lane ? 0 : Math.abs(dy * spot.hx - dx * spot.hy) - PARKED.strip,
        off = this.calledFor ? ROUND.called.off : ROUND.off;
      if (run.life !== spot.life || across || Math.max(along, beside) > off) {
        this.tried.push(spot);
        return this.release(run);
      }
      stop.stood = true;
      if (this.called) this.arrived = true;
      this.calm(run);
      Object.assign(stop.looks, at(PLACE.crew[0].behind, 0));
    }
    // The ground here may be another tile's by now: then they have nobody to wait for.
    const here = run.life === stop.spot.life;
    if (here && stop.boarding === undefined) {
      stop.neighbors ??= this.neighbors(stop, today);
      this.comeOut(stop, dt);
      if (!crew.length && nobody(stop)) {
        if (!this.called || run.made) return this.release(run);
        this.putOut(stop);
      }
      if (!crew.length && standing > ROUND.down) crew.push(...this.getDown(run, stop, at));
    }
    // Open from when they get down until they are back on it.
    run.loading = crew.some(({ how }) => how.out);
    stop.ready ||= crew.some(({ how }) => how.state === 'there' && how.stop > 0);
    for (const [i, one] of (stop.neighbors ?? []).entries()) {
      const { how, sack } = one;
      if (!one.called) continue;
      const there = how!.state === 'there' && how!.stop > 0;
      if (there && !sack) {
        const seed = hashString(`${run.id}/${run.made}/sack/${i}`) >>> 0;
        sacks.push((one.sack = { seed, at: toward(how!, stop.looks, PLACE.bag) }));
      } else if (sack && !sack.down) {
        if (there) sack.down = !how!.bag;
        // They took it home, or were taken away with it.
        else if (sacks.includes(sack)) sacks.splice(sacks.indexOf(sack), 1);
      }
    }
    for (const mate of crew) {
      const { how, stops } = mate;
      mate.since = how.state === 'there' && how.stop === stops.length - 1 ? mate.since + dt : 0;
    }
    if (stop.boarding === undefined) this.nextBag(stop, standing, here);
    for (const mate of [...crew]) this.work(mate, stop, at);
    if (stop.boarding === undefined) return;
    // Nor does it leave anyone behind whom the visitor holds.
    if (!crew.some(({ how }) => how.held)) stop.boarding += dt;
    const aboard = ({ how, boards, since }: Mate) => over(how) || (boards && since > ROUND.aboard);
    if (crew.every(aboard) || stop.boarding >= ROUND.boards) this.release(run);
  }
  /** Has the next of the neighbors step up, or the crew get in again once there is none. */
  private nextBag(stop: Stop, standing: number, here: boolean) {
    const { crew, sacks, call, neighbors = [] } = stop,
      [least, most, last] = ROUND.stands;
    if (standing > last) this.home(stop);
    const awaited = neighbors.filter(({ how }) =>
        standing < most
          ? !how || !(over(how) || how.state === 'home')
          : how?.state === 'there' || (how?.state === 'going' && how.stop > 0),
      ),
      waiting = awaited.filter(({ called }) => !called),
      gone = crew.length > 0 && crew.every(({ how }) => over(how)),
      waits = here && !gone;
    /** How far everyone else who is out leaves them the way, m: those on their way home too. */
    const room = (how: OutingState) =>
      Math.min(
        ...neighbors
          .flatMap((one) => (one.how?.out && one.how !== how ? [one.how] : []))
          .map((one) => dist(one, call.at) + dist(one, how) - dist(how, call.at)),
      );
    const there = ({ how }: Neighbor) => Number(how!.state === 'there');
    const [next] = waiting
      .filter(({ how }) => how && room(how) > PLACE.apart)
      .sort((a, b) => there(b) - there(a) || room(b.how!) - room(a.how!) || 0);
    if (next && waits && stop.ready && waiting.length === awaited.length) {
      next.called = true;
      this.world.outings.onward(next.how!);
      return;
    }
    if (standing < least && !gone) return;
    // What has been put down goes in, however late it is.
    const works = crew.some((mate) => !over(mate.how) && !free(mate));
    if (waits && (awaited.length || sacks.length || works)) return;
    // Whoever comes too late goes home with their bag.
    this.home(stop);
    stop.boarding = 0;
  }
  private release({ id }: ServiceRun) {
    this.world.service.release(id);
    this.leave();
  }

  /** Two of them, down from the step at its back, first whoever is by the curb. */
  private getDown(run: ServiceRun, { call }: Stop, at: At): Mate[] {
    const { step } = PLACE,
      pace = ROUND.strolls;
    return [1, -1].map((side, i) => {
      const seed = hashString(`${run.id}/${run.made}/crew/${side}`) >>> 0,
        aside = side * step.aside,
        stay = i * ROUND.second + 0.3 * sample(seed, 0, 7);
      const stops: OutingStop[] = [
        { to: at(step.behind - 0.1, aside), facing: at(-1, aside), pace, stay },
        { to: waitsAt(at, side), facing: call.at, pace, stay: Infinity },
      ];
      const how = this.world.outings.send({
        ...{ life: run.life!, seed, from: at(step.behind, aside), stops, pace, who: 'crew' },
        looks: [{ figure: 'adult', kind: 'crew', paint: Paint.orange }],
        label: 'Garbage collector (simulated)',
      });
      return { how, stops, side, since: 0 };
    });
  }

  /** What one of the crew does next, once they are done with the last thing. */
  private work(mate: Mate, { call, crew, sacks, boarding }: Stop, at: At) {
    const { how, stops, side } = mate,
      { step } = PLACE,
      here = { x: how.x, y: how.y },
      go = { pace: ROUND.strolls, stay: Infinity };
    const send = (...more: OutingStop[]) => {
      stops.push(...more);
      mate.since = 0;
      this.world.outings.onward(how);
    };
    // It is in their hands now, or not to come any more.
    const { sack } = mate;
    if (sack && how.bag) sacks.splice(sacks.indexOf(sack), 1);
    if (sack && !sacks.includes(sack)) mate.sack = undefined;
    if (!mate.since) return;
    if (mate.sack) {
      const { at: facing, down } = mate.sack;
      if (!down) return;
      send(
        { ...go, to: here, facing, stay: ROUND.lifts, work: 'lift' },
        {
          ...{ ...go, to: waitsAt(at, side), bag: true, work: 'load' },
          facing: at(-1, side * step.aside),
        },
      );
      return;
    }
    if (!free(mate)) return;
    const next = sacks.find((one) => !crew.some((of) => of.sack === one && !over(of.how)));
    if (next) {
      mate.sack = next;
      // The next one is the other's.
      crew.push(...crew.splice(crew.indexOf(mate), 1));
      send({ ...go, to: toward(next.at, how, PLACE.reach), facing: next.at });
    } else if (boarding === undefined) {
      // They wait for the next one where they stand.
      if (stops.at(-1)!.facing !== call.at) send({ ...go, to: here, facing: call.at });
    } else if (!mate.boards && boarding >= (side < 0 ? ROUND.second : 0)) {
      // First whoever is by the curb: they have the shorter way.
      mate.boards = true;
      const aside = side * step.aside;
      send({ ...go, to: at(step.behind - 0.1, aside), facing: at(-1, aside) });
    }
  }

  /** Those who still have their bag take it home. */
  private home({ neighbors = [] }: Stop) {
    for (const { how } of neighbors) if (how?.bag) this.world.outings.recall(how);
  }
  /** Nothing comes of that stop, now or later. */
  private skip() {
    if (this.stop) this.round!.been.push(this.stop.spot.at);
    if (this.stop && this.calledFor) this.tried.push(this.stop.spot);
    this.leave();
  }
  /** Nothing comes of that stop any more, or it is over. */
  private leave() {
    const { stop, truck } = this;
    if (truck) truck.run.loading = false;
    if (truck) truck.nearer = undefined;
    if (!stop) return;
    this.stop = undefined;
    this.home(stop);
    for (const { how } of stop.crew) this.world.outings.recall(how);
  }

  /**
   * The bags that lie by the truck, once they are large enough to be drawn; everyone else is there
   * like anyone in the street.
   */
  show(admitted: VisibleAgent[], zoom: number) {
    const { stop } = this;
    if (!stop || zoom < ROUND.sacks) return;
    const { tile, perMeter } = stop.spot.life;
    for (const { at, seed, down } of stop.sacks) {
      if (!down) continue;
      const [lng, lat] = tileToLngLat(tile, { x: at.x * perMeter, y: at.y * perMeter });
      admitted.push({
        ...{ kind: 'person', lng, lat, ahead: [lng, lat], flap: 0, prop: 'works' },
        works: { kind: 'sack', length: 0.6, width: 0.5 },
        fieldLabel: 'Garbage bag (simulated)',
        drawSeed: drawSeedOf(seed, 0),
      });
    }
  }

  clear() {
    this.leave();
    if (this.truck) this.world.service.remove(this.truck.run.id);
    for (const id of this.stuck?.ids ?? []) this.world.service.remove(id);
    this.truck = this.stuck = this.round = this.wait = undefined;
  }
}
