/**
 * After Mass (SPEC.md §4 "Crowds"): whole families come out of every church at once and go to the
 * plaza, to eat, to the shops, or home, and for half an hour the streets around it are full.
 */
import type { RuntimeCrowds } from '@atlas/shared';
import { between } from '../../math';
import { random } from '../random';
import { family } from './company';
import type { Goal } from './goals';
import type { CrowdNet, View } from './net';
import { gateOf, legsBetween, pickGoal, sendAlong, trailTo, type Stream } from './streams';
import type { CrowdScene } from './afoot';
import type { CrowdWalkers } from './walkers';

export const MASS = {
  /** It ends so long after it began, and people keep coming out for so long, min. */
  lasts: 58,
  leaves: 32,
  /** As it ends the doors open: nobody is out yet at that very moment, which a visitor can stop at. */
  ends: 0.05,
  /** How many families of one church are on their way at first; fewer and fewer later. */
  families: 80,
  /** Churches no farther than this from the view, m, let anybody out. */
  around: 160,
  /** How many ways lead from a church, and how many tries there are to find them in a step. */
  ways: 7,
  tries: 2,
  /** How many of them go straight home; the others go to a plaza or to the shops. */
  home: 0.3,
  every: [0.5, 2.5],
  pace: [0.85, 1.15],
  /** How far they go at most, m. */
  far: 330,
} as const;
const SALT = 0x6d61_7373;
const SCENES: ReadonlySet<CrowdScene> = new Set(['mass']);
export const FAMILY_LABEL = 'Family coming from church (simulated)';

/** How full the streets around a church are, 0 to 1. */
export function afterMass(
  mass: RuntimeCrowds['mass'],
  { minutes, weekday }: { minutes: number; weekday: number },
): number {
  let most = 0;
  for (const { weekdays, starts } of mass) {
    if (!weekdays.includes(weekday)) continue;
    for (const start of starts) {
      const after = minutes - start - MASS.lasts;
      if (after > MASS.ends && after < MASS.leaves)
        most = Math.max(most, 1 - 0.8 * (after / MASS.leaves));
    }
  }
  return most;
}

export class Mass {
  private readonly streams = new Map<Goal, Stream[]>();
  private readonly rng = random(SALT);

  constructor(private readonly walkers: CrowdWalkers) {}
  clear() {
    this.streams.clear();
  }

  step(dt: number, level: number, net: CrowdNet, view: View, fresh: boolean) {
    const { rng } = this;
    for (const church of this.streams.keys())
      if (!level || !net.goals.includes(church)) this.streams.delete(church);
    if (!level) return;
    const churches = net.goals.filter(
      (goal) => goal.kind === 'church' && view.near(goal, MASS.around),
    );
    const wanted = churches.length * MASS.families * level;
    let out = this.walkers.count(SCENES);
    for (const church of churches) {
      const streams = (this.streams.get(church) ?? []).filter(({ trail }) => !view.shuts(trail));
      this.streams.set(church, streams);
      for (let i = 0; i < (fresh ? 2 : 1) * MASS.tries && streams.length < MASS.ways; i++) {
        const next = leaveFrom(net, view, church, { rng, home: MASS.home, scene: 'mass' });
        if (next) streams.push(next);
      }
      if (!streams.length) continue;
      const each = fresh ? (MASS.families * level) / 12 : streams.length;
      for (let i = 0; i < each; i++) {
        const stream = streams[i % streams.length]!;
        if (out >= wanted || (!fresh && (stream.wait -= dt) > 0)) continue;
        stream.wait = between(MASS.every, rng());
        const seed = Math.floor(rng() * 2 ** 31);
        const who = { seed, company: family(seed), pace: between(MASS.pace, rng()) };
        out += +sendAlong(this.walkers, stream, { ...who, label: FAMILY_LABEL }, rng, fresh);
      }
    }
  }
}

/** A way out of the gate of a church or a school: so many of them lead home, the others to a plaza or the shops. */
export function leaveFrom(
  net: CrowdNet,
  view: View,
  goal: Goal,
  { rng, home, scene }: { rng: () => number; home: number; scene: CrowdScene },
): Stream | undefined {
  const to =
    rng() < home
      ? net.streets.nearest(view.somewhere(rng, MASS.around), 60)
      : pickGoal(net.goals, goal, ['plaza', 'work'], rng())?.place;
  const trail = to && trailTo(net, legsBetween(net, to, goal, true), rng());
  if (!trail || view.shuts(trail)) return;
  const gate = gateOf(net, goal, trail, true) ?? {
    ...{ x: trail.xs[0]!, y: trail.ys[0]!, at: 0, main: false },
  };
  const into = trail.doors.filter(({ at }) => at > 40);
  if (!into.length) return;
  return { trail, scene, out: [gate], in: into, most: MASS.far, left: Infinity, wait: 0 };
}
