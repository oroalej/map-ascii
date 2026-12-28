/**
 * A school or a church that a visitor lets out with a click (SPEC.md §4 "Set off"): they pour out of its
 * gate, most of them at once and fewer and fewer after that, and go home or on into the city.
 */
import { between, clamp, dist, type Point } from '../../math';
import { hashString, random } from '../random';
import { family, pupils } from './company';
import type { Goal } from './goals';
import { FAMILY_LABEL, leaveFrom, MASS } from './mass';
import type { CrowdNet, View } from './net';
import { sendAlong, type Stream } from './streams';
import type { CrowdWalkers } from './walkers';

export type LetOutKind = 'school' | 'church';
export const LET_OUT = {
  /** A place no farther than this from where it is said to be, and from its edge, m; within so much it is the same. */
  near: 90,
  same: 5,
  /** They keep coming out for so long, s; and tricycles wait by the gate of a school for so long. */
  lasts: 70,
  waits: 110,
  /** So many ways lead from it; so many tries there are to find them in a step, and in all. */
  ways: 6,
  tries: [4, 90],
  /** At most so many groups set off in a step. */
  step: 3,
  school: { groups: 75, home: 0.75, pace: [1.2, 1.75] },
  church: { groups: 50, home: MASS.home, pace: MASS.pace },
} as const;
export const FREED_LABEL = 'Student let out of school (simulated)';

type Run = {
  id: number;
  kind: LetOutKind;
  at: Point;
  goal?: Goal | undefined;
  streams: Stream[];
  rng: () => number;
  tries: number;
  /** Since the first of them came out, s, and how many have. */
  age: number;
  sent: number;
};
/** One that is on, as others want to know: where its gate is once that is known, or that nobody gets out. */
export type LettingOut = Pick<Run, 'id' | 'kind' | 'age'> & { gate?: Point; none?: boolean };

export class LetOut {
  private runs: Run[] = [];
  private count = 0;

  constructor(private readonly walkers: CrowdWalkers) {}
  clear() {
    this.runs = [];
  }

  /** `at`: about where it is. Tells how that goes. */
  call(kind: LetOutKind, at: Point): () => LettingOut {
    // They are pouring out of there already.
    const on = this.runs.find(
      (run) => run.kind === kind && run.age < LET_OUT.lasts && dist(run.at, at) < LET_OUT.same,
    );
    if (on) return () => this.stateOf(on);
    const rng = random(hashString(`let-out/${++this.count}`) >>> 0);
    const run: Run = { id: this.count, kind, at, streams: [], rng, tries: 0, age: 0, sent: 0 };
    this.runs.push(run);
    return () => this.stateOf(run);
  }
  /** Those that are on. */
  get on(): LettingOut[] {
    return this.runs.map((run) => this.stateOf(run));
  }
  private stateOf(run: Run): LettingOut {
    const { id, kind, age } = run,
      gate = run.streams[0]?.out[0];
    return {
      id,
      kind,
      age,
      ...(gate && { gate }),
      ...(!this.runs.includes(run) && { none: true }),
    };
  }

  step(dt: number, net: CrowdNet, view: View) {
    for (const run of this.runs) this.leave(run, dt, net, view);
    this.runs = this.runs.filter(
      ({ age, streams, tries }) =>
        age < LET_OUT.waits && (streams.length || tries < LET_OUT.tries[1]),
    );
  }

  private leave(run: Run, dt: number, net: CrowdNet, view: View) {
    const { rng, streams, kind } = run,
      { groups, home, pace } = LET_OUT[kind];
    // The streets are found anew whenever others are loaded.
    if (!run.goal || !net.goals.includes(run.goal)) run.goal = placeOf(net, run);
    const { goal } = run;
    run.tries += +!streams.length;
    if (goal && run.age < LET_OUT.lasts)
      for (let i = 0; i < LET_OUT.tries[0] && streams.length < LET_OUT.ways; i++) {
        const scene = kind === 'school' ? 'freed' : 'mass';
        const next = leaveFrom(net, view, goal, { rng, home, scene });
        if (next) streams.push(next);
      }
    if (!streams.length) return;
    run.age += dt;
    const left = 1 - clamp(run.age / LET_OUT.lasts),
      due = Math.ceil(groups * (1 - left * left));
    for (let i = 0; i < LET_OUT.step && run.sent < due; i++) {
      const seed = Math.floor(rng() * 2 ** 31),
        stream = streams[Math.floor(rng() * streams.length)]!;
      run.sent++;
      const who = {
        ...{ seed, pace: between(pace, rng()) },
        ...(kind === 'school'
          ? { company: pupils(seed), label: FREED_LABEL }
          : { company: family(seed), label: FAMILY_LABEL }),
      };
      sendAlong(this.walkers, stream, who, rng);
    }
  }
}

/** The one of its kind that is there: the nearest by its edge. */
function placeOf({ goals }: CrowdNet, { kind, at }: Run): Goal | undefined {
  let best: Goal | undefined,
    least: number = LET_OUT.near;
  for (const goal of goals) {
    const off = dist(goal, at) - goal.radius;
    if (goal.kind === kind && off < least) [best, least] = [goal, off];
  }
  return best;
}
