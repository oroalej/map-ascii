/**
 * The tide of a working day (SPEC.md §4 "Crowds"): in the morning people come out of the doors of a
 * side street one after another and go the same way, so that there are more of them at every door
 * they pass, out into the main street and on to a school or to work. In the evening it is the other
 * way round. A stream lasts for some of them, and then another one runs from another street.
 */
import { between } from '../../math';
import { random } from '../random';
import { alone, pupils } from './company';
import type { CrowdNet, View } from './net';
import { gateOf, legsBetween, pickGoal, sendAlong, trailTo, type Stream } from './streams';
import type { CrowdScene } from './afoot';
import type { CrowdWalkers } from './walkers';

export const TIDE = {
  /** So many are out at the height of it: `least`, and one for every so many m² of the view. */
  least: 24,
  area: 1000,
  most: 260,
  /** How many go along one stream, and how long after one another, s. */
  stream: [12, 24],
  every: [0.5, 2.8],
  /** Between the two tides, that many of them are about by day, from one shop or plaza to another. */
  stroll: 0.3,
  /** The tide has turned once it is this strong. */
  turns: 0.3,
  /** How far they go at most, m, but for students. */
  on: 520,
  /** Streams begin so far outside the view at most, m. */
  around: 40,
  /** How many places are tried in a step for the next stream. */
  tries: 3,
  /** Before school begins, so many of the streams go to one. */
  school: 0.55,
  pace: { adult: [1.25, 1.65], child: [1.15, 1.5] },
} as const;
const SALT = 0x7469_6465;

export const LABELS = {
  work: 'On the way to work (simulated)',
  school: 'Student on the way to school (simulated)',
  home: 'On the way home (simulated)',
  stroll: 'Out in the city (simulated)',
} as const;

const TIDAL: ReadonlySet<CrowdScene> = new Set(['work', 'school', 'home', 'stroll']);
type Flow = 'out' | 'home' | 'stroll';
/**
 * Which way the tide runs now, and how strongly (rhythm: `tideAt`), whether school begins soon, and
 * how many are about at this hour, 0 to 1.
 */
export type TideNow = { level: number; school: boolean; busy: number };

export class Tide {
  private streams: Stream[] = [];
  private readonly rng = random(SALT);

  constructor(private readonly walkers: CrowdWalkers) {}

  clear() {
    this.streams = [];
  }

  /** `fresh`: nobody has seen this place yet, so they are all over it already. */
  step(dt: number, { level, school, busy }: TideNow, net: CrowdNet, view: View, fresh: boolean) {
    const share = Math.max(Math.abs(level), TIDE.stroll * busy),
      flow = Math.abs(level) < TIDE.turns ? 'stroll' : level < 0 ? 'home' : 'out';
    const wanted = Math.min(TIDE.most, TIDE.least + view.area / TIDE.area) * share;
    const streams = Math.ceil(wanted / between(TIDE.stream, 0.5));
    let out = this.walkers.count(TIDAL);
    this.streams = this.streams.filter(
      ({ scene, left, trail }) =>
        left > 0 &&
        flow === (scene === 'home' || scene === 'stroll' ? scene : 'out') &&
        trail.doors.some((door) => view.near(door, TIDE.around)) &&
        !view.shuts(trail),
    );
    for (let i = 0; i < (fresh ? 2 : 1) * TIDE.tries && this.streams.length < streams; i++) {
      const next = this.streamFrom(net, view, flow, school);
      if (next) this.streams.push(next);
    }
    if (fresh) {
      const now = (wanted * this.streams.length) / streams;
      for (let i = 0; out < now && i < 2 * now; i++)
        out += +this.send(this.streams[i % this.streams.length]!, true);
      return;
    }
    for (const stream of this.streams) {
      if ((stream.wait -= dt) > 0 || out >= wanted) continue;
      stream.wait = between(TIDE.every, this.rng());
      out += +this.send(stream, false);
      stream.left--;
    }
  }

  private streamFrom(net: CrowdNet, view: View, flow: Flow, school: boolean): Stream | undefined {
    const { rng } = this,
      at = view.somewhere(rng, TIDE.around),
      home = flow === 'home',
      strolls = flow === 'stroll';
    const start = strolls
      ? pickGoal(net.goals, at, ['work', 'plaza'], rng())?.place
      : net.streets.nearest(at, 60, ({ main, length }) => !main && length > 12);
    if (!start) return;
    const toSchool = flow === 'out' && school && rng() < TIDE.school;
    const goal = pickGoal(
      net.goals,
      at,
      strolls ? ['work', 'plaza'] : [toSchool ? 'school' : 'work'],
      rng(),
    );
    const trail = goal && trailTo(net, legsBetween(net, start, goal, home), rng());
    if (!trail || view.shuts(trail)) return;
    const { doors } = trail;
    // Where the shop or the school itself is, as well as whatever is on the way there.
    const gate = gateOf(net, goal, trail, home);
    const side = doors.filter(({ main }) => !main),
      front = toSchool ? [] : doors.filter(({ main }) => main);
    const homes = side.length && !strolls ? side : doors,
      work = gate ? [...front, gate] : front;
    const [out, into] = home ? [work, homes] : [homes, work];
    if (homes.length < 2 || !work.length) return;
    return {
      ...{ trail, out, in: into, wait: rng() * 2 },
      scene: flow !== 'out' ? flow : toSchool ? 'school' : 'work',
      most: toSchool ? Infinity : TIDE.on,
      left: Math.round(between(TIDE.stream, rng())),
    };
  }

  private send(stream: Stream, halfway: boolean): boolean {
    const { rng } = this,
      { scene } = stream,
      seed = Math.floor(rng() * 2 ** 31),
      pupil = scene === 'school' || (scene === 'home' && rng() < 0.2);
    const who = {
      ...{ seed, label: LABELS[scene as keyof typeof LABELS] },
      company: pupil ? pupils(seed) : alone(seed),
      pace: between(pupil ? TIDE.pace.child : TIDE.pace.adult, rng()),
    };
    return sendAlong(this.walkers, stream, who, rng, halfway);
  }
}
