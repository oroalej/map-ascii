/**
 * People with a few places to go to one after another, who then stand there until they are told
 * more: in line for a tricycle, on a platform, at a crossing. Those with a long way to go are in
 * walkers.ts.
 */
import { clamp, dist, type Point } from '../../math';
import { PEOPLE } from '../config';
import { walkFlap, type PersonLook, type PersonPose } from '../people';
import { drawSeedOf } from '../random';
import type { VisibleAgent } from '../visible-agent';
import type { Plan } from './streets';

/** Whoever goes as one: up to five, each with a place in the group. */
export type Company = readonly Omit<PersonLook, 'flap'>[];
export type CrowdScene =
  'work' | 'school' | 'home' | 'freed' | 'stroll' | 'mass' | 'train' | 'line' | 'crossing';

/** Someone of a crowd, as far as whoever draws them wants to know. */
export type Figure = Point & {
  hx: number;
  hy: number;
  /** How far they have gone, m. */
  walked: number;
  company: Company;
  seed: number;
  /** Only for as many of the crowd as are shown (`crowd`), 0 to 1. */
  rank: number;
  /** Whether they have an umbrella for the rain. */
  umbrella: boolean;
  /** How many bags they carry. */
  bags?: number;
  /** What the first of them does with their hands. */
  pose?: PersonPose | undefined;
  label: string;
  /** What they are out for, for what they say. */
  scene: CrowdScene;
};
export type Afoot = Figure & {
  path: Point[];
  /** m/s; and how much of it they do just now. */
  pace: number;
  hurry: number;
  /** Which way they look once they are there. */
  faces?: Point | undefined;
  /** Out in the street, where drivers look out for them. */
  inStreet?: boolean;
};

/** How fast they turn, rad/s. */
const TURN = 7;

export function turnTo(one: { hx: number; hy: number }, hx: number, hy: number, dt: number) {
  const now = Math.atan2(one.hy, one.hx),
    off = Math.atan2(hy, hx) - now,
    by = Math.atan2(Math.sin(off), Math.cos(off)),
    to = now + clamp(by, -TURN * dt, TURN * dt);
  one.hx = Math.cos(to);
  one.hy = Math.sin(to);
}

export const onFoot = (
  at: Point,
  who: Omit<Figure, keyof Point | 'hx' | 'hy' | 'walked'> & { pace: number },
): Afoot => ({ ...who, x: at.x, y: at.y, hx: 1, hy: 0, walked: 0, path: [], hurry: 1 });

/** Goes on, and says whether they stand where they were going to. */
export function goOn(one: Afoot, dt: number): boolean {
  const [to] = one.path;
  if (!to) {
    if (one.faces) {
      const far = dist(one.faces, one);
      if (far > 0.1) turnTo(one, (one.faces.x - one.x) / far, (one.faces.y - one.y) / far, dt);
    }
    return true;
  }
  const left = dist(to, one),
    step = Math.min(left, one.pace * one.hurry * dt);
  if (left > 0.05) {
    const [hx, hy] = [(to.x - one.x) / left, (to.y - one.y) / left];
    turnTo(one, hx, hy, dt);
    one.x += hx * step;
    one.y += hy * step;
    one.walked += step;
  }
  if (left - step < 0.05) one.path.shift();
  return !one.path.length;
}

/** One of them as drawn; `still` while they stand. */
export function figureOf(one: Figure, still: boolean, plan: Plan, rain: number): VisibleAgent {
  const { x, y, hx, hy, walked, company, seed, umbrella, bags, pose, label } = one;
  const [lng, lat] = plan.lngLat(one);
  const open = umbrella && rain > 0.05;
  return {
    kind: 'person',
    ...{ lng, lat, ahead: plan.lngLat({ x: x + hx, y: y + hy }) },
    flap: still ? 0 : walkFlap(walked, PEOPLE.stride),
    people: company.map((look, i) => ({
      ...look,
      ...(pose && !i && { pose }),
      ...(open && look.figure === 'adult' && { figure: 'umbrella' as const }),
      flap: still ? 0 : walkFlap(walked, PEOPLE.stride, i & 1),
    })),
    ...(bags && { bags }),
    fieldLabel: label,
    drawSeed: drawSeedOf(seed, 0),
  };
}
