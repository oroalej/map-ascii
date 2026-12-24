/**
 * What goes on aboard a small boat that fishes (wildlife/fishers.ts). By day whoever is in it stands
 * at the bow and throws a round net (wildlife/net.ts), hauls it in, bends down to what is in it, and
 * paddles on along the bank after a few throws. At night they sit at the stern, with a lamp at the
 * bow and fish round its light (wildlife/lamp-fish.ts). The waves of a boat that goes by rock it, and
 * they wait for them to pass. Meters are east and north of where it stopped first, and ways are radians
 * from the east to the north.
 */
import { sample } from '../life/exhaust';
import { ramp } from '../life/sky';
import { between } from '../touch/ink';
import type { Spot } from './fishing-spots';
import { Shoal } from './lamp-fish';
import {
  CALM,
  dipAt,
  lampAt,
  netAt,
  PLACES,
  standing,
  type Place,
  type Tossed,
} from './fisher-pose';
import { CATCH, NET } from './net';
import { apart, bearing, clamp, off, turnTo, type Range } from './plane';
import type { LngLat, WildSound } from './scene';

/** A round with the net, s: waits and watches, swings back, lets it sink, hauls it in, and sees to it. */
export const ROUND = {
  waits: [4, 9],
  twists: 0.6,
  sinks: [3, 4.2],
  hauls: [4, 5],
  sorts: [9, 14],
  /** How soon they could throw it again once it is in, if the visitor asks them to. */
  gathers: 1.2,
  /** The share of the last one that they are bent down to the catch. */
  bends: 0.45,
  /** How many throws they make in one place, and how often there is nothing in the net. */
  throws: [3, 5],
  empty: 0.2,
  /** How many fish there are in it at most. */
  fish: 5,
} as const;
/**
 * How far from the hands the net comes down, m, by itself and where the visitor would have it; how
 * far round from the bow, radians; and how much water it needs round its rim, m.
 */
export const THROW = { far: [4, 6], asked: [3.2, 7.5], round: 1.7, spare: 0.5 } as const;
/**
 * On along the bank: how far, m, how far from its first place in all, and how far at a time to get
 * away from an event on the river; m/s, m/s², rad/s, and strokes a second.
 */
export const PADDLE = {
  goes: [15, 30],
  home: 34,
  leaves: 90,
  speed: 0.85,
  eases: 0.22,
  turns: 0.34,
  turnEases: 0.35,
  strokes: 0.85,
} as const;
/** How fast they walk in the boat, m/s, and turn round, 1/s. */
const WALK = 0.5,
  LOOKS = 5;
/**
 * How long the lamp takes to burn bright, and to go out, s; and how long it is between dips of the
 * hand net, and how long one takes, of which to turn to the side first, s.
 */
const LAMP = { lights: 1.8, dims: 0.9 } as const;
export const DIPS = { every: [25, 45], takes: 3, turns: 0.7 } as const;
/**
 * The waves of a boat that goes by: from how high on, 0-1, whoever is aboard holds still, and how low
 * they have to be again; and how long after that it is until the next throw, s. How often they show
 * that they mind, s, how long after the waves came, and for how long.
 */
export const WAVES = {
  high: 0.55,
  over: 0.35,
  waits: 1.5,
  minds: 240,
  after: 0.6,
  shows: 3.6,
} as const;
/**
 * `waits` at the bow with the net over an arm, `twists` back, and throws (`flies`); then it `sinks`,
 * and they haul it in and sort what is in it; they paddle on, or sit at the stern.
 */
