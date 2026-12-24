/**
 * Who comes when a walking vendor calls (SPEC.md §4 "Street peddlers"): neighbors out of the houses
 * near by and a walker or two, children first, unless the pack has it otherwise (`buyers`). They
 * hurry over the open ground on the vendor's side of the street, stand around the vendor, are served
 * one after another, and go back to where they came from. Nobody of this is there before a click,
 * and nobody new stays after it.
 */
import type { EmojiMood, PeddlerServing } from '@atlas/shared';
import { hotAt, MAX_TILE_AGENTS } from './config';
import { FreeGround } from './free-ground';
import { steerGatherer, turnToward } from './gatherer-motion';
import { bodiesOverlap, type Body, type Point } from './occupancy';
import {
  parasolBody,
  peddlerBodies,
  type PeddlerOwner,
  type PeddlerSignals,
  type Stand,
} from './peddlers';
import { SHIRT_PAINTS, UMBRELLA_PAINTS } from './people';
import { between, random, sample } from './random';
import type { Gatherer, Mover, TileLife } from './simulate';
import { doorsNear } from './street-doors';

export const BUYERS = {
  /** From how far they come, m; the longest way round anyone goes, or the vendor would be gone; and how
   * much of the ground is looked at in a step, cells. */
  reach: 45,
  far: 60,
  looks: 200,
  /** How many come at most, if the pack doesn't say, and never more than so many at once to all the
   * vendors; and how many of them were walking by, no further off than so many m. */
  most: 5,
  crowd: 15,
  passing: { most: 2, reach: 30 },
  /** Late in the evening, from so many minutes of the day on, at most two come, and at night, until
   * so many, one at times. */
  late: 1380,
  night: 300,
  /** In this share of the houses somebody is at home, and wants some: up to so many a house. */
  home: 0.75,
  perHouse: 2,
  children: 0.45,
  /** They come out one after another, s, and give up on a doorway that stays blocked for so long. */
  out: [0.4, 1.3],
  doorway: 5,
  /** How fast they come over, m/s, a child so much faster, and walk back. */
  pace: { walk: 1.3, hurry: 2, run: 3 },
  child: 1.25,
  stroll: 1.1,
  /** The vendor stops where there are so many places to stand, or most, up to this far ahead, m. */
  stops: [0, 1.5, 3, 4.5, 6],
  places: 10,
  /** How far off the vendor they stand, m; how far apart; and how much room each and the vendor have
   * to the sides and up and down where there is as much, or the drawings hide one another. */
  rings: [1.8, 2.4, 2.9, 3.4, 4],
  apart: 1.5,
  room: { each: 2.3, vendor: 2.8 },
  /** One is served in this many s; then they stay so long, happy, before they go. */
  serve: [2, 4],
  enjoy: [6, 12],
  /** This share of the children drop their ice cream after so many s, once a round, so far before
   * them, m, and get another one. */
  drop: { share: 0.125, after: 3, ahead: 1.1 },
  /** The vendor waits this long for those who hurry over, s, longer for those who walk, and for a
   * moment once the last has left. */
  patience: 40,
  pack: 1.5,
  /** Nobody there: the vendor calls again after so many s, and shrugs so many s later. */
  again: 4.5,
  shrug: 3,
  /** Someone held up looks for another way after so many s, and after twice as many squeezes past
   * whoever it is for a moment. Whoever cannot get back at all for so long is let go. */
  stuck: 1.5,
  push: 1.5,
  lost: 15,
} as const;

/** What someone who comes for something to eat has to do with it (`Gatherer.buys`). */
export type Buying = {
  holds?: PeddlerServing;
  /** Where the ice cream lies that they dropped, in units of the tile. */
  dropped?: Point;
};

