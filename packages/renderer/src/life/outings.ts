/**
 * People who come out for a moment to do something and go back: a neighbor with a bag for the
 * garbage truck, or some of a crew who get down from it. They walk from place to place, stay at each
 * for as long as it takes, and go back to where they came from.
 */
import { PEOPLE } from './config';
import type { Hose } from './fire-call';
import { FreeGround } from './free-ground';
import { turnToward } from './gatherer-motion';
import { bodiesOverlap, segmentBody, type Body, type Point } from './occupancy';
import {
  anyone,
  newcomer,
  onOpenGround,
  roomBeside,
  scaled,
  turnTo,
  walkAlong,
  walkOn,
  type FootWorld,
  type Guard,
  type Walk,
} from './on-foot';
import { walkFlap, type PersonLook, type PersonPose } from './people';
import { random } from './random';
import type { Gatherer, Mover, TileLife, VisibleAgent, Walker } from './simulate';
import { doorsNear } from './street-doors';
import type { StreetWork } from './street-works';

export const OUTINGS = {
  /** So many people at once at most, all over the map. */
  most: 20,
  /** From how far neighbors come, m, how much of the ground is looked at in a step, cells, and how
   * long it is remembered after somebody last asked for a way across it, s: less where cars stand. */
  reach: 35,
  looks: 120,
  keeps: { sidewalk: 60, street: 3 },
  /** Where nobody could stand they go to the nearest place that is no further off than this, m; and
   * all the ground that is as near to it as that is at hand from there. */
  beside: 3,
  near: 1.5,
  /** How far a crew may have to go along a truck and a wall before there is room to walk about, m. */
  gap: 9,
  /** Someone in the doorway: they try again after so many s, and so many times. */
  doorway: { wait: 0.5, tries: 12 },
  /** They give up when a way takes so many s, and so many times as long as it should. */
  patience: [10, 2.5],
  /** How fast they turn to what they came for, rad/s; those who keep their places do so slowly. And
   * at most when they step round someone. */
  turn: { one: 4, several: 1.2, most: 6 },
  /** For how long a neighbor out alone stands before someone who is in their way, s. */
  yields: 0.4,
  /** Where near enough will do (`OutingStop.near`) they stay there once they are held up for so long, s. */
  settles: 1.5,
  /** How wide a space a neighbor needs, m, and one of a crew, and how much of it they take up. */
  room: { neighbor: 1.3, crew: 0.8, body: 0.6 },
  /** A crew looks out for what drives past: no step before a vehicle that is there in so many s. */
  lookout: { near: 25, ahead: 1.5 },
  /** How far apart a crew keep from each other, m. */
  apart: 0.9,
  /** Those who go back by the way they came remember where they were every so many m. */
  crumbs: 1.2,
  /** Nearer to a place than this, m, they are there. */
  here: 0.3,
} as const;
type Heading = { readonly hx: number; readonly hy: number };
/** Keeps their chances apart from whatever else is made of the same seed. */
const SALT = 0x6f757469;

export type OutingStop = {
  /** Where they go, m in the tile, and what they turn to when they are there. */
  to: Point;
  facing?: Point;
  /** m/s on the way there. */
  pace: number;
  /** What they drag comes in pulls, each so long, s: on the average they are as fast as that. */
  tugs?: number;
  /** They walk there backwards. */
  backward?: true;
  /** So near to it, m, will do for whoever finds others in their way. */
  near?: number;
  /** How long they stay, s. `Infinity`: until `onward`. */
  stay: number;
  /** What they do there, and what they are at on the way there already. */
  work?: StreetWork;
  underway?: StreetWork;
  /** What their arms do there. */
  pose?: PersonPose;
  /** They have a bag on the way there, and leave it there, unless the next stop has one too: then
   * they hold on to it. */
  bag?: true;
};
export type Outing = {
  life: TileLife;
  /** Decides whatever is left to chance about them. */
  seed: number;
  /** Where they come out and go back to, m in the tile. */
  from: Point;
  /** One after another; then they go home, at `pace`, m/s. There may be more while they are out. */
  stops: readonly OutingStop[];
  pace: number;
  /** Crew walk where they like, in the street too; neighbors only on open ground. */
  who: 'neighbor' | 'crew';
  /** Who they are: one, or up to four who go as one body, each with their own place in it. */
  looks: readonly Partial<PersonLook>[];
  /** What to call them, unless they are just anyone: "… (simulated)". */
  label?: string;
  /** They are only about: something can startle them (`startle`), and send them home. */
  idles?: true;
  /** Whoever of them waves calls the rescue boat. */
  hails?: true;
  /** They keep their elbows in, as vehicles drive past them on both sides. */
  slim?: true;
  /** What they are at is no time to be happy, as whoever stands about is now and then. */
  busy?: true;
  /** They go back by the way they came, not by the shortest: that is where their hose lies. */
  retraces?: true;
  /** They come out only after so long, s. */
  later?: number;
};
/** How it goes, for whoever sent them: kept up to date for as long as it does. */
export type OutingState = {
  /** `lost`: there was no way, or they gave up; they are on their way back, or gone. */
  state: 'going' | 'there' | 'home' | 'over' | 'lost';
  /** The stop they are at or on the way to. */
  stop: number;
  /** Where they are, m in the tile, and which way they face. */
  x: number;
  y: number;
  hx: number;
  hy: number;
  /** Whether they have a bag; and whether they are out: not before they have found their way, and
   * not once they are back in. */
  bag: boolean;
  out: boolean;
  /** How many pulls they have given what they drag (`OutingStop.tugs`), and how much of the next one. */
  pulls: number;
  /** The visitor holds them where they are (`FootWorld.held`). */
  held?: boolean;
};