type Does = 'waits' | 'twists' | 'flies' | 'sinks' | 'hauls' | 'sorts' | 'paddles' | 'sits';
/** Where a boat is, and on what part of the map. */
export type Berth = Place & {
  readonly spot: Spot;
  readonly to: (at: LngLat) => Place;
  readonly from: (at: Place) => [number, number];
};
export type FishBoat = Berth & {
  way: number;
  speed: number;
  turning: number;
  /** How far ahead of the boat's middle whoever fishes is, m, and which way they look and want to. */
  seat: number;
  faces: number;
  looks: number;
  does: Does;
  since: number;
  until: number;
  /** Until they go on, and how often there was no room for a throw since the last one. */
  throws: number;
  misses: number;
  /** Where the net comes down, how many fish it brings, and whether the visitor asked for it. */
  target: Place;
  fish: number;
  asked: boolean;
  /** Where they paddle, and which way along the river they went last. */
  path: Place[];
  sense: 1 | -1;
  /** How bright the lamp is, 0-1, and who comes to it. */
  glow: number;
  shoal: Shoal | undefined;
  /** When they last dipped the hand net, and do it next, s. */
  dipped: number;
  dips: number;
  /**
   * What the waves of other boats do to it just now, whether high ones are going by, and from when on
   * they last showed that they mind them, s.
   */
  tossed: Tossed;
  holds: boolean;
  minded: number;
  /** How many dice they have rolled. */
  rolls: number;
};

/** What they are out for: the net, the lamp, or to `rest` between them and in hard rain (`wet`). */
export type Plan = { for: 'net' | 'lamp' | 'rest'; wet: boolean; leaves: boolean };
/** What goes by in a step. */
export type Moment = {
  clock: number;
  dt: number;
  plan: Plan;
  crowd: number;
  cursor: Place | undefined;
  /** Whether a net may come down there: on water all round, and on nobody. */
  free: (at: Place) => boolean;
  wet: (at: Place) => boolean;
  /** Whether someone else is so close that the boat has to wait. */
  blocked: (at: Place) => boolean;
  /** The way along the bank from a place, with the river or against it. */
  along: (from: Place, sense: 1 | -1, meters: number) => Place[];
  /** Which way along the river leads away from whatever they leave for. */
  away: 1 | -1;
  /** `asked`: it answers the visitor's click. */
  heard?: ((sound: WildSound, at: Place, asked?: boolean) => void) | undefined;
};

const roll = (boat: FishBoat, range: Range = [0, 1]) =>
  between(range, sample(boat.spot.seed, boat.rolls++, 601));
/** Closer to `to` by `by` at most. */
const towards = (from: number, to: number, by: number) => from + clamp(to - from, by);

/** One that is there already, in the middle of what it does. */
export function launch(berth: Berth, now: Moment): FishBoat {
  const { spot } = berth;
  const { clock } = now;
  const way = spot.way + (sample(spot.seed, 0, 602) < 0.5 ? 0 : Math.PI);
  const boat: FishBoat = {
    ...{ ...berth, way, speed: 0, turning: 0 },
    ...{ seat: PLACES.bow, faces: way, looks: way, does: 'waits', since: clock, until: clock },
    ...{ throws: 0, misses: 0, target: { x: 0, y: 0 }, fish: 0, asked: false, path: [], sense: 1 },
    ...{ glow: 0, shoal: undefined, dipped: -Infinity, dips: Infinity, rolls: 0 },
    ...{ tossed: CALM, holds: false, minded: -Infinity },
  };
  boat.sense = roll(boat) < 0.5 ? 1 : -1;
  boat.throws = Math.round(roll(boat, ROUND.throws));
  if (now.plan.for === 'net') {
    // Whoever comes by finds them somewhere in the middle of it, by steps of a second.
    boat.since = boat.until = clock - Math.round(roll(boat, [0, 32]));
    for (let at = boat.since + 1; at <= clock; at++)
      step(boat, { ...now, clock: at, dt: 1, heard: undefined });
  } else if (now.plan.for === 'lamp' || now.plan.wet) {
    boat.does = 'sits';
    boat.seat = PLACES.stern;
    if (now.plan.for === 'lamp') {
      boat.glow = 1;
      boat.dips = clock + roll(boat, [3, DIPS.every[1]]);
      boat.shoal = new Shoal(spot.seed, clock, true, now.crowd);
    }
  } else boat.until = clock + roll(boat, ROUND.waits);
  return boat;
}

