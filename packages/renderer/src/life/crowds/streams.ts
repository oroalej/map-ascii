/** A stream: one way that several of a crowd take, one after another, from door to door. */
import { between, clamp, dist, type Point } from '../../math';
import { GOALS, type Goal } from './goals';
import type { CrowdNet } from './net';
import type { Place } from './streets';
import {
  backAlong,
  doorFrom,
  legsOf,
  trailAlong,
  type Door,
  type Leg,
  type Onto,
  type Trail,
} from './trails';
import type { Company, CrowdScene } from './afoot';
import type { CrowdWalkers, Trip } from './walkers';

export const STREAMS = {
  /** How far a goal is at least, m. */
  far: 90,
  /** Nobody goes in at a door so near to where they came out, m. */
  apart: 25,
  aside: [-0.55, 0.6],
  umbrella: 0.6,
} as const;

export type Stream = {
  trail: Trail;
  scene: CrowdScene;
  /** Where they come out, and where they go in. */
  out: readonly Door[];
  in: readonly Door[];
  /** How far they go at most, m. */
  most: number;
  /** How many are still to come, and s until the next. */
  left: number;
  wait: number;
  /** What becomes of whoever got there, if they don't go in. */
  then?: Trip['then'];
};

export function trailTo(
  net: CrowdNet,
  legs: readonly Leg[] | undefined,
  spread: number,
  onto?: Onto,
) {
  const trail = legs && trailAlong(legs, net.ground, spread, onto);
  return trail && trail.length >= STREAMS.far ? trail : undefined;
}
/** From a place on a street to a goal, or the other way. */
export const legsBetween = (net: CrowdNet, place: Place, goal: Goal, home: boolean) => {
  const legs = legsOf(place, net.ways.to(goal));
  return legs && home ? backAlong(legs) : legs;
};

/** The way in to a goal at the end of a trail, or the way out at its beginning. */
export function gateOf(net: CrowdNet, goal: Goal, trail: Trail, first: boolean): Door | undefined {
  const i = first ? 0 : trail.xs.length - 1,
    end = { x: trail.xs[i]!, y: trail.ys[i]! },
    far = dist(end, goal) || 1;
  const way = { x: (goal.x - end.x) / far, y: (goal.y - end.y) / far };
  const door = doorFrom(end, way, net.ground, Math.min(far, 45));
  return door && { ...door, at: trail.along[i]!, main: false };
}

/** One of those of some kinds near a place, a nearer one rather than one farther off. */
export function pickGoal(
  goals: readonly Goal[],
  at: Point,
  kinds: readonly Goal['kind'][],
  share: number,
): Goal | undefined {
  const near = goals
    .filter(({ kind }) => kinds.includes(kind))
    .map((goal) => ({ goal, far: dist(goal, at) }))
    .filter(({ far }) => far > STREAMS.far && far < GOALS.reach)
    .sort((a, b) => a.far - b.far)
    .slice(0, 5);
  return near[Math.floor(clamp(share ** 1.6, 0, 0.999) * near.length)]?.goal;
}

export type Who = {
  company: Company;
  pace: number;
  label: string;
  seed: number;
  umbrella?: boolean;
};

/** Sends the next one of a stream. `halfway`: they are somewhere on their way already. */
export function sendAlong(
  walkers: CrowdWalkers,
  { trail, scene, out, in: into, most, then }: Stream,
  { company, pace, label, seed, umbrella }: Who,
  rng: () => number,
  halfway = false,
): boolean {
  const from = out[Math.floor(rng() * out.length)]!;
  const ahead = into.filter(({ at }) => at > from.at + STREAMS.apart && at < from.at + most);
  const to = ahead[Math.floor(rng() * ahead.length)];
  if (!to) return false;
  walkers.send(
    {
      ...{ trail, scene, seed, company, pace, label },
      ...{ out: from, in: to, from: from.at, to: to.at },
      aside: between(STREAMS.aside, rng()),
      rank: rng(),
      umbrella: umbrella ?? rng() < STREAMS.umbrella,
      ...(then && { then }),
    },
    halfway ? from.at + rng() * (to.at - from.at) : undefined,
  );
  return true;
}