/** What someone who is out has to do with it (`Gatherer.sent`). */
export type Sent = {
  looks: Outing['looks'];
  /** All of them, if they are several. */
  company?: Walker[];
  /** The visitor can't pick them up. */
  stays?: true;
  /** Drivers brake for them only where they are in the street. */
  inStreet?: boolean;
  bag?: true;
  work?: StreetWork;
  /** The hose they hold, for as long as whoever sent them says so (life/fire-crew.ts). */
  hose?: Hose;
  /** For how long they have been at that, s. */
  worked?: number;
  pose?: PersonPose;
  label?: string;
  idles?: true;
  hails?: true;
  slim?: true;
  /** They have a lit wand in their hand. */
  wand?: true;
};
/** What there is to see of them, where anyone else in their place has this `look`. */
export function outForAWhile(
  { sent, pause, walked }: Gatherer,
  look: PersonLook,
): Partial<VisibleAgent> {
  const { looks, company, bag, work, worked, hose, label, hails, wand } = sent!;
  const still = pause > 0;
  const people = looks.map(({ figure, kind, pose = sent!.pose }, i): PersonLook => {
    const one = company?.[i];
    return {
      ...look,
      ...(kind && { kind }),
      ...(pose && still && { pose }),
      ...(one && {
        ...{ figure: one.figure, paint: one.shirt, lateral: one.lateral, back: one.back },
        flap: still ? 0 : walkFlap(walked, PEOPLE.stride, one.step),
      }),
      ...(figure && look.figure !== 'umbrella' && { figure }),
    };
  });
  return {
    people,
    ...(bag && { bag }),
    ...(work && { work, worked }),
    ...(hose && { hose }),
    ...(label && { fieldLabel: label }),
    ...(hails && still && sent!.pose === 'wave' && { hails }),
    ...(wand && { wand }),
  };
}

/** Whoever could come out to a place. */
export type Call = {
  /** The place, or the nearest to it where someone could stand, m in the tile: to send them to. */
  at: Point;
  /** Their doorsteps, m in the tile, the nearest first, and how far it is to walk from there, m;
   * undefined for as long as it takes to find out. */
  doors?: readonly (Point & { way: number })[];
  /** Whether they could walk to another place near there, once that is known. */
  leadsTo?: (at: Point) => boolean;
};

type Ground = {
  life: TileLife;
  street: boolean;
  /** How wide a space it has room for, m. */
  side: number;
  free: FreeGround;
  /** All of it has been looked at; and until when it is remembered. */
  known: boolean;
  until: number;
};
type Trip = {
  outing: Outing;
  how: OutingState;
  rng: () => number;
  /** Where they come out: `from`, or for a crew right beside their truck, if that is inside it. */
  door: Point;
  /** Who is about to come out, and how they walk once they have. */
  comer?: Gatherer;
  walk?: Walk;
  /** Whether they have a way by now, and the corners they came by, to go back past if need be. */
  found: boolean;
  trail: Point[];
  /** They have set off home along it once. */
  back?: true;
  /** How long they are at this by now, s, and at most. */
  spent: number;
  limit: number;
  /** Seconds until they try the door again, or left to stay; and whether they are not to stay. */
  wait: number;
  tries: number;
  hastes: boolean;
  /** How long something still has them stand where they are, s, and whether they go home then. */
  startled?: { left: number; leaves: boolean };
};

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** How fast they are `pulls` pulls on, of their pace: hardly at all in between. */
const tug = (pulls: number) => 0.2 + 1.6 * Math.sin(Math.PI * pulls) ** 2;
const hits = ({ x, y }: Point, body: Body) => {
  const side = OUTINGS.room.body;
  return bodiesOverlap({ x, y, hx: 1, hy: 0, length: side, width: side }, body, 0.05);
};