/** On to the next thing they do, for so many s. */
function begin(boat: FishBoat, does: Does, clock: number, seconds: number) {
  boat.does = does;
  boat.since = clock;
  boat.until = clock + seconds;
}
/** How far it is from a place to the boat itself, m. */
function fromHull(boat: FishBoat, at: Place): number {
  const [dx, dy] = [at.x - boat.x, at.y - boat.y];
  const along = clamp(dx * Math.cos(boat.way) + dy * Math.sin(boat.way), 2.25);
  return apart(at, off(boat, boat.way, along));
}
const clears = (boat: FishBoat, at: Place, { free }: Moment) =>
  fromHull(boat, at) > NET.radius + 0.4 && free(at);

/** Somewhere ahead of them or to a side where the net can come down. */
function aim(boat: FishBoat, now: Moment): Place | undefined {
  const from = standing(boat, now.clock);
  for (let i = 0; i < 7; i++) {
    const way = boat.way + THROW.round * (2 * roll(boat) - 1);
    const at = off(from, way, roll(boat, THROW.far));
    if (clears(boat, at, now)) return at;
  }
  return undefined;
}
function cast(boat: FishBoat, clock: number, target: Place, asked = false) {
  boat.target = target;
  boat.asked = asked;
  boat.misses = 0;
  // A fish or two mostly, and now and then more of them.
  boat.fish =
    roll(boat) < ROUND.empty ? 0 : 1 + Math.floor((ROUND.fish - 0.01) * roll(boat) ** 1.6);
  begin(boat, 'twists', clock, ROUND.twists);
}
/** Whether they could throw the net now: they even get up from the catch for that. */
const ready = ({ does, since, seat }: FishBoat, clock: number) =>
  Math.abs(seat - PLACES.bow) < 0.3 &&
  (does === 'waits' || (does === 'sorts' && clock - since > ROUND.gathers));

/**
 * The visitor clicked there: they throw the net at once if they can, that way if it is on the water
 * within reach; or the fish dart out of the light.
 */
export function poked(boat: FishBoat, at: Place, now: Moment) {
  const { clock, plan } = now;
  if (boat.glow > 0.3) {
    const lamp = lampAt(boat, clock);
    // It is only seen: the water answers the click with a plop of its own.
    boat.shoal?.scare(clock, { x: at.x - lamp.x, y: at.y - lamp.y });
    return;
  }
  if (plan.for !== 'net' || !ready(boat, clock)) return;
  const from = standing(boat, clock);
  const far = apart(from, at);
  if (Math.min(far, fromHull(boat, at)) < 1.6) {
    const target = aim(boat, now);
    if (target) cast(boat, clock, target, true);
    return;
  }
  if (far > THROW.asked[1]) return;
  const way = bearing(from, at);
  // As close to the click as it goes, a little further out or in.
  for (const more of [0, 0.7, -0.7, 1.4, -1.4, 2.4]) {
    const target = off(from, way, Math.max(THROW.asked[0], far + more));
    if (!clears(boat, target, now)) continue;
    cast(boat, clock, target, true);
    return;
  }
}

/**
 * What the waves of other boats do to it from now on. As high ones come, the fish dart out of the light,
 * and whoever is aboard minds, unless they just did.
 */
export function toss(boat: FishBoat, tossed: Tossed, clock: number) {
  boat.tossed = tossed;
  if (boat.holds) {
    boat.holds = tossed.size > WAVES.over;
    return;
  }
  if (tossed.size < WAVES.high) return;
  boat.holds = true;
  boat.shoal?.scare(clock, { x: 0, y: 0 });
  if (clock - boat.minded > WAVES.minds) boat.minded = clock + WAVES.after;
}

/** On to another good place along the bank, or as far away as they can. */
function goOn(boat: FishBoat, now: Moment): boolean {
  const { spot } = boat;
  const { clock, plan } = now;
  // How far down the river from its first place it is by now.
  const gone = boat.x * Math.cos(spot.way) + boat.y * Math.sin(spot.way);
  const goes = plan.leaves ? PADDLE.leaves : roll(boat, PADDLE.goes);
  if (plan.leaves) boat.sense = now.away;
  else if (Math.abs(gone + boat.sense * goes) > PADDLE.home) boat.sense = gone > 0 ? -1 : 1;
  for (const sense of plan.leaves ? [boat.sense] : ([boat.sense, -boat.sense] as (1 | -1)[])) {
    const path = now.along(boat, sense, goes);
    if (path.length < 4) continue;
    // Not straight at the bank to where it should be by now: a little ahead.
    boat.path = path.slice(2);
    boat.sense = sense;
    begin(boat, 'paddles', clock, Infinity);
    return true;
  }
  return false;
}