type Guest = {
  life: TileLife;
  person: Gatherer;
  round: Round;
  goes: 'over' | 'back' | undefined;
  path: Point[];
  next: number;
  /** Where they stand by the vendor, and where they came from, m. */
  spot: Point;
  from: Point;
  /** Whoever was walking by, as they were. */
  walker?: Mover;
  arrived: number;
  /** Seconds left with what they got, and until they drop it. */
  enjoys?: number;
  drops?: number;
  /** The least they still had to walk to the next corner, m, and for how long that hasn't changed, s. */
  least: number;
  stuck: number;
  /** Seconds left to push past whoever is in the way. */
  pushes: number;
};
/** Someone about to set out: out of a door, or from where they are walking. */
type Comer = {
  walker: Mover | undefined;
  from: Point;
  child: boolean;
  spot: Point;
  wait: number;
  tries: number;
};
type Round = {
  life: TileLife;
  owner: PeddlerOwner;
  stand: Stand;
  at: Point;
  ground: FreeGround;
  spots: Point[];
  /** Its own, so that nobody else's day changes. */
  rng: () => number;
  since: number;
  comers?: Comer[];
  arrivals: number;
  dropped?: true;
  serving?: { guest: Guest; left: number };
  /** When the vendor called again, with nobody there, and until when they still stay. */
  again?: number;
  until?: number;
};

type Guard = {
  (
    life: TileLife,
    person: Gatherer | Mover,
    before?: Gatherer | Mover,
    ignore?: object,
    reserve?: boolean,
    identity?: Gatherer | Mover,
  ): boolean;
  remove(owner: object): void;
};
/** What they ask of the world. Places are in meters of the tile, as peddlers' are. */
export type BuyersWorld = {
  /** Whether someone could stand there: no wall, water, street or track, and in this tile. */
  open(life: TileLife, at: Point): boolean;
  /** Parked vehicles, stalls and the other vendors, m. */
  fixed(life: TileLife, caller: PeddlerOwner): Body[];
  /** Whether a walker is on their own and free to come along. */
  free(life: TileLife, walker: Mover): boolean;
  /** The time of day and the weather. */
  now(): Pick<PeddlerSignals, 'minutes' | 'rain' | 'sunAltitude'>;
  /** Whether the pointer holds someone. */
  held(owner: object): boolean;
  /** One of them goes on as the other. */
  handOver(life: TileLife, from: Mover | Gatherer, to: Mover | Gatherer): void;
  feel(life: TileLife, person: Gatherer, mood: EmojiMood): void;
  shrug(owner: PeddlerOwner): void;
  /** Whether a tile is on the map, only kept for later, or gone. */
  state(life: TileLife): 'here' | 'kept' | 'gone';
  /** Takes someone off the streets who is out of sight; false while they are to be seen. */
  dismiss(m: Mover): boolean;
};

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const lengthOf = (path: readonly Point[]) =>
  path.reduce((sum, p, i) => sum + (i ? dist(path[i - 1]!, p) : 0), 0);
const paceOf = ({ config }: PeddlerOwner) => BUYERS.pace[config.buyers?.pace ?? 'hurry'];

export class Buyers {
  private readonly rounds = new Map<PeddlerOwner, Round>();
  private readonly guests = new Map<Gatherer, Guest>();
  /** Neighbors the visitor picked up and set down elsewhere, until they are out of sight. */
  private readonly strays = new Set<Mover>();

  constructor(private readonly world: BuyersWorld) {}

  /** Whether there is nothing to do, as there is until a vendor was clicked. */
  get idle() {
    return !this.rounds.size && !this.guests.size && !this.strays.size;
  }
  clear() {
    for (const { owner } of this.rounds.values()) owner.stand = undefined;
    this.rounds.clear();
    this.guests.clear();
    this.strays.clear();
  }