export class Outings {
  private readonly trips = new Map<OutingState, Trip>();
  private readonly calls = new Map<Call, Ground>();
  private grounds: Ground[] = [];
  /** Neighbors the visitor picked up and set down elsewhere, until they are out of sight. */
  private readonly strays = new Set<Mover>();
  private time = 0;

  constructor(private readonly world: FootWorld) {}

  /** Whether there is nothing to do, as there is until someone is sent. */
  get idle() {
    return !this.trips.size && !this.grounds.length && !this.strays.size;
  }
  /** How many more could go out now. */
  get room() {
    let left: number = OUTINGS.most;
    for (const { outing } of this.trips.values()) left -= outing.looks.length;
    return left;
  }
  clear() {
    for (const trip of this.trips.values()) this.end(trip, 'lost');
    for (const call of this.calls.keys()) call.doors = [];
    this.calls.clear();
    this.grounds = [];
    this.strays.clear();
  }

  /** Sends people out, and says how they are getting on. Where too many are out they are `lost`. */
  send(outing: Outing): OutingState {
    const { from, stops, seed, looks } = outing;
    const [first] = stops;
    const far = (first && dist(from, first.to)) || 1;
    const how: OutingState = {
      ...{ state: 'going', stop: 0, x: from.x, y: from.y },
      hx: first ? (first.to.x - from.x) / far : 1,
      hy: first ? (first.to.y - from.y) / far : 0,
      ...{ bag: !!first?.bag, out: false, pulls: 0 },
    };
    if (first && looks.length && looks.length <= this.room)
      this.trips.set(how, {
        ...{ outing, how, rng: random(seed ^ SALT), door: from, found: false, trail: [] },
        ...{ spent: 0, limit: Infinity, wait: outing.later ?? 0, tries: 0, hastes: false },
      });
    else how.state = 'lost';
    return how;
  }
  /** They are done at their stop and go on; if they aren't there yet, they don't stay. */
  onward(how: OutingState) {
    const trip = this.trips.get(how);
    if (trip) trip.hastes = how.state === 'going' || how.state === 'there';
  }
  /** Where they have got to is near enough: they are there. */
  settle(how: OutingState) {
    const trip = this.trips.get(how);
    if (!trip?.walk || how.state !== 'going') return;
    this.arrive(trip, trip.outing.stops[how.stop]!);
    this.tell(trip);
  }
  /** Home at once, with whatever they carry. */
  recall(how: OutingState) {
    const trip = this.trips.get(how);
    if (!trip || (how.state !== 'going' && how.state !== 'there')) return;
    if (trip.walk) this.turn(trip, 'home');
    else this.end(trip, 'over');
  }

  /** Something got whoever `idles` out there: they stand for a moment, and `leaves` them no wish to stay. */
  startle(person: Gatherer, seconds: number, leaves: boolean) {
    for (const trip of this.trips.values())
      if (trip.walk?.person === person) {
        trip.startled = { left: seconds, leaves };
        Object.assign(person, { pause: seconds, pace: 0 });
      }
  }