/** Takes the boat along its path, and gets it to lie still where that ends. */
function paddle(boat: FishBoat, now: Moment) {
  const { clock, dt, plan } = now;
  const { path } = boat;
  let [speed, turn] = [0, 0];
  if (boat.does === 'paddles' && Math.abs(boat.seat - PLACES.paddles) < 0.1) {
    while (path.length > 1 && apart(boat, path[0]!) < 2.4) path.shift();
    const next = path[0]!;
    const aside = turnTo(boat.way, bearing(boat, next));
    const last = path.length < 2;
    const left = last ? apart(boat, next) : Infinity;
    if (last && (left < 0.7 || (left < 2.4 && Math.abs(aside) > 1.2))) {
      if (plan.leaves && goOn(boat, now)) return;
      boat.throws = Math.round(roll(boat, ROUND.throws));
      begin(boat, 'waits', clock, roll(boat, ROUND.waits) + 3);
    } else {
      turn = clamp(aside * 0.9, PADDLE.turns);
      // It turns where it lies before it goes, and slows down as it gets there.
      const ahead = Math.max(0, Math.cos(aside)) ** 3;
      const stops = now.blocked(off(boat, boat.way, 4.5));
      speed = stops ? 0 : Math.min(PADDLE.speed * ahead, Math.sqrt(2 * PADDLE.eases * 0.7 * left));
    }
  }
  boat.speed = towards(boat.speed, speed, PADDLE.eases * dt);
  boat.turning = towards(boat.turning, turn, PADDLE.turnEases * dt);
  boat.way += boat.turning * dt;
  if (boat.speed) Object.assign(boat, off(boat, boat.way, boat.speed * dt));
}

/** Another way to look, now and then, over the open water. */
function watch(boat: FishBoat, { clock, dt }: Moment) {
  if (Math.floor(clock / 2.6) === Math.floor((clock - dt) / 2.6)) return;
  if (roll(boat) < 0.6) boat.looks = boat.way + 1.5 * (2 * roll(boat) - 1);
}

/** Where they want to be in the boat for what they do. */
const PLACE: Readonly<Record<Does, number>> = {
  ...{ waits: PLACES.bow, twists: PLACES.bow, flies: PLACES.bow, sinks: PLACES.bow },
  ...{ hauls: PLACES.bow, sorts: PLACES.bow, paddles: PLACES.paddles, sits: PLACES.stern },
};
/** Whether they are on their way through the boat. */
export const walks = ({ does, seat }: FishBoat) => Math.abs(seat - PLACE[does]) > 0.05;