  /**
   * `owner` has called: they stop where there is room, one of so many m ahead. Under the pointer they
   * stay where they are. False if they stand there already, or have nothing to serve.
   */
  call(
    life: TileLife,
    owner: PeddlerOwner,
    stops: readonly number[] = this.world.held(owner) ? [0] : BUYERS.stops,
  ): boolean {
    if (this.rounds.has(owner) || !owner.config.serves || owner.leaving) return false;
    const { world } = this;
    const fixed = world.fixed(life, owner);
    const { route, config } = owner;
    let best: { at: Point; distance: number; spots: Point[]; clear: (at: Point) => boolean };
    for (const ahead of stops) {
      const distance = owner.distance + ahead * owner.dir;
      if (ahead && (distance < 0 || distance > route.length)) break;
      const at = { x: route.a.x + route.hx * distance, y: route.a.y + route.hy * distance };
      const taken = [
        ...fixed,
        ...peddlerBodies(config.prop, at, owner.hx, owner.hy),
        // Nobody is to be seen under it.
        ...(config.parasol ? [parasolBody(at, owner.hx, owner.hy)] : []),
      ].filter((body) => dist(body, at) < BUYERS.reach + body.length);
      const clear = (p: Point) => {
        const body = { ...p, hx: 1, hy: 0, length: 1, width: 1 };
        return !taken.some((other) => bodiesOverlap(body, other, 0.05)) && world.open(life, p);
      };
      const spots = spotsRound(at, clear);
      if (!ahead || spots.length > best!.spots.length) best = { at, distance, spots, clear };
      if (spots.length >= BUYERS.places) break;
    }
    const { at, distance, spots, clear } = best!;
    owner.stand = { distance, ready: distance === owner.distance, served: 0 };
    this.rounds.set(owner, {
      ...{ life, owner, at, spots, stand: owner.stand },
      ground: new FreeGround(at, BUYERS.reach, 3, clear),
      rng: random(owner.seed ^ Math.imul(owner.callToken + 1, 0x51ed270b)),
      ...{ since: 0, arrivals: 0 },
    });
    return true;
  }

  /** The visitor has picked `person` up, who goes on as `mover`. */
  lifted(person: Gatherer, mover: Mover) {
    const guest = this.guests.get(person);
    this.guests.delete(person);
    // Whoever was walking by is one of those who are out anyway.
    if (guest && !guest.walker) this.strays.add(mover);
  }

  step(dt: number, guard: Guard) {
    const { world } = this;
    // One that starts again (`goOn`) has its turn in the next step.
    for (const round of [...this.rounds.values()]) {
      const state = world.state(round.life);
      if (state === 'here') this.goOn(round, dt, guard);
      else if (state === 'gone') this.rounds.delete(round.owner);
    }
    for (const guest of this.guests.values()) {
      const { life, person } = guest;
      const state = world.state(life);
      if (state === 'gone') this.guests.delete(person);
      if (state !== 'here' || life.hides(person)) continue;
      if (life.gatherers.includes(person)) this.walk(guest, dt, guard);
      else this.lose(guest);
    }
    for (const mover of this.strays) if (world.dismiss(mover)) this.strays.delete(mover);
  }

  private guestsOf(round: Round) {
    return [...this.guests.values()].filter((guest) => guest.round === round);
  }