  /**
   * They are at their stop and have their hands on something that moves: `dt` seconds later they are
   * on their way to this place, m, and to this heading.
   */
  follow(how: OutingState, to: Point & { hx: number; hy: number }, dt: number) {
    const trip = this.trips.get(how);
    if (!trip?.walk || how.state !== 'there' || how.held) return;
    const { person } = trip.walk,
      { perMeter } = trip.outing.life;
    const far = dist(how, to),
      share = Math.min(1, (1.2 * dt) / Math.max(1e-9, far));
    face(person, to, dt);
    person.x += (to.x - how.x) * share * perMeter;
    person.y += (to.y - how.y) * share * perMeter;
    person.walked += far * share;
    person.pace = ((far * share) / dt) * perMeter;
    person.pause = far > 0.1 * dt ? 0 : 1;
    this.tell(trip);
  }
  /**
   * What they are at just now, for whoever has more to do at a stop than one thing: where they stand
   * they turn to `heading` and do that `work`, even while the visitor holds them. A lit `wand` they
   * have in their hand wherever they go.
   */
  act(
    how: OutingState,
    { work, heading, wand }: { work?: StreetWork; heading?: Heading; wand?: boolean },
    dt: number,
  ) {
    const trip = this.trips.get(how);
    if (!trip?.walk) return;
    const { person } = trip.walk,
      sent = person.sent!;
    if (wand) sent.wand = true;
    else delete sent.wand;
    if (how.state !== 'there') return;
    if (work) sent.work = work;
    else delete sent.work;
    if (heading) face(person, heading, dt);
    this.tell(trip);
  }
  /** Gone at once: they are in at a door, or have got into something. */
  dismiss(how: OutingState) {
    const trip = this.trips.get(how);
    if (trip) this.end(trip, 'over');
  }

  /**
   * Asks who could come to `at`, a place at the curb, m in the tile: the houses on that side of the
   * street from which it is no more than `reach` m to walk over open ground; with `street`, those on
   * the other side of it too. The answer takes some steps.
   */
  callOut(life: TileLife, at: Point, reach: number = OUTINGS.reach, street = false): Call {
    const ground = this.groundAt(
      life,
      at,
      reach,
      street,
      OUTINGS.room[street ? 'crew' : 'neighbor'],
    );
    const call: Call = { at: ground.free.middle };
    this.calls.set(call, ground);
    return call;
  }

  /** Who it is that is out; undefined while nobody is, or their tile is away. */
  whoIs(how: OutingState): { life: TileLife; person: Gatherer } | undefined {
    const { outing, walk } = this.trips.get(how) ?? {};
    if (outing && walk && this.world.state(outing.life) === 'here')
      return { life: outing.life, person: walk.person };
  }

  /** The visitor has picked `person` up, who goes on as `mover`. */
  lifted(person: Gatherer, mover: Mover) {
    for (const trip of this.trips.values())
      if (trip.walk?.person === person) {
        this.end(trip, 'lost');
        this.strays.add(mover);
      }
  }

  /** `seen`: whether people are to be seen at all this far out; if not, nobody is in their way. */
  step(dt: number, guard: Guard, seen: boolean) {
    const { world } = this;
    this.time += dt;
    this.look();
    for (const trip of this.trips.values()) {
      const { outing, walk } = trip;
      const { life } = outing;
      const state = world.state(life);
      if (state === 'gone') this.end(trip, 'lost');
      if (state !== 'here') continue;
      if (!walk) {
        this.comeOut(trip, dt, guard, seen);
        continue;
      }
      const { person } = walk;
      if (life.hides(person)) continue;
      if (!life.gatherers.includes(person)) this.end(trip, 'lost');
      else if (!(trip.how.held = world.held(person)) && !this.gathers(trip, person, dt))
        this.goOn(trip, walk, dt, guard, seen);
    }
    for (const mover of this.strays) if (world.dismiss(mover)) this.strays.delete(mover);
  }

  /** Whether they still have to get over what startled them. */
  private gathers(trip: Trip, person: Gatherer, dt: number): boolean {
    const { startled, how } = trip;
    if (!startled) return false;
    if ((startled.left -= dt) > 0) {
      person.pause = startled.left;
      return true;
    }
    delete trip.startled;
    person.pause = how.state === 'there' ? 1 : 0;
    if (startled.leaves) this.recall(how);
    return false;
  }