export function step(boat: FishBoat, now: Moment) {
  const { clock, dt, plan, heard } = now;
  const done = clock >= boat.until && !walks(boat);
  const fishing = plan.for === 'net' && !plan.leaves;
  switch (boat.does) {
    case 'waits':
      if (boat.holds) {
        // Nobody throws a net into a wave.
        boat.until = Math.max(boat.until, clock + WAVES.waits);
        break;
      }
      watch(boat, now);
      if (!done || boat.speed > 0.05) break;
      if (plan.leaves) {
        if (!goOn(boat, now)) begin(boat, 'sits', clock, 8);
      } else if (fishing) {
        const target = boat.throws > 0 ? aim(boat, now) : undefined;
        if (target) cast(boat, clock, target);
        else if (boat.throws > 0 && ++boat.misses < 2) boat.until = clock + 3;
        else {
          // Nowhere to go either: they stay and try again.
          boat.misses = 0;
          boat.throws = Math.max(1, boat.throws);
          if (!goOn(boat, now)) boat.until = clock + 6;
        }
      } else if (plan.for === 'lamp' || plan.wet) begin(boat, 'sits', clock, 3);
      break;
    case 'twists':
      boat.looks = bearing(standing(boat, clock), boat.target);
      if (done) begin(boat, 'flies', boat.until, NET.flies);
      break;
    case 'flies':
      if (!done) break;
      heard?.('net', boat.target, boat.asked);
      begin(boat, 'sinks', boat.until, roll(boat, ROUND.sinks));
      break;
    case 'sinks':
      if (!done) break;
      heard?.('haul', boat.target);
      begin(boat, 'hauls', clock, roll(boat, ROUND.hauls));
      break;
    case 'hauls': {
      const share = ramp(clock, boat.since, boat.until);
      const before = ramp(clock - dt, boat.since, boat.until);
      if (boat.fish && share >= CATCH.shows && before < CATCH.shows)
        heard?.('fish', netAt(boat, clock));
      if (!done) break;
      boat.throws--;
      begin(boat, 'sorts', clock, roll(boat, ROUND.sorts));
      break;
    }
    case 'sorts':
      if (clock < boat.since + ROUND.bends * (boat.until - boat.since)) break;
      watch(boat, now);
      // Whoever goes on, or home, does it now.
      if (done || !fishing) begin(boat, 'waits', clock, fishing ? roll(boat, ROUND.waits) : 1);
      break;
    case 'paddles':
      boat.looks = boat.way;
      break;
    case 'sits':
      sit(boat, now);
      if (!done || boat.glow) break;
      if (fishing) begin(boat, 'waits', clock, roll(boat, ROUND.waits));
      // Again in a while, where there is no way yet.
      else if (plan.leaves && !goOn(boat, now)) boat.until = clock + 8;
  }
  paddle(boat, now);
  const [to, seat] = [PLACE[boat.does], boat.seat];
  boat.seat = towards(seat, to, WALK * dt);
  if (Math.abs(to - seat) > 0.2) boat.looks = boat.way + (to > seat ? 0 : Math.PI);
  boat.faces += turnTo(boat.faces, boat.looks) * (1 - Math.exp(-LOOKS * dt));
  const lights = boat.does === 'sits' && !walks(boat) && plan.for === 'lamp' && !plan.leaves;
  boat.glow = towards(boat.glow, +lights, dt / (lights ? LAMP.lights : LAMP.dims));
  if (lights && !boat.shoal) boat.shoal = new Shoal(boat.spot.seed, clock, false, now.crowd);
  if (!boat.shoal) return;
  const lamp = lampAt(boat, clock);
  const { cursor, wet } = now;
  boat.shoal.step({
    clock,
    dt,
    stays: lights,
    cursor: cursor && { x: cursor.x - lamp.x, y: cursor.y - lamp.y },
    wet: ({ x, y }) => wet({ x: lamp.x + x, y: lamp.y + y }),
  });
  if (!boat.glow && !boat.shoal.about.length) boat.shoal = undefined;
}

/** By the lamp: they watch it, and dip the hand net over the side now and then. */
function sit(boat: FishBoat, { clock, dt, plan, heard }: Moment) {
  if (plan.for !== 'lamp' || boat.glow < 1) {
    boat.looks = boat.way;
    boat.dips = Infinity;
    return;
  }
  if (boat.dips === Infinity) boat.dips = clock + roll(boat, DIPS.every);
  if (boat.holds) boat.dips = Math.max(boat.dips, clock + WAVES.waits);
  if (clock >= boat.dips) {
    boat.dipped = clock;
    boat.dips = clock + DIPS.takes + roll(boat, DIPS.every);
    // Over one side or the other, a little ahead.
    boat.looks = boat.way + (roll(boat) < 0.5 ? -1.1 : 1.1);
  }
  const wets = boat.dipped + DIPS.turns;
  if (clock >= wets && clock - dt < wets) heard?.('fish', dipAt(boat, clock));
  if (clock > boat.dipped + DIPS.takes) boat.looks = boat.way;
}