  /** The vendor's side of it: who comes, who is next, and when it is over. */
  private goOn(round: Round, dt: number, guard: Guard) {
    const { owner, stand, ground } = round;
    if (owner.stand !== stand) {
      // Rain, a storm or the end of the hours: whoever has nothing yet goes home.
      this.rounds.delete(owner);
      for (const guest of this.guestsOf(round)) if (!guest.person.buys!.holds) this.sendBack(guest);
      return;
    }
    round.since += dt;
    const grown = !round.spots.length || ground.grow(BUYERS.looks);
    if (stand.ready ? dist(owner, round.at) > 0.5 : this.world.held(owner)) {
      // The pointer or someone in the way stopped them short: they stay where they got to.
      this.rounds.delete(owner);
      this.call(round.life, owner, [0]);
      return;
    }
    if (!stand.ready || !grown) return;
    round.comers = (round.comers ?? this.comers(round)).filter((comer) => {
      comer.wait -= dt;
      return comer.wait > 0 || !this.setOut(round, comer, guard);
    });
    const guests = this.guestsOf(round);
    if (!round.arrivals && !guests.length && !round.comers.length) {
      this.nobody(round);
      return;
    }
    const child = (guest: Guest) => Number(guest.person.walker.figure === 'child');
    const { serving } = round;
    if (serving && (serving.left -= dt) <= 0) {
      const { person } = serving.guest;
      if (this.guests.has(person)) {
        stand.served++;
        person.buys!.holds = owner.config.serves!;
        serving.guest.enjoys = between(round.rng, BUYERS.enjoy);
        this.world.feel(round.life, person, round.rng() < 0.6 ? 'yummy' : 'happy');
        if (person.buys!.holds === 'cone' && child(serving.guest) && !round.dropped) {
          const drops = sample(owner.seed ^ owner.callToken, serving.guest.arrived, 41);
          if (drops < BUYERS.drop.share) {
            serving.guest.drops = BUYERS.drop.after;
            round.dropped = true;
          }
        }
      }
      round.serving = undefined;
    }
    const about = guests.filter((guest) => guest.goes !== 'back');
    const patience = BUYERS.patience * Math.max(1, BUYERS.pace.hurry / paceOf(owner));
    if (round.since > patience) {
      round.comers = [];
      for (const guest of about) if (guest.goes) this.sendBack(guest);
    }
    const [next] = about
      .filter(({ goes, person }) => !goes && !person.buys!.holds)
      .sort((a, b) => child(b) - child(a) || a.arrived - b.arrived);
    if (next) round.serving ??= { guest: next, left: between(round.rng, BUYERS.serve) };
    // The pointer may hold one of them there for as long as it likes.
    else if ((!about.length && !round.comers.length) || round.since > 2 * patience)
      this.moveOn(round);
  }

  /** Down it goes; and the vendor has another one for them before anybody else gets theirs. */
  private drop(guest: Guest) {
    const { life, person, round } = guest;
    guest.drops = undefined;
    // The vendor is off already, with no other one for them: they hold on to it.
    if (this.rounds.get(round.owner) !== round) return;
    const ahead = BUYERS.drop.ahead * life.perMeter;
    person.buys = { dropped: { x: person.x + person.hx * ahead, y: person.y + person.hy * ahead } };
    guest.enjoys = undefined;
    guest.arrived = 0;
    this.world.feel(life, person, 'crying');
  }

  /** Nobody lives or walks near: another call, a shrug, and on. */
  private nobody(round: Round) {
    const { owner, since, again } = round;
    if (again === undefined) {
      if (since < BUYERS.again) return;
      round.again = since;
      owner.hailed = 'happy';
    } else if (since > again + BUYERS.shrug) {
      if (round.until === undefined) this.world.shrug(owner);
      this.moveOn(round);
    }
  }
  /** In a moment the vendor picks everything up and walks on. */
  private moveOn(round: Round) {
    round.until ??= round.since + BUYERS.pack;
    if (round.since < round.until) return;
    round.owner.stand = undefined;
    round.owner.pause = 0;
    this.rounds.delete(round.owner);
  }