  /** Looks at some more of the ground, and answers one of those who asked who could come. */
  private look() {
    // One with a street in it is soon forgotten, but not while somebody waits to hear of it.
    for (const ground of this.calls.values()) if (ground.street) this.kept(ground);
    this.grounds = this.grounds.filter(
      ({ life, until }) => until > this.time && this.world.state(life) !== 'gone',
    );
    const here = ({ life }: Ground) => this.world.state(life) === 'here';
    const ground = this.grounds.find((one) => !one.known && here(one));
    if (ground) {
      ground.known = ground.free.grow(OUTINGS.looks);
      return;
    }
    for (const [call, ground] of this.calls) {
      const { life, free, side, known } = ground;
      if (this.grounds.includes(ground) && !(known && here(ground))) continue;
      const open = (p: Point) => this.world.open(life, p, side + 0.05);
      const doors = known ? doorsNear(life.geo, life.perMeter, free, open) : [];
      call.doors = doors
        .map((at) => ({ ...at, way: free.way(at) }))
        .filter(({ way }) => way <= free.reach);
      call.leadsTo = reached(free);
      this.calls.delete(call);
      return;
    }
  }
  private groundAt(life: TileLife, at: Point, reach: number, street: boolean, side: number) {
    const { world } = this;
    const taken = [...world.fixed(life), ...(street ? standing(life, world) : [])].filter(
      (body) => dist(body, at) < reach + body.length,
    );
    const free = roomBeside(world, life, taken, side, street);
    const ground: Ground = {
      ...{ life, street, side, known: false, until: Infinity },
      free: new FreeGround(nearest(at, free) ?? at, reach, OUTINGS.near, free),
    };
    this.grounds.push(ground);
    return this.kept(ground);
  }
  private kept(ground: Ground) {
    ground.until = this.time + OUTINGS.keeps[ground.street ? 'street' : 'sidewalk'];
    return ground;
  }
  /** The ground between two places, shared by all who go to one of them. */
  private groundBetween(life: TileLife, a: Point, b: Point, street: boolean, side: number) {
    const both = [a, b];
    const ground =
      this.grounds.find(({ free, known, ...one }) => {
        if (one.life !== life || one.street !== street || one.side !== side) return false;
        const { middle, reach } = free;
        if (both.some((p) => dist(p, middle) > reach)) return false;
        if (both.some((p) => dist(p, middle) <= OUTINGS.beside)) return true;
        return known && both.every((p) => !!nearest(p, reached(free)));
      }) ??
      this.groundAt(life, b, Math.max(street ? 0 : OUTINGS.reach, dist(a, b) + 6), street, side);
    return this.kept(ground);
  }

  /** How they get from one place to another; `later`: not known yet. */
  private wayTo({ outing, door }: Trip, a: Point, b: Point): Point[] | 'later' | undefined {
    const { life, who, looks } = outing;
    const street = who === 'crew';
    if (street && this.straight(life, a, b)) return [a, b];
    const wide = Math.max(...looks.map(({ lateral = 0 }) => Math.abs(lateral)));
    const side = OUTINGS.room[who] + (looks.length > 1 ? 2 * wide : 0);
    const { free, known } = this.groundBetween(life, a, b, street, side);
    if (!known) return 'later';
    const to = nearest(b, reached(free));
    const others = this.standing(outing);
    let path = to && free.route(a, to, others);
    if (street && to && !path) {
      // Between a truck and a wall there may only be room to go along them.
      const out = nearest(a, (p) => reached(free)(p) && this.straight(life, a, p), 0, OUTINGS.gap);
      const on = out && free.route(out, to, others);
      if (on) path = [a, ...on];
    }
    // Nothing keeps a crew from getting right there, or anyone from going in at their own door.
    if (street || (path && b === door)) return [...(path ?? [a]), b];
    return path;
  }
  /** Where the others are who stand about, to walk round. */
  private standing(but: Outing): Point[] {
    return [...this.trips.values()]
      .filter(({ outing, how }) => outing !== but && how.state === 'there')
      .map(({ how }) => how);
  }
  /** Whether a crew could go straight there: past every vehicle but those they are at. */
  private straight(life: TileLife, a: Point, b: Point) {
    const { body } = OUTINGS.room;
    const strip = { ...segmentBody(a, b), width: body };
    const taken = [...this.world.fixed(life), ...standing(life, this.world)];
    if (taken.some((one) => !hits(a, one) && !hits(b, one) && bodiesOverlap(strip, one, 0)))
      return false;
    const steps = Math.ceil(2 * dist(a, b));
    for (let i = 1; i < steps; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
      if (!this.world.open(life, p, body, true)) return false;
    }
    return true;
  }

