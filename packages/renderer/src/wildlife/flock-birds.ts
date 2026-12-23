/**
 * A pigeon and those it is with (wildlife/flock.ts, flock-flight.ts): what there is to know of each,
 * and the room it finds among the others.
 */
import { sample } from '../life/exhaust';
import { between } from '../touch/ink';

export const TAU = 2 * Math.PI;
/** How far from the middle of the place they stroll, m; and how long they peck or stand in between, s. */
export const ROAM = 3,
  PAUSE = [0.5, 2.2] as const;

export type Spot = { x: number; y: number };
/** Something to eat: where it lies, from when on, s, from where it came, and when somebody has it. */
export type Grain = Spot & { from: Spot; thrown: number; lands: number; ripe: number };
/** What a pigeon keeps clear of: so many meters round it, and so close that it flutters aside. */
export type Threat = { at: Spot; reach: number; close: number; flies?: boolean };

export type Pigeon = Spot & {
  seed: number;
  drawSeed: number;
  /**
   * On the `ground`; in a `hop` to its goal; up `round` the plaza; about to `land` at its goal; about
   * to `leave`; or `away`.
   */
  mode: 'ground' | 'hop' | 'round' | 'land' | 'leave' | 'away';
  /** Where it goes, if anywhere, and the grain it goes for. */
  goal: Spot | undefined;
  grain: Grain | undefined;
  from: Spot;
  /** Whether it is after something or out of the way of someone, and how it spends its time if not. */
  hurries: boolean;
  does: 'looks' | 'pecks' | 'preens';
  /** Which way it looks, wants to look, and flies off, radians from east to north. */
  way: number;
  bearing: number;
  exit: number;
  /** m/s along its way; and how fast it goes in all. */
  pace: number;
  vx: number;
  vy: number;
  /**
   * When it began with what it does and when it is done with it, takes off, comes down after that,
   * and sees the grain, s.
   */
  since: number;
  until: number;
  bolt: number;
  lands: number;
  notices: number;
  /** Its place among the others in the air, 0-1. */
  rank: number;
  rolls: number;
};

export type Flock = {
  seed: number;
  birds: Pigeon[];
  grains: Grain[];
  /** The middle of where they are fed, m. */
  middle: Spot;
  /** When and which way they last went up, radians, and round which way they wheel. */
  up: number;
  heading: number;
  side: 1 | -1;
};
/** What a flock goes by in a step. */
export type Now = {
  clock: number;
  dt: number;
  /** How much room each keeps, m across and down: what it takes to be told from the next one. */
  room: readonly [number, number];
  threats: readonly Threat[];
  /** The view, m: its west, south, east and north. */
  view: readonly [number, number, number, number];
};

export type Range = readonly [number, number];
type Being = { seed: number; rolls: number };
/** The next of somebody's dice; and what they are like, which never changes. */
export const roll = (one: Being, range: Range = [0, 1]) =>
  between(range, sample(one.seed, one.rolls++, 241));
export const own = (bird: Pigeon, tag: number, range: Range) =>
  between(range, sample(bird.seed, tag, 242));

export const spotOf = ([x, y]: readonly [number, number]): Spot => ({ x, y });
/** How far it is; `Math.hypot` takes several times as long, and every bird looks at every other. */
export const apart = (a: Spot, b: Spot) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
export const bearing = (from: Spot, to: Spot) => Math.atan2(to.y - from.y, to.x - from.x);
/** So far from a place, `way` from it. */
export const off = ({ x, y }: Spot, way: number, far: number): Spot => ({
  x: x + Math.cos(way) * far,
  y: y + Math.sin(way) * far,
});
/** How far it is to turn from one way to another, -π to π. */
export const turnTo = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const clamp = (by: number, most: number) => Math.max(-most, Math.min(most, by));
export const smooth = (at: number) => {
  const t = Math.max(0, Math.min(1, at));
  return t * t * (3 - 2 * t);
};

export const stands = ({ mode }: Pigeon) => mode === 'ground' || mode === 'hop';
/** How near two places are: at 1 those there have all the room they need, however they are drawn. */
export const near = (a: Spot, b: Spot, [across, down]: Now['room']) =>
  Math.sqrt(((a.x - b.x) / across) ** 2 + ((a.y - b.y) / down) ** 2);

/** How much room it would have there, up to 1, from who is there or is about to be; none by a threat. */
function roomFor(flock: Flock, bird: Pigeon, at: Spot, { room, threats }: Now): number {
  if (threats.some((threat) => apart(threat.at, at) < threat.reach + 0.2)) return 0;
  let least = 1;
  for (const other of flock.birds) {
    if (other === bird || !(stands(other) || other.mode === 'land')) continue;
    least = Math.min(least, near(other.mode === 'ground' ? other : other.goal!, at, room));
  }
  return least;
}
/** Somewhere near a place where there is room for it, or as much as there is. */
export function spotBy(flock: Flock, bird: Pigeon, by: Spot, far: number, now: Now): Spot {
  let best = by;
  let most = -1;
  for (let i = 0; i < 14 && most < 1; i++) {
    const out = far * Math.sqrt((i + 1) / 14) * roll(bird, [0.6, 1.1]);
    const at = off(by, roll(bird, [0, TAU]), out);
    const has = roomFor(flock, bird, at, now);
    if (has > most) [best, most] = [at, has];
  }
  return best;
}

export function stand(bird: Pigeon, clock: number, pause: Range = PAUSE) {
  bird.mode = 'ground';
  bird.goal = undefined;
  bird.hurries = false;
  bird.until = clock + roll(bird, pause);
  const dice = roll(bird);
  bird.does = dice < 0.68 ? 'pecks' : dice < 0.93 ? 'looks' : 'preens';
}