  /** How many come at most: fewer the later it gets, and at the wrong time hardly anybody. */
  private most({ config }: PeddlerOwner): number {
    const { minutes = 720, rain, sunAltitude } = this.world.now();
    const { most = BUYERS.most, when } = config.buyers ?? {};
    if (minutes < BUYERS.night) return 1;
    if (when && (minutes < 720 || !hotAt(minutes, rain, sunAltitude))) return 1;
    return minutes < BUYERS.late ? most : Math.min(most, 2);
  }
  /** Who comes to this call, and where each will stand: children first, and then the nearest. */
  private comers(round: Round): Comer[] {
    const { life, ground, rng, at, owner } = round;
    const most = this.most(owner);
    // At least half as many, and where one would come at most, often nobody.
    const want = most - Math.floor(rng() * (1 + (most >> 1 || 1)));
    const who = owner.config.buyers?.who;
    const { reach } = BUYERS.passing;
    const walkers = life.movers
      .filter((m) => dist(m, scaled(at, life.perMeter)) < reach * life.perMeter)
      .filter((m) => this.world.free(life, m))
      .map((walker) => {
        const from = scaled(life.pose(walker), 1 / life.perMeter);
        const child = walker.group![0]!.figure === 'child';
        return { walker, from, child, way: ground.way(from) };
      })
      .filter(({ way, child }) => way <= reach && (!who || child === (who === 'children')))
      .sort((a, b) => a.way - b.way)
      .slice(0, Math.min(want, BUYERS.passing.most));
    const doors = doorsNear(life.geo, life.perMeter, ground, (p) => this.world.open(life, p));
    const homes = doors.filter(() => rng() < BUYERS.home).slice(0, want - walkers.length);
    const neighbors = Array.from({ length: BUYERS.perHouse }, () => homes)
      .flat()
      .slice(0, want - walkers.length)
      .map((from, i) => {
        const child = who
          ? who === 'children'
          : i
            ? rng() < BUYERS.children
            : !walkers.some((one) => one.child);
        return { walker: undefined, from, child, way: ground.way(from) };
      });
    const all = [...walkers, ...neighbors].sort(
      (a, b) => Number(b.child) - Number(a.child) || a.way - b.way,
    );
    let free = round.spots.filter((spot) => ground.way(spot) < Infinity);
    const off = free.filter((spot) => roomy(spot, at, BUYERS.room.vendor));
    if (off.length) free = off;
    const taken: Point[] = [];
    let wait = 0;
    return all.flatMap((one) => {
      // Rather close to the vendor, and on the side they come from.
      const side = Math.atan2(one.from.y - at.y, one.from.x - at.x);
      const score = (spot: Point) =>
        dist(spot, at) - 1.2 * Math.cos(Math.atan2(spot.y - at.y, spot.x - at.x) - side);
      free.sort((a, b) => score(a) - score(b));
      const spot = free.find((p) => taken.every((o) => roomy(p, o, BUYERS.room.each))) ?? free[0];
      if (!spot) return [];
      taken.push(spot);
      free = free.filter((other) => dist(other, spot) >= BUYERS.apart);
      wait += between(rng, BUYERS.out);
      return [{ ...one, spot, wait, tries: 0 }];
    });
  }

  /** Out of the door, or off their walk; false while something is in the way. */
  private setOut(round: Round, comer: Comer, guard: Guard): boolean {
    const { life, rng } = round;
    const { perMeter } = life;
    const { walker, spot } = comer;
    // They walked off meanwhile, or there are too many people here already.
    if (walker ? !this.world.free(life, walker) : life.population >= MAX_TILE_AGENTS) return true;
    if (this.guests.size >= BUYERS.crowd) return true;
    const pose = walker && life.pose(walker);
    const from = pose ? scaled(pose, 1 / perMeter) : comer.from;
    const path = round.ground.route(from, spot, this.standing(round));
    if (!path || lengthOf(path) > BUYERS.far) return true;
    const to = path[1] ?? spot,
      far = dist(from, to) || 1;
    const { x, y } = scaled(from, perMeter);
    const person: Gatherer = {
      ...{ place: 'bench', behavior: 'gather', buys: {} },
      ...{ cx: x, cy: y, inner: 0, outer: 0, rx: 1, ry: 0, sign: 1 },
      ...{ x, y, tx: x, ty: y, speed: perMeter, pause: 0 },
      hx: pose?.hx ?? (to.x - from.x) / far,
      hy: pose?.hy ?? (to.y - from.y) / far,
      walked: walker?.walked ?? 0,
      // They show however few people are out, and each has ways of their own.
      rank: walker?.rank ?? 0.01 * rng(),
      walker: walker
        ? { ...walker.group![0]!, lateral: 0, back: 0 }
        : {
            figure: comer.child ? 'child' : 'adult',
            shirt: SHIRT_PAINTS[Math.floor(rng() * SHIRT_PAINTS.length)]!,
            umbrella: rng(),
            canopy: UMBRELLA_PAINTS[Math.floor(rng() * UMBRELLA_PAINTS.length)]!,
            ...{ lateral: 0, back: 0, step: rng() < 0.5 ? 0 : 1 },
          },
    };
    if (walker) {
      life.release(walker);
      guard.remove(walker);
      this.world.handOver(life, walker, person);
      guard(life, person, person);
    } else if (!guard(life, person, person)) {
      // Someone is right before the door.
      comer.wait = 0.5;
      return ++comer.tries > 2 * BUYERS.doorway;
    }
    life.gatherers.push(person);
    this.guests.set(person, {
      ...{ life, person, round, path, from, spot, goes: 'over', next: 1 },
      ...{ arrived: 0, least: Infinity, stuck: 0, pushes: 0 },
      ...(walker && { walker }),
    });
    return true;
  }