  /** Out of the door, or down from the truck. */
  private comeOut(trip: Trip, dt: number, guard: Guard, seen: boolean) {
    const { outing, how, rng } = trip;
    const { life, from, stops, who } = outing;
    if ((trip.wait -= dt) > 0) return;
    const { to } = stops[0]!;
    if (who === 'crew' && !trip.comer) {
      const taken = standing(life, this.world);
      const { body } = OUTINGS.room;
      const beside = (p: Point) =>
        !taken.some((one) => hits(p, one)) && this.world.open(life, p, body, true);
      trip.door = nearest(from, beside, Math.atan2(to.y - from.y, to.x - from.x)) ?? from;
    }
    const { door } = trip;
    const path = this.wayTo(trip, door, to);
    if (path === 'later') return;
    if (!path) {
      this.end(trip, 'lost');
      return;
    }
    const person = (trip.comer ??= someone(outing, door, path, rng));
    // Someone is right before the door.
    if (who === 'crew' ? this.crowded(person, door) : seen && !guard(life, person, person)) {
      trip.wait = OUTINGS.doorway.wait;
      if (++trip.tries > OUTINGS.doorway.tries) this.end(trip, 'lost');
      return;
    }
    life.gatherers.push(person);
    trip.walk = { person, ...walkAlong(path), stuck: 0, pushes: 0 };
    trip.trail = [door];
    how.out = true;
    this.turn(trip, 'going');
    this.setOff(trip, path);
    this.tell(trip);
  }

