/**
 * The people at a plaza where pigeons are fed (wildlife/pigeons.ts): whoever feeds them, handful by
 * handful, and the child who waits, runs through the flock, and hops for joy on the other side; and
 * how both go home and come back.
 */
import { localMetricProjection } from '@atlas/shared';
import { drawSeedOf, sample } from '../life/exhaust';
import type { PersonLook } from '../life/people';
import { Paint } from '../life/vehicles';
import { between } from '../touch/ink';
import { flockAt, scatter, stepFlock } from './flock';
import { roll, spotOf, TAU, type Flock, type Grain, type Now } from './flock-birds';
import { dismiss, recall, startle } from './flock-flight';
import { apart, bearing, clamp, off, turnTo, type Spot } from './plane';
import type { Plaza } from './plazas';
import type { LngLat, WildCue, WildScene } from './scene';
import { wayOut } from './way-out';

const FEEDERS = {
  /** How many pigeons there are. */
  size: [11, 15],
  /**
   * How far behind the middle of the round whoever feeds them stands, m, and how far ahead of it the
   * middle of the flock is; and how far to the side of that the child waits.
   */
  stands: 2,
  middle: 0.4,
  waits: 3.4,
  /** This share of them is an elder. */
  elders: 0.35,
} as const;
/**
 * A handful: how long until the next, s; how many grains; how far they fly, m, and to either side,
 * rad; when they leave the hand, how long the arm is out, how long they fly for each meter, s; how
 * soon the first is found, and how much later each of the others, s; and how long after a scare there
 * is another.
 */
const HANDFUL = {
  every: [9, 14],
  grains: [6, 10],
  far: [1.8, 3],
  wide: 0.42,
  leaves: 0.3,
  arm: 0.9,
  flies: 0.13,
  found: 0.9,
  each: 0.42,
  scared: 4.4,
} as const;
/**
 * The child: how long until they run through the flock, s, and at first sight; how close they are to
 * the first of them as it goes up, m, and how fast at least, m/s, as some are as close while the child
 * only waits; how long they hop about on the other side, s; and how long they stand in between, while
 * they wait, and how far they shift, m.
 */
const CHILD = {
  every: [50, 90],
  first: [9, 22],
  scares: 1.4,
  fast: 2.5,
  hops: [2.4, 3.8],
  stands: [4, 10],
  shifts: 0.4,
} as const;
/** Shirts that nobody takes for a pigeon: neither white nor blue. */
const SHIRTS = [Paint.red, Paint.yellow, Paint.green, Paint.orange, Paint.purple, Paint.pink];
/** On foot: m/s about the place, home in the rain, and in a run; m/s²; rad/s; and m a step. */
export const PACE = {
  strolls: 0.7,
  goes: 1.7,
  runs: 3,
  ease: 3.5,
  turn: 6,
  step: 0.62,
  stride: 1,
} as const;
/** One of them coos no sooner than so many seconds after another did. */
const COO = [4.5, 14] as const;

/** For so long, s, they have been at it at first sight, which is until a handful lies there. */
export const BEFORE = 0.7;

export type Person = Spot & {
  seed: number;
  drawSeed: number;
  look: Pick<PersonLook, 'figure' | 'paint' | 'kind'>;
  way: number;
  bearing: number;
  pace: number;
  /** m on foot so far, which moves their feet. */
  walked: number;
  goal: Spot | undefined;
  speed: number;
  /** Until when they use their hands, s: throw, or hop for joy. */
  hands: number;
  /** Where they have gone nobody sees them. */
  gone: boolean;
  rolls: number;
};
/** Meters are east and north of the middle of the round. */
export type Party = {
  plaza: Plaza;
  at: LngLat;
  to: (at: readonly number[]) => [number, number];
  from: (at: readonly [number, number]) => [number, number];
  flock: Flock;
  feeder: Person;
  child: Person;
  /** Where the feeder stands, and the child, on one side or the other. */
  home: Spot;
  side: 1 | -1;
  axis: number;
  /** When there is another handful, and when one that is being thrown leaves the hand, which way. */
  throws: number;
  leaves: number;
  aim: number;
  /** What the child does, until when, and when they next run. */
  does: 'waits' | 'runs' | 'hops';
  until: number;
  runs: number;
  scared: boolean;
  coos: number;
  /** Whether they stay, or go home. */
  stays: boolean;
  /** The frame's cues, which only those get that are there. */
  cues: WildCue[];
};