  /** Where the others stand, or are about to. */
  private standing(round: Round, but?: Guest): Point[] {
    return this.guestsOf(round)
      .filter((guest) => guest !== but && guest.goes !== 'back')
      .map(({ spot }) => spot);
  }

  private sendBack(guest: Guest) {
    if (guest.goes === 'back') return;
    guest.goes = 'back';
    guest.person.pause = 0;
    guest.stuck = 0;
    this.lookForWay(guest);
  }
  private lookForWay(guest: Guest) {
    const { person, round, life } = guest;
    const here = scaled(person, 1 / life.perMeter);
    const to = guest.goes === 'back' ? guest.from : guest.spot;
    guest.path = round.ground.route(here, to, this.standing(round, guest)) ?? [here, to];
    guest.next = 1;
    guest.least = Infinity;
  }

  private walk(guest: Guest, dt: number, guard: Guard) {
    const { life, person, path } = guest;
    if (this.world.held(person)) return;
    const wet = life.scenes.raining;
    if (!guest.goes) {
      person.pause = 1;
      this.face(guest, dt, guard);
      if (guest.drops !== undefined && (guest.drops -= dt) <= 0) this.drop(guest);
      if (guest.enjoys !== undefined && ((guest.enjoys -= dt) <= 0 || wet)) this.sendBack(guest);
      return;
    }
    if (guest.next >= path.length) {
      this.arrive(guest, dt, guard);
      return;
    }
    const { perMeter } = life;
    const target = path[guest.next]!,
      last = guest.next === path.length - 1,
      here = scaled(person, 1 / perMeter),
      left = dist(here, target);
    if (left <= (last ? 0.15 : 0.5)) {
      guest.next++;
      guest.least = Infinity;
      return;
    }
    // Only a good step nearer counts: someone who shuffles about is stuck.
    if (guest.least === Infinity) guest.least = left;
    if (left < guest.least - 0.3) {
      guest.least = left;
      guest.stuck = 0;
    } else guest.stuck += dt;
    // Another way, and then right past what is there, even if they still turn this way and that.
    if (guest.stuck > 2 * BUYERS.stuck) {
      guest.pushes = BUYERS.push;
      guest.stuck = 0;
    } else if (guest.stuck > BUYERS.stuck && guest.stuck - dt <= BUYERS.stuck) {
      this.lookForWay(guest);
      return;
    }
    const fast = guest.goes === 'over' ? paceOf(guest.round.owner) : wet && BUYERS.pace.hurry;
    const quicker = person.walker.figure === 'child' ? BUYERS.child : 1;
    person.speed = (fast ? fast * quicker : BUYERS.stroll) * perMeter;
    const [ux, uy] = [(target.x - here.x) / left, (target.y - here.y) / left];
    // Round a corner they do not slow down as for a stop.
    const on = left + (last ? 0 : 1);
    person.tx = (here.x + ux * on) * perMeter;
    person.ty = (here.y + uy * on) * perMeter;
    const before = { ...person };
    const go = (hx: number, hy: number, move: number) => {
      const [x, y] = [before.x + hx * move, before.y + hy * move];
      Object.assign(person, { hx, hy, x, y, walked: before.walked + move / perMeter });
    };
    if (guest.pushes > 0) {
      guest.pushes -= dt;
      go(ux, uy, Math.min(left * perMeter, person.speed * dt));
      guard.remove(person);
      return;
    }
    const move = steerGatherer(person, dt, perMeter, true);
    const { hx, hy, pace } = person;
    const legal = life.canIdle(before);
    for (const turn of [0, 0.8, -0.8, 1.5, -1.5]) {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      go(hx * c - hy * s, hx * s + hy * c, move);
      if ((!legal || life.canIdle(person)) && guard(life, person, before)) return;
      Object.assign(person, before, { pace });
    }
    person.pace = 0;
    if (guest.goes === 'over' && last && left < 1.5 && guest.stuck > 1) {
      // Near enough: beside whoever got there first.
      guest.spot = here;
      guest.next = path.length;
    }
  }