  private goOn(trip: Trip, walk: Walk, dt: number, guard: Guard, seen: boolean) {
    const { outing, how } = trip;
    const { life, stops, who, looks } = outing;
    const { person } = walk;
    const { perMeter } = life;
    const crew = who === 'crew',
      several = looks.length > 1;
    const stop = stops[how.stop]!;
    const anywhere = () => true;
    let stands: (before: Gatherer) => boolean = anywhere;
    if (seen) stands = crew ? this.inStreet(life, person) : onOpenGround(life, person, guard);
    if (how.state === 'there') {
      const by = OUTINGS.turn[several ? 'several' : 'one'] * dt;
      if (stop.facing) turnTo(person, perMeter, stop.facing, by, crew ? anywhere : stands);
      if (stop.work) person.sent!.worked! += dt;
      if ((trip.wait -= dt) <= 0 || trip.hastes) {
        const next = stops[how.stop + 1];
        trip.hastes = false;
        if (next) how.stop++;
        const near = (p: Point) => !!next && dist(p, next.to) < OUTINGS.here;
        // What comes next right where they stand, or were to stand, they do without a step.
        if (next && (near(stop.to) || near(scaled(person, 1 / perMeter)))) this.arrive(trip, next);
        else this.turn(trip, next ? 'going' : 'home');
      }
    } else if (trip.found || this.findWay(trip, walk)) {
      const goes = how.state === 'going',
        corner = walk.next,
        was = { ...person };
      // Through deep water it takes them longer, and that counts for less.
      const wanted = goes ? stop.pace * (stop.tugs ? tug(how.pulls) : 1) : outing.pace,
        pace = Math.min(wanted, life.stride(person) / perMeter);
      const another = () => void this.findWay(trip, walk);
      const waits = several || crew ? undefined : OUTINGS.yields;
      const step = () => walkOn(walk, perMeter, pace, dt, stands, another, !several, waits);
      let went = step();
      if (walk.next === corner + 1) {
        if (goes && !outing.retraces) trip.trail.push(walk.path[corner]!);
        // Past a corner they go on at once, instead of standing still for a step.
        if (walk.next < walk.path.length) went = step();
      }
      if (went === 'squeezed') {
        guard.remove(person);
        // Not even then into the street, but for a shoulder, nor one of a crew through a car.
        const fits = (g: Gatherer) => life.canIdle(g) || this.fits(life, g);
        const legal = crew
          ? !seen || this.inStreet(life, person, true)(was)
          : fits(person) || !fits(was);
        if (!legal) Object.assign(person, was);
      }
      if (outing.retraces && goes) {
        const at = scaled(person, 1 / perMeter);
        if (dist(at, trip.trail.at(-1)!) > OUTINGS.crumbs) trip.trail.push(at);
      }
      const { hx, hy } = person;
      Object.assign(person, { hx: was.hx, hy: was.hy });
      turnToward(person, hx, hy, OUTINGS.turn.most * dt);
      if (person.momentFacing) person.momentFacing = { hx: -person.hx, hy: -person.hy };
      // Near enough: beside whoever got there first, or a step from the truck.
      const there =
        went === 'there' ||
        (went === 'beside' && (goes || crew)) ||
        (goes &&
          walk.stuck > OUTINGS.settles &&
          dist(scaled(person, 1 / perMeter), stop.to) < (stop.near ?? 0));
      trip.spent += dt * (pace / wanted);
      if (goes && stop.tugs) how.pulls += (dt * (pace / wanted)) / stop.tugs;
      if (goes) {
        if (there) this.arrive(trip, stop);
        else if (trip.spent > trip.limit) this.turn(trip, 'lost');
      } else if (there || trip.spent > trip.limit) {
        this.end(trip, there && how.state === 'home' ? 'over' : 'lost');
        guard.remove(person);
        return;
      }
    }
    this.tell(trip);
  }
  /** Looks for a way from where they are; whoever has none goes home, back the way they came. */
  private findWay(trip: Trip, walk: Walk): boolean {
    const { outing, how } = trip;
    const { life, stops } = outing;
    const here = scaled(walk.person, 1 / life.perMeter);
    const goes = how.state === 'going';
    if (!goes && outing.retraces && !trip.back) {
      trip.back = true;
      this.setOff(trip, [here, ...trip.trail.slice().reverse()]);
      return true;
    }
    const path = this.wayTo(trip, here, goes ? stops[how.stop]!.to : trip.door);
    trip.found = !!path && path !== 'later';
    if (path === 'later') walk.person.pause = 1;
    else if (path) this.setOff(trip, path);
    else if (goes) this.turn(trip, 'lost');
    else this.setOff(trip, [here, ...trip.trail.slice().reverse()]);
    return trip.found;
  }
  private setOff(trip: Trip, path: Point[]) {
    const { outing, walk, how } = trip;
    const pace = how.state === 'going' ? outing.stops[how.stop]!.pace : outing.pace;
    const [least, times] = OUTINGS.patience;
    const far = path.reduce((sum, p, i) => sum + (i ? dist(p, path[i - 1]!) : 0), 0);
    // Whoever has to look for another way has no more time for it.
    if (trip.limit === Infinity) trip.limit = least + (times * far) / pace;
    trip.found = true;
    walk!.person.pause = 0;
    Object.assign(walk!, walkAlong(path));
  }
  /** There: what they carry they leave, unless they are to go on with it. */
  private arrive(trip: Trip, stop: OutingStop) {
    const { how, outing } = trip;
    const { person } = trip.walk!;
    how.state = 'there';
    trip.wait = stop.stay;
    Object.assign(person, { pause: 1, pace: 0 });
    this.about(person, false);
    this.has(trip, !!stop.bag && !!outing.stops[how.stop + 1]?.bag, stop.work, stop.pose);
  }
  /** On to the next stop, or home: they only have to find their way. */
  private turn(trip: Trip, state: 'going' | 'home' | 'lost') {
    const { how, outing } = trip;
    const { person } = trip.walk!;
    const stop = state === 'going' ? outing.stops[how.stop]! : undefined;
    how.state = state;
    trip.walk!.stuck = 0;
    Object.assign(trip, { found: false, spent: 0, limit: Infinity });
    this.about(person, !!stop?.backward);
    this.has(trip, stop ? !!stop.bag : how.bag, stop?.underway);
  }
  /** Those who walk backwards turn round without anyone seeing it, only their way does. */
  private about(person: Gatherer, backward: boolean) {
    if (backward === !!person.momentFacing) return;
    const { hx, hy } = person;
    if (backward) person.momentFacing = { hx, hy };
    else delete person.momentFacing;
    Object.assign(person, { hx: -hx, hy: -hy });
  }
  private has({ how, walk }: Trip, bag: boolean, work?: StreetWork, pose?: PersonPose) {
    const sent = walk!.person.sent!;
    how.bag = bag;
    if (bag) sent.bag = true;
    else delete sent.bag;
    if (work) Object.assign(sent, { work, worked: 0 });
    else delete sent.work;
    if (pose) sent.pose = pose;
    else delete sent.pose;
  }
  /** Where they are by now, for whoever sent them, and whether drivers have to look out for them. */
  private tell({ outing, how, walk }: Trip) {
    const { life, who } = outing;
    const { person } = walk!;
    const { hx, hy } = person.momentFacing ?? person;
    Object.assign(how, scaled(person, 1 / life.perMeter), { hx, hy });
    if (who === 'crew') person.sent!.inStreet = !life.canIdle(person);
  }
  private end({ outing, how, walk }: Trip, state: 'over' | 'lost') {
    this.trips.delete(how);
    how.state = state;
    how.out = false;
    if (walk && outing.life.gatherers.includes(walk.person))
      outing.life.releaseGatherer(walk.person);
  }