function step(one: Person, dt: number) {
  const { goal } = one;
  let speed = 0;
  if (goal) {
    const left = apart(one, goal);
    if (left < 0.12) one.goal = undefined;
    else {
      one.bearing = bearing(one, goal);
      speed = Math.min(one.speed, 2.2 * left + 0.15);
    }
  }
  one.way += clamp(turnTo(one.way, one.bearing), PACE.turn * dt);
  speed *= Math.max(0, Math.cos(turnTo(one.way, one.bearing)));
  one.pace += clamp(speed - one.pace, PACE.ease * dt);
  if (one.pace < 0.01) return;
  one.walked += one.pace * dt;
  Object.assign(one, off(one, one.way, one.pace * dt));
}
const go = (one: Person, goal: Spot, speed: number) => {
  one.goal = goal;
  one.speed = speed;
};
const station = ({ flock: { middle }, axis }: Party, side: number) =>
  off(middle, axis, side * FEEDERS.waits);

/** The handfuls. */
function feed(party: Party, clock: number) {
  const { feeder, flock } = party;
  const up = flock.birds.filter((bird) => bird.mode !== 'ground' && bird.mode !== 'hop').length;
  // Nobody throws to birds that are in the air, but as the first come down it goes on.
  if (up > flock.birds.length / 2 && clock < flock.up + HANDFUL.scared)
    party.throws = Math.max(party.throws, flock.up + HANDFUL.scared);
  if (clock >= party.throws) {
    party.throws = clock + roll(feeder, HANDFUL.every);
    party.aim = bearing(feeder, flock.middle) + roll(feeder, [-0.25, 0.25]);
    party.leaves = clock + HANDFUL.leaves;
    feeder.bearing = party.aim;
    feeder.hands = clock + HANDFUL.arm;
  }
  if (clock < party.leaves) return;
  party.leaves = Infinity;
  const count = Math.round(roll(feeder, HANDFUL.grains));
  const from = off(feeder, party.aim - 0.5, 0.5);
  const grains = Array.from({ length: count }, (_, i): Grain => {
    const way = party.aim + ((i + roll(feeder)) / count - 0.5) * 2 * HANDFUL.wide;
    const at = off(feeder, way, roll(feeder, HANDFUL.far));
    const lands = clock + 0.12 + HANDFUL.flies * apart(from, at);
    return { ...at, from, thrown: clock, lands, ripe: 0 };
  });
  // Found one by one, wherever each lies.
  const order = grains.map(() => roll(feeder));
  grains.forEach((grain, i) => {
    const before = order.filter((other) => other < order[i]!).length;
    grain.ripe = grain.lands + HANDFUL.found + HANDFUL.each * (before + roll(feeder, [0, 0.7]));
  });
  scatter(flock, grains);
  const [lng, lat] = party.from([feeder.x, feeder.y]);
  party.cues.push({ kind: 'grain', id: feeder.seed, lng, lat });
}
/** They wait a few meters off, run through the middle of the flock, and hop on the other side. */
function play(party: Party, clock: number) {
  const { child, flock } = party;
  const { birds, middle } = flock;
  switch (party.does) {
    case 'waits':
      if (clock >= party.runs) {
        const down = birds.filter(({ mode }) => mode === 'ground').length;
        if (down > 0.8 * birds.length) {
          party.does = 'runs';
          party.side = party.side > 0 ? -1 : 1;
          party.scared = false;
          go(child, station(party, party.side), PACE.runs);
          return;
        }
        party.runs = clock + 2;
      }
      if (!child.goal && clock >= party.until) {
        // From one foot to the other.
        const at = off(station(party, party.side), roll(child, [0, TAU]), roll(child, [0, CHILD.shifts])); // prettier-ignore
        go(child, at, PACE.strolls);
        party.until = clock + roll(child, CHILD.stands);
      } else if (!child.goal) child.bearing = bearing(child, middle);
      return;
    case 'runs': {
      const near = (bird: Spot) => apart(bird, child) < CHILD.scares;
      const scares = child.pace > CHILD.fast && !party.scared;
      if (scares && birds.some((bird) => bird.mode === 'ground' && near(bird))) {
        party.scared = true;
        startle(flock, clock, child, child.way);
      }
      if (child.goal) return;
      party.does = 'hops';
      party.until = child.hands = clock + roll(child, CHILD.hops);
      party.runs = clock + roll(child, CHILD.every);
      return;
    }
    case 'hops':
      child.bearing = bearing(child, middle);
      if (clock >= party.until) party.does = 'waits';
  }
}
/** Where somebody at a place goes out of sight, m from the middle of the round. */
function outOf({ from, axis }: Party, at: Spot, { read, wide }: WildScene): Spot {
  const out = wayOut(from([at.x, at.y]), read, wide);
  return out ? { x: at.x + out.x, y: at.y + out.y } : off(at, axis, 60);
}
/** Nobody is there yet: they come from out of sight (`keep`). */
export function dispersed(party: Party) {
  party.stays = false;
  party.feeder.gone = party.child.gone = true;
  for (const bird of party.flock.birds) bird.mode = 'away';
}
/** The feeder goes home with the child, or comes back with them. */
export function keep(party: Party, stays: boolean, scene: WildScene) {
  if (party.stays === stays) return;
  const { feeder, child, flock, home } = party;
  const { clock } = scene;
  party.stays = stays;
  party.does = 'waits';
  party.leaves = Infinity;
  if (stays) {
    // From where nobody sees them now, wherever that was when they went.
    const out = outOf(party, home, scene);
    for (const one of [feeder, child]) if (one.gone) Object.assign(one, out, { gone: false });
    go(feeder, home, PACE.goes);
    go(child, station(party, party.side), PACE.goes);
    party.throws = clock + apart(feeder, home) / PACE.goes + 2;
    party.runs = Math.max(party.runs, party.throws + 20);
    party.until = party.throws;
    // The first are there for the first handful.
    recall(flock, Math.max(clock, party.throws - 3));
    return;
  }
  const end = outOf(party, feeder, scene);
  go(feeder, end, PACE.goes);
  // Right behind them, and not in their steps.
  go(child, end, PACE.goes + 0.25);
  dismiss(flock, clock, sample(flock.seed, 0, 251) * TAU);
}