  private arrive(guest: Guest, dt: number, guard: Guard) {
    const { person, round } = guest;
    if (guest.goes === 'back') {
      if (this.leave(guest, guard)) return;
      guest.stuck += dt;
      if (guest.stuck > BUYERS.lost) {
        guest.life.releaseGatherer(person);
        this.lose(guest);
      }
      return;
    }
    guest.goes = undefined;
    guest.arrived = ++round.arrivals;
    person.pause = 1;
    person.pace = 0;
  }

  /** Waiting or eating, they turn to the vendor. */
  private face({ life, person, round }: Guest, dt: number, guard: Guard) {
    const [dx, dy] = [round.at.x - person.x / life.perMeter, round.at.y - person.y / life.perMeter];
    if (person.hx * dx + person.hy * dy > 0.98 * Math.hypot(dx, dy)) return;
    const before = { ...person };
    turnToward(person, dx, dy, 4 * dt);
    if (!guard(life, person, before)) Object.assign(person, before);
  }

  /** In at the door, or on along their walk as if nothing had been; false while there is no room. */
  private leave(guest: Guest, guard: Guard) {
    const { person, walker, life } = guest;
    if (walker) {
      if (!guard(life, walker, walker, undefined, false, person)) return false;
      Object.assign(walker, { pause: 0, v: 0, walked: person.walked });
      // They come round from the way they face to the way they go.
      walker.momentFacing = { hx: person.hx, hy: person.hy };
      life.movers.push(walker);
      this.world.handOver(life, person, walker);
    }
    guard.remove(person);
    if (walker) guard(life, walker, walker);
    life.releaseGatherer(person);
    this.guests.delete(person);
    return true;
  }
  /** Gone all of a sudden: whoever was walking by turns up again out of sight, like anyone new. */
  private lose({ life, person, walker }: Guest) {
    this.guests.delete(person);
    if (walker) life.pending.push({ mover: walker, at: life.elapsed });
  }
}

/** Whether `b` is so many m off to a side of `a`, or up or down: drawings are about as wide as high. */
const roomy = (a: Point, b: Point, room: number) =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) >= room;
const scaled = ({ x, y }: Point, by: number): Point => ({ x: x * by, y: y * by });

/** All the places to stand round a vendor. */
function spotsRound(at: Point, clear: (at: Point) => boolean): Point[] {
  return BUYERS.rings
    .flatMap((ring) =>
      Array.from({ length: 16 }, (_, i) => {
        const turn = (i / 8) * Math.PI;
        return { x: at.x + ring * Math.cos(turn), y: at.y + ring * Math.sin(turn) };
      }),
    )
    .filter(clear);
}