  /** Whether they are on ground where they may be, without room to spare. */
  private fits(life: TileLife, person: Gatherer, street = false) {
    return this.world.open(life, scaled(person, 1 / life.perMeter), OUTINGS.room.body, street);
  }
  /** Whether one of a crew would walk right into someone else who is out. */
  private crowded(person: Gatherer, at: Point, before?: Point) {
    for (const { walk, how } of this.trips.values()) {
      if (!walk || walk.person === person) continue;
      const near = dist(at, how);
      if (near < OUTINGS.apart && (!before || near < dist(before, how))) return true;
    }
    return false;
  }
  /** A step where they like, but through nobody and nothing, and not right before a vehicle, unless
   * they have been waiting for long enough and `press` on. */
  private inStreet(life: TileLife, person: Gatherer, press = false) {
    const { near, ahead } = OUTINGS.lookout;
    const { perMeter } = life;
    const bodies: Body[] = [];
    for (const m of life.movers) {
      if (!m.vehicle || dist(m, person) > near * perMeter || !this.world.out(life, m)) continue;
      const body = life.groundBodies(m)[0]!;
      const way = ((m.v ?? 0) / perMeter) * ahead;
      const [x, y] = [body.x + (body.hx * way) / 2, body.y + (body.hy * way) / 2];
      bodies.push(body);
      if (!press && way) bodies.push({ ...body, x, y, length: body.length + way });
    }
    return (was: Gatherer) => {
      const [at, before] = [scaled(person, 1 / perMeter), scaled(was, 1 / perMeter)];
      return (
        !bodies.some((body) => hits(at, body) && !hits(before, body)) &&
        (press || !this.crowded(person, at, before)) &&
        (this.fits(life, person, true) || !this.fits(life, was, true))
      );
    };
  }
}

/** They turn that way, for `dt` seconds. */
function face(person: Gatherer, { hx, hy }: Heading, dt: number) {
  // Whoever had no way to go hasn't turned to anything yet.
  if (person.hx || person.hy) turnToward(person, hx, hy, OUTINGS.turn.one * dt);
  else Object.assign(person, { hx, hy });
}

/** Who comes out of the door, or down from the truck, to go that way. */
function someone(
  { life, looks, who, label, hails, slim, busy: atWork, stops, idles }: Outing,
  from: Point,
  way: Point[],
  rng: () => number,
) {
  const several = looks.length > 1,
    stays = several || who === 'crew',
    busy = stays || stops.some(({ pose }) => pose);
  // The last of them comes out of the door behind the others.
  const behind = several ? Math.max(0, ...looks.map(({ back = 0 }) => back)) : 0;
  const to = way.find((p) => dist(p, from) > behind) ?? way.at(-1)!;
  const company = looks.map(({ figure, paint, lateral = 0, back = 0 }): Walker => {
    const one = anyone(figure === 'child' ? 'child' : 'adult', rng);
    return {
      ...one,
      shirt: paint ?? one.shirt,
      // Nobody has a hand free for an umbrella at work, with others or to wave with.
      ...(busy && { umbrella: 2 }),
      ...(several && { lateral, back }),
    };
  });
  const one = newcomer(life, from, to, 0.01 * rng(), company[0]!);
  const person: Gatherer = {
    // They show however few people are out.
    ...one,
    ...{ x: one.x + one.hx * behind * life.perMeter, y: one.y + one.hy * behind * life.perMeter },
    // Those who keep their places take their time to turn.
    ...((several || atWork) && { behavior: 'work' }),
    sent: {
      looks,
      ...(several && { company }),
      ...(stays && { stays }),
      ...(label && { label }),
      ...(idles && { idles }),
      ...(hails && { hails }),
      ...(slim && { slim }),
    },
  };
  return person;
}

/** The vehicles that stand about in the street. */
const standing = (life: TileLife, world: FootWorld): Body[] =>
  life.movers
    .filter((m) => m.vehicle && (m.v ?? 0) < 0.3 * life.perMeter && world.out(life, m))
    .flatMap((m) => life.groundBodies(m));

const reached = (ground: FreeGround) => (p: Point) => ground.way(p) < Infinity;
/** The nearest place to another, not too far off, that will do: on that `side` of it if it can be. */
function nearest(
  to: Point,
  will: (p: Point) => boolean,
  side = 0,
  reach: number = OUTINGS.beside,
): Point | undefined {
  for (let far = 0; far <= reach; far += 0.5) {
    const tries = Math.max(1, 12 * far);
    for (let i = 0; i < tries; i++) {
      const turn = side + ((i % 2 ? 1 : -1) * Math.PI * Math.ceil(i / 2)) / (tries / 2);
      const at = { x: to.x + far * Math.cos(turn), y: to.y + far * Math.sin(turn) };
      if (will(at)) return at;
    }
  }
}