/** One step for everybody at a plaza. */
export function run(party: Party, now: Now) {
  const { feeder, child, flock, stays } = party;
  const { clock, dt, view } = now;
  if (stays) {
    if (!feeder.goal) feed(party, clock);
    play(party, clock);
    if (clock >= party.coos) {
      party.coos = clock + roll(feeder, COO);
      const bird = flock.birds[Math.floor(roll(feeder) * flock.birds.length)]!;
      if (bird.mode === 'ground') {
        const [lng, lat] = party.from([bird.x, bird.y]);
        party.cues.push({ kind: 'coo', id: bird.seed, lng, lat });
      }
    }
  }
  for (const one of [feeder, child]) {
    if (one.gone) continue;
    step(one, dt);
    if (stays) continue;
    const [west, south, east, north] = view;
    one.gone = !one.goal || one.x < west - 3 || one.x > east + 3 || one.y < south - 3 || one.y > north + 3; // prettier-ignore
  }
  stepFlock(flock, now, stays);
}

/** Whoever feeds the pigeons of a plaza, and all who are there with them. */
export function meet(plaza: Plaza, at: LngLat, clock: number, crowd: number): Party {
  const { seed } = plaza;
  const { to, from } = localMetricProjection([...at]);
  // With their back to the monument.
  const way = bearing(spotOf(to(plaza.at)), { x: 0, y: 0 }) + between([-0.9, 0.9], sample(seed, 0, 252)); // prettier-ignore
  const home = off({ x: 0, y: 0 }, way + Math.PI, FEEDERS.stands);
  const middle = off({ x: 0, y: 0 }, way, FEEDERS.middle);
  const size = between(FEEDERS.size, sample(seed, 0, 253)) * (0.5 + 0.5 * Math.min(1, crowd));
  const flock = flockAt(seed, middle, Math.round(size), clock);
  const side = sample(seed, 0, 254) < 0.5 ? 1 : -1;
  const axis = way + Math.PI / 2 + between([-0.22, 0.22], sample(seed, 0, 255));
  const elder = sample(seed, 0, 256) < FEEDERS.elders;
  // The two never wear the same.
  const shirt = Math.floor(sample(seed, 0, 258) * SHIRTS.length);
  type Look = Pick<Person['look'], 'figure' | 'kind'>;
  const someone = (i: number, look: Look, place: Spot): Person => ({
    ...place,
    ...{ seed: Math.floor(sample(seed, i, 257) * 0x100000000), drawSeed: drawSeedOf(seed, 97 + i) },
    look: { ...look, paint: SHIRTS[(shirt + 2 * i) % SHIRTS.length]! },
    ...{ way: bearing(place, middle), bearing: bearing(place, middle), pace: 0, walked: 0 },
    ...{ goal: undefined, speed: 0, hands: -Infinity, gone: false, rolls: 0 },
  });
  const feeder = someone(0, { figure: 'adult', ...(elder && { kind: 'elder' }) }, home);
  const child = someone(1, { figure: 'child' }, off(middle, axis, side * FEEDERS.waits));
  return {
    ...{ plaza, at, to, from, flock, feeder, child, home, side, axis },
    ...{ throws: clock, leaves: Infinity, aim: way },
    ...{ does: 'waits', until: clock, scared: false },
    runs: clock + BEFORE + roll(child, CHILD.first),
    ...{ coos: clock + BEFORE + roll(feeder, [1, 5]), stays: true, cues: [] },
  };
}
