/** A flock of birds, and where each of them is round its middle. */
import type { BirdFlight } from '../bird-flight';
import { BIRD_SPECIES, type BirdSpecies } from '../birds';
import { BIRD_COVER, PERCH } from '../config';
import { type GroundForager, isForager } from '../forage';
import type { Point } from '../occupancy';
import type { FlockPointer } from './actors';

export type Bird = {
  ox: number;
  oy: number;
  phase: number;
  /** Rendered offset retained when departing, independent of a replacement landing layout. */
  departure?: Point;
  /** Mouse-flushed birds retain their own position until their reaction begins. */
  takeoff?: Point & { delay: number; seconds: number; face: number };
  /** Independent airborne cursor avoidance, retaining position, heading and speed. */
  flight?: BirdFlight;
} & Partial<GroundForager>;

export type Flock = {
  species: BirdSpecies;
  /** The flock's center, in tile units. */
  x: number;
  y: number;
  /** Which way it last flew (a unit vector, tile units). */
  hx: number;
  hy: number;
  /** The roost it circles (an index into `roosts` pairs). */
  roost: number;
  /** The tree it flies to or sits in (an index into `perches` pairs), or -1. */
  perch: number;
  /** Sitting in that tree. */
  perched: boolean;
  /** Approaching a prepared suitable ground patch, and settled there (birds.ts `ground`). */
  landing: boolean;
  tapLanding?: true;
  landed: boolean;
  /** Feeding rather than resting during a ground visit. */
  feeding: boolean;
  /** Seconds left in the current feeding or ground-rest bout. */
  bout: number;
  /** Fixed landing-patch anchor, in tile units, retained through a tree rest. */
  lx: number;
  ly: number;
  /** Saved roost index for a tree return; -1 outside a committed tree rest. */
  home: number;
  /** Ground preparation was tried for this destination; bounds failed rain retries. */
  landingAttempted: boolean;
  /** Approach offset blend from 0 to 1; completed before touchdown. */
  landingBlend: number;
  /** Departure offset blend from 1 to 0, independent of approach preparation. */
  departureBlend?: number;
  /** Individual mouse-flush transitions share an elapsed clock, not a displacement. */
  takeoff?: Point & { age: number; seconds: number; extent: number };
  /** Where it was just clicked, which it keeps clear of like the mouse for a moment. */
  fright?: FlockPointer & { left: number };
  /** The tree whose leaves hide it from the rain (config.ts `BIRD_COVER`), in tile units. */
  cover?: BirdCover;
  /** Just out of the leaves, it goes round once and then comes down where it is wet. */
  bathes?: 'soon' | 'now';
  /** Bounds of independently flying members; absent during ordinary flock flight. */
  flightBounds?: { minX: number; minY: number; maxX: number; maxY: number };
  /** Seconds left of scattering, after a gust flushed it out of a tree. */
  scatter: number;
  /** Circling: angle (radians), radius (tile units), and seconds until it moves on. */
  angle: number;
  radius: number;
  stay: number;
  rank: number;
  birds: Bird[];
};

/** `x`, `y` is the trunk, and up to `reach` from it a bird can't be seen for the leaves. */
export type BirdCover = {
  x: number;
  y: number;
  reach: number;
  /** About to go there; on its way or in there; and on its way out. */
  stage: 'soon' | 'in' | 'out';
  /** Seconds until it goes, and once the rain is over, until it leaves. */
  wait: number;
  /** How far it still is from closing up, 1 to 0. */
  open: number;
};

/** A flock's own number, 0-1, for what no other flock should do at the same moment. */
export const ownOf = (flock: Flock, what: number) =>
  (flock.rank * 97.13 + what * 0.61803398875) % 1;

/** Whether the leaves of the tree it shelters in are over a place. */
export const isCovered = ({ cover }: Flock, x: number, y: number) =>
  !!cover &&
  cover.stage !== 'soon' &&
  (x - cover.x) ** 2 + (y - cover.y) ** 2 < cover.reach * cover.reach;

/** Which of a flock in the leaves looks out of them at `time`, s, and how far through that, 0-1. */
export function peeking(flock: Flock, time: number) {
  const [every, lasts] = BIRD_COVER.peeks;
  const turn = time / every + ownOf(flock, 3);
  const at = ((turn % 1) * every) / lasts;
  return flock.perched && flock.cover?.stage === 'in' && at < 1
    ? { bird: flock.birds[Math.floor(turn) % flock.birds.length], at }
    : undefined;
}

/** Smooth acceleration after this bird's own mouse-flush reaction delay. */
export function takeoffProgress(flock: Flock, bird: Bird) {
  if (!flock.takeoff || !bird.takeoff) return 1;
  const t = Math.max(
    0,
    Math.min(1, (flock.takeoff.age - bird.takeoff.delay) / bird.takeoff.seconds),
  );
  return t * t * (3 - 2 * t);
}

/** Scale of the current resting or scattered flight formation. */
export function birdSpread(flock: Flock) {
  const spread = flock.perched
    ? perchSpread(flock)
    : flock.landed
      ? 1
      : 1 + (3 * flock.scatter) / PERCH.scatter;
  const { cover } = flock;
  if (cover?.stage !== 'in') return spread;
  const far = Math.hypot(flock.x - cover.x, flock.y - cover.y) / cover.reach;
  return spread * Math.max(cover.open, Math.min(1, far / (BIRD_COVER.closes / BIRD_COVER.leaves)));
}

export const perchSpread = ({ species }: Flock) => PERCH.spread / BIRD_SPECIES[species].spread[1];

export function birdTurn(flock: Flock, bird: Bird, wobble: number) {
  return flock.perched || flock.landed ? bird.phase * 6 : wobble + bird.phase * 6;
}

/** One bird's rendered offset from its flock centre, written into caller-owned storage. */
export function birdOffset(flock: Flock, bird: Bird, turn: number, spread: number, out: Point) {
  if (bird.flight) {
    out.x = bird.flight.x - flock.x;
    out.y = bird.flight.y - flock.y;
    return;
  }
  birdFormationOffset(flock, bird, turn, spread, out);
}

/** Navigation and regrouping retain the normal formation while members fly independently. */
export function birdFormationOffset(
  flock: Flock,
  bird: Bird,
  turn: number,
  spread: number,
  out: Point,
) {
  const cos = Math.cos(turn) * spread;
  const sin = Math.sin(turn) * spread;
  const ground = isForager(bird) && flock.landed;
  const blend = ground ? 1 : flock.landing ? flock.landingBlend : 0;
  const ox = bird.ox * cos - bird.oy * sin;
  const oy = bird.ox * sin + bird.oy * cos;
  let x = ox + ((bird.gx ?? ox) - ox) * blend;
  let y = oy + ((bird.gy ?? oy) - oy) * blend;
  if (bird.departure && flock.departureBlend) {
    x += (bird.departure.x - x) * flock.departureBlend;
    y += (bird.departure.y - y) * flock.departureBlend;
  }
  if (bird.takeoff && flock.takeoff) {
    const progress = takeoffProgress(flock, bird);
    x = (bird.takeoff.x - flock.x) * (1 - progress) + x * progress;
    y = (bird.takeoff.y - flock.y) * (1 - progress) + y * progress;
  }
  out.x = x;
  out.y = y;
}

export function flyingBirdNear(flock: Flock, near: (x: number, y: number) => boolean) {
  if (flock.flightBounds)
    for (const bird of flock.birds) {
      if (bird.flight && near(bird.flight.x, bird.flight.y)) return true;
    }
  return false;
}
