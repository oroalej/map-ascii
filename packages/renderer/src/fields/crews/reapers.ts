/**
 * A row of people that cuts rice, corn or cane, and what they leave behind them (SPEC.md §4 "Rice
 * plots"). They stand side by side across a lane and move into the standing crop, which falls at the
 * same moment on the ground (fronts.ts). One more of them takes what lies there to a stack at the edge
 * of the farm, which grows with every load.
 *
 * All of it is worked out once for a farm, for a whole round of its clock: who walks where from when to
 * when (`Track`), and when each sheaf is laid and taken. A frame only looks up where that is by now, so
 * everybody sees the same. Only what the visitor clicks is remembered.
 */
import { SIZES } from '../../characters';
import type { Art, Drawn, Figure } from '../../drawings/stamps';
import { drawSeedOf, sample } from '../../life/exhaust';
import { walkFlap } from '../../life/people';
import type { VisibleAgent } from '../../life/simulate';
import { apart, clamp, mod } from '../../math';
import { easeOut, faded } from '../../touch/ink';
import type { LiveTouch, Paints, Pen } from '../../touch/touches';
import type { LngLat, WildCue } from '../../wildlife/scene';
import { onTrip } from '../commute';
import { cornerOf, laneTimes, shiftOf, WORK, workOf, type Farm } from '../farms';
import { REAPER } from '../figures/reapers';
import { inFarm, LAND, ofFarm, type Spot } from '../land';
import { farmsWith, stand, type Crew, type FieldScene, type Harvest } from '../scene';
import { atMachine, heaped, threshedAt } from './threshing';

type Task = 'reap' | 'pick' | 'cut';
const sizeOf = (wide: number) => SIZES.filter((from) => wide >= from).length;
/** Up to how much ground to a character, m, each is there; and so far out of the view, m, they are not. */
export const FAR = { people: 5, sheaves: 1.2, stack: 2.4, straw: 0.9 } as const;
const OUTSIDE = 6;

const GANG = {
  /** How many are in a row, if there is room for all of them. */
  size: [4, 6],
  /**
   * What each takes of a lane, characters down the screen where they go across it, and across it where
   * they go down, for each size: with less room than that some are left out.
   */
  room: { reap: [[3.1, 5], [2.1, 3.8], [1.6, 2.4], [1.2, 1.9], [0.9, 1.6]], other: [[3.1, 5.6], [2.8, 4.2], [1.7, 2.6], [1.2, 1.9], [0.9, 1.6]] }, // prettier-ignore
  /** How far behind the edge of the crop they stand, m: that, or as far as their hands reach. */
  behind: { least: 0.6, usual: 0.9, most: 1.6, across: 2, down: 1.1 },
  /** And how unevenly, m. */
  uneven: 0.25,
  /** On a map that leans, whoever picks corn goes in among it this far, m, for so many of a hundred ears. */
  into: { far: 2.4, share: 0.4 },
  /** How fast they walk, m/s, with a load as well. */
  walk: 1.2,
  laden: 1.05,
  /** One after another they leave a plot, s, and are at the first one so long before they start. */
  file: 0.3,
  early: 5,
  stride: 0.7,
} as const;
/** They sit on the dike by the stack while the farm rests: how far from its corner, how far apart, and off its middle, m. */
const SEATS = { from: 7, apart: 1.7, off: 0.55, carrier: 5 } as const;
/**
 * Whoever cuts stands still for `holds` of the time and then moves up; and in so many of a hundred
 * turns they hold their back instead.
 */
const STROKES = { holds: 0.57, eases: 1.5, breathers: 0.05 } as const;
/** Which drawing by how far through a turn they are: two strokes, and what they have is laid aside. */
const STEPS = [
  [0.15, 0],
  [0.3, 1],
  [0.42, 0],
  [0.57, 1],
  [0.75, 2],
] as const;

type Style = {
  figure: Figure;
  label: string;
  carries: string;
  /** How long a turn takes them, s. */
  turn: number;
  tool: Figure | undefined;
  toolColor: number;
  /** What the second color of a figure is: trousers, or a cane. */
  accent: number;
  /**
   * How far from one row of sheaves to the next, m, where across the lane they lie, as shares of it,
   * and how many the carrier takes at a time: that many, or up to so many if more lies there already.
   */
  lays: { every: number; across: readonly number[]; load: number; most: number };
  /** Of the stack: how wide it gets, m, how far from the dikes its middle is, and how high it gets. */
  stack: { radius: number; inset: number; high: number };
  /** Of what they carry, and of the straw that flies off it. */
  paints: Paints;
};
const STYLES: Readonly<Record<Task, Style>> = {
  reap: {
    figure: REAPER.reaps,
    label: 'Farmer harvesting rice (simulated)',
    carries: 'Farmer gathering sheaves of rice (simulated)',
    turn: 3.3,
    tool: REAPER.sickle,
    toolColor: 0xdfe6ea,
    accent: 0x9a8a78,
    lays: { every: 9, across: [-0.24, 0.24], load: 10, most: 24 },
    stack: { radius: 2.3, inset: 3, high: 1.7 },
    paints: [0xf2c552, 0xa9803a],
  },
  pick: {
    figure: REAPER.picks,
    label: 'Farmer picking corn (simulated)',
    carries: 'Farmer carrying corn (simulated)',
    turn: 3.8,
    tool: undefined,
    toolColor: 0,
    accent: 0xb98a58,
    lays: { every: 0, across: [], load: 3, most: 3 },
    stack: { radius: 1.7, inset: 2.7, high: 0.8 },
    paints: [0xb98a58, 0xffd84a],
  },
  cut: {
    figure: REAPER.cuts,
    label: 'Farmer cutting sugarcane (simulated)',
    carries: 'Farmer carrying sugarcane (simulated)',
    turn: 4.2,
    tool: REAPER.bolo,
    toolColor: 0xdfe6ea,
    accent: 0xb7c04e,
    lays: { every: 6, across: [0], load: 5, most: 15 },
    stack: { radius: 2.2, inset: 3.2, high: 0.8 },
    paints: [0xb7c04e, 0x8f9a42],
  },
};
/** Long sleeves, against the sun and the leaves; the salakot; and the carrier's trousers. */
export const SHIRTS = [
  0xe0705c, 0x7fa9ea, 0xefe4cc, 0x73c48a, 0xe893b0, 0xe39a4a, 0xb79ce8,
] as const;
export const STRAW = 0xf0c040,
  TROUSERS = 0x9a8a78;

const GATHER = {
  /** How long it takes to pick up a sheaf, s, and by when they have it; the same for putting them down. */
  picks: [1.6, 0.9],
  drops: [3.2, 1.4],
  /** Before they set out again, s. */
  pause: 4,
  /** Behind the edge of the crop a sheaf comes down, m: clear of who laid it. */
  clear: 2.1,
  /** How far off the middle of its place it lies, m. */
  loose: 0.8,
  /** They wait so long for the last of a plot if that spares them a way, s. */
  saves: 135,
  /** For corn: how far behind the pickers they wait for it, m, how long, s, and how often they come, s. */
  waits: { behind: 3.4, seconds: 8, every: 105, least: 6 },
} as const;
/** When what is on the stack is taken to be threshed, as shares of the farm's rest; and its least size. */
const HAULED = [0.45, 0.8] as const,
  LEAST_STACK = 0.6;
/** Of so many farms it is remembered who goes where. */
const KEPT = 48;
/** So many sheaves in view at most. */
const MOST = 70;

/** Whom a click is close enough to, m and characters: all in their row look up, one after another, s a m. */
const WAVE = { near: 1.3, characters: 2.5, seconds: 3.4, spreads: 0.12, late: 6, makesUp: 10 } as const; // prettier-ignore
/** Straw off the stack: how many bits, how fast, m/s, how long, s, and how far the wind takes them, m/s. */
export const BURST = {
  bits: 16,
  few: 5,
  speed: [1.2, 3.4],
  seconds: 1.7,
  soon: 0.9,
  wind: 2.2,
} as const;
const BITS = ["'", ',', '/', '-', '\\', '"'] as const;
/** The chance of being heard at a stroke; how far apart, s; and a longer gap between frames than this tells of none. */
const CUES = { chance: 0.2, hush: 0.9, gap: 1.5 } as const;
/** What the dice are for. */
const Dice = { gang: 401, shirt: 402, along: 404, across: 405, lies: 406, phase: 407, breather: 408, uneven: 409, cue: 410, bit: 411, seat: 412, into: 413 } as const; // prettier-ignore

const smooth = (at: number) => clamp(at) ** 2 * (3 - 2 * clamp(at));
const less = ([a, b]: Spot, [c, d]: Spot): Spot => [a - c, b - d];
const plus = ([a, b]: Spot, [c, d]: Spot, times = 1): Spot => [a + c * times, b + d * times];
const unit = ([x, y]: Spot): Spot => {
  const far = Math.hypot(x, y) || 1;
  return [x / far, y / far];
};
const NOWHERE: Spot = [0, 0];

/** What somebody does until they do something else. */
type Does = 'works' | 'walks' | 'waits' | 'sits' | 'gathers' | 'drops';
type Key = {
  t: number;
  at: Spot;
  /** Which way they stand off that place, so many m as their hands reach. */
  back: Spot;
  way: Spot;
  does: Does;
  /** How much they carry from then on, and how far they have walked, m. */
  load: number;
  walked: number;
};
type Pose = Omit<Key, 't'>;
/** Looks at where somebody is so long before and after, s: that rounds their corners, and nobody starts or stops at once. */
const AROUND = [-0.44, -0.22, 0, 0.22, 0.44] as const;

/** Where a key has them, as far off its place as hands reach up close. */
const placeOf = ({ at, back = NOWHERE }: Pick<Key, 'at'> & Partial<Key>): Spot =>
  plus(at, back, GANG.behind.usual);

/** Where somebody is all through a farm's round: in between two keys they go straight from one to the other. */
export class Track {
  private keys: Key[] = [];
  constructor(private round: number) {}
  get last(): Key {
    return this.keys.at(-1)!;
  }
  put(key: Partial<Key> & Pick<Key, 't' | 'at' | 'does'>) {
    const last = this.keys.at(-1);
    this.keys.push({
      back: NOWHERE,
      way: last?.way ?? [1, 0],
      load: last?.load ?? 0,
      walked: (last?.walked ?? 0) + (last ? apart(placeOf(last), placeOf(key)) : 0),
      ...key,
    });
  }
  /** They go from where they are by way of some places, so many m/s, and then do that. */
  walk(points: readonly Spot[], speed: number, then: Pick<Key, 'does'> & Partial<Key>) {
    const { last } = this;
    last.does = 'walks';
    points.forEach((at, i) => {
      const key = i < points.length - 1 ? { at, does: 'walks' as const } : { at, ...then };
      this.put({ t: this.last.t + apart(placeOf(this.last), placeOf(key)) / speed, ...key });
    });
  }
  private index(t: number) {
    const { keys } = this;
    let [low, high] = [0, keys.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (keys[middle]!.t <= t) low = middle;
      else high = middle;
    }
    return low;
  }
  /** What they do then, since when and until when. */
  at(time: number): Pose & { since: number; until: number } {
    const { keys, round } = this;
    const start = keys[0]!.t;
    let [x, y, bx, by, wx, wy] = [0, 0, 0, 0, 0, 0];
    let now: Key | undefined, next: Key | undefined;
    let walked = 0;
    for (const off of AROUND) {
      const t = start + mod(time + off - start, round);
      const i = this.index(t);
      const [from, to] = [keys[i]!, keys[i + 1]!];
      const share = to.t > from.t ? clamp((t - from.t) / (to.t - from.t)) : 1;
      x += from.at[0] + (to.at[0] - from.at[0]) * share;
      y += from.at[1] + (to.at[1] - from.at[1]) * share;
      bx += from.back[0] + (to.back[0] - from.back[0]) * share;
      by += from.back[1] + (to.back[1] - from.back[1]) * share;
      const goes = from.does === 'walks' && apart(from.at, to.at) > 0.01;
      const way = goes ? unit(less(to.at, from.at)) : from.way;
      // A little more for what is to come, or those who turn round would look nowhere halfway.
      const weight = off > 0 ? 1.1 : 1;
      [wx, wy] = [wx + way[0] * weight, wy + way[1] * weight];
      if (off) continue;
      [now, next] = [from, to];
      walked = from.walked + (to.walked - from.walked) * share;
    }
    const count = AROUND.length;
    const { does, load, t } = now!;
    return { at: [x / count, y / count], back: [bx / count, by / count], way: unit([wx, wy]), does, load, walked, since: t, until: next!.t }; // prettier-ignore
  }
}

/** The places where somebody who goes along the dikes from one place on them to another turns off. */
export type Dikes = (from: Spot, to: Spot) => Spot[];
/** The dikes of a farm, and the shortest way between any two places on them. */
export function dikesOf({
  border,
  cuts,
  long,
  order,
}: Pick<Farm, 'border' | 'cuts' | 'long' | 'order'>): Dikes {
  // prettier-ignore
  const [top, bottom] = [0, 1].map((row) => [0, ...cuts[row]!, long]) as [number[], number[]];
  /** Where dikes meet, and what runs from one of those to the next. */
  const spots: Spot[] = [];
  const parts: { a: number; b: number; weight: number }[] = [];
  const node = (at: Spot) => {
    const known = spots.findIndex((spot) => apart(spot, at) < 0.05);
    return known < 0 ? spots.push(at) - 1 : known;
  };
  // A dike beside none of the farm's own plots may run through somebody's yard.
  const beside = ([x, y]: Spot) =>
    order.some(
      ({ at, size }) =>
        x > at[0] - 0.1 &&
        x < at[0] + size[0] + 0.1 &&
        y > at[1] - 0.1 &&
        y < at[1] + size[1] + 0.1,
    );
  const line = (axis: 0 | 1, across: number, stops: readonly number[]) => {
    const all = [...stops].sort((a, b) => a - b);
    for (let i = 1; i < all.length; i++) {
      const [a, b] = [all[i - 1]!, all[i]!].map((at): Spot => (axis ? [across, at] : [at, across])) as [Spot, Spot]; // prettier-ignore
      const weight = beside([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) ? 1 : 5;
      if (node(a) !== node(b)) parts.push({ a: node(a), b: node(b), weight });
    }
  };
  line(0, 0, top);
  line(0, border, [...top, ...bottom]);
  line(0, LAND.deep, bottom);
  for (const x of top) line(1, x, [0, border]);
  for (const x of bottom) line(1, x, [border, LAND.deep]);
  // How far it is from each to each, and which of them comes first on the way.
  const far = spots.map((_, i) => spots.map((_, j) => (i === j ? 0 : Infinity)));
  const next = spots.map(() => spots.map((_, j) => j));
  for (const { a, b, weight } of parts)
    far[a]![b] = far[b]![a] = Math.min(far[a]![b]!, apart(spots[a]!, spots[b]!) * weight);
  for (let k = 0; k < spots.length; k++)
    for (let i = 0; i < spots.length; i++)
      for (let j = 0; j < spots.length; j++) {
        const over = far[i]![k]! + far[k]![j]!;
        if (over < far[i]![j]! - 1e-6) [far[i]![j], next[i]![j]] = [over, next[i]![k]!];
      }
  const on = (at: Spot) =>
    parts.filter(({ a, b }) => {
      const [from, to] = [spots[a]!, spots[b]!];
      return apart(from, at) + apart(at, to) < apart(from, to) + 0.01;
    });
  return (from, to) => {
    const [starts, ends] = [on(from), on(to)];
    let [best, i, j] = [Infinity, -1, -1];
    for (const part of starts) {
      if (ends.includes(part)) best = Math.min(best, apart(from, to) * part.weight);
      for (const other of ends)
        for (const a of [part.a, part.b])
          for (const b of [other.a, other.b]) {
            const length = apart(from, spots[a]!) * part.weight + far[a]![b]! + apart(spots[b]!, to) * other.weight; // prettier-ignore
            if (length < best - 1e-6) [best, i, j] = [length, a, b];
          }
    }
    if (i < 0) return [];
    const way = [spots[i]!];
    while (i !== j) way.push(spots[(i = next[i]![j]!)]!);
    return way.filter((at) => apart(at, from) > 0.05 && apart(at, to) > 0.05);
  };
}

/** One lane of a plot: where and when the work goes along it, s into the farm's round. */
type Lane = {
  y: number;
  from: number;
  to: number;
  wide: number;
  starts: number;
  ends: number;
  way: Spot;
};
/** The lanes of all plots, one plot after another: the same sums as the ground's (fronts.ts `laneAt`). */
function lanesIn(farm: Farm, task: Task): Lane[][] {
  const { seconds, walk } = workOf(farm, task);
  return farm.order.map((plot, i) => {
    const { at, size } = plot;
    const [far, side] = cornerOf(task, plot);
    const { count, takes, turn } = laneTimes(workOf(farm, task), size);
    const wide = size[1] / count;
    return Array.from({ length: count }, (_, k): Lane => {
      const back = !!(k & 1) !== far;
      const across = (k + 0.5) * wide;
      const starts = i * seconds + walk + k * (takes + turn);
      return {
        y: at[1] + (side ? size[1] - across : across),
        from: at[0] + (back ? size[0] : 0),
        to: at[0] + (back ? 0 : size[0]),
        wide,
        starts,
        ends: starts + takes,
        way: [back ? -1 : 1, 0],
      };
    });
  });
}
const paceOf = ({ from, to, starts, ends }: Lane) => Math.abs(to - from) / (ends - starts);
/** How far along the farm the work in a lane has got. */
const frontAt = ({ from, to, starts, ends }: Lane, t: number) =>
  from + (to - from) * clamp((t - starts) / (ends - starts));

type Sheaf = {
  at: Spot;
  plot: number;
  laid: number;
  taken: number;
  /** Which way it lies. */
  lies: 0 | 1 | 2;
  map?: LngLat;
};
/** What goes on at a farm all through its round. */
export type Plan = {
  task: Task;
  /** How long it is, s, and how long they rest at the end of it. */
  round: number;
  rest: number;
  /** How many they are, if there is room. */
  gang: number;
  /** Where everybody is, for each number of them there may be. */
  rows: Map<number, Track[]>;
  carrier: Track;
  sheaves: Sheaf[];
  /** The corner that the work starts from: its place, and the ways along and across into the farm. */
  corner: Spot;
  inward: Spot;
  stack: Spot;
  /** When something was put on the stack, s, and how much of it there was then, 0-1. */
  loads: { t: number; share: number }[];
  lanes: Lane[][];
  dikes: Dikes;
};

export function planOf(farm: Farm, task: Task): Plan {
  const { seconds, rest } = workOf(farm, task);
  const lanes = lanesIn(farm, task);
  const round = (farm.order.length + rest) * seconds;
  const first = farm.order[0]!;
  const [far, side] = cornerOf(task, first);
  const corner: Spot = [first.at[0] + (far ? first.size[0] : 0), first.at[1] + (side ? first.size[1] : 0)]; // prettier-ignore
  const inward: Spot = [far ? -1 : 1, side ? -1 : 1];
  const { inset } = STYLES[task].stack;
  const stack: Spot = [corner[0] + inward[0] * inset, corner[1] + inward[1] * inset];
  const [few, many] = GANG.size;
  const gang = few + Math.floor(sample(farm.seed, 0, Dice.gang) * (many - few + 1));
  const sheaves = layOut(farm, task, lanes, stack);
  const plan = { task, round, rest: rest * seconds, gang, rows: new Map<number, Track[]>(), sheaves, corner, inward, stack, lanes, dikes: dikesOf(farm) }; // prettier-ignore
  return { ...plan, ...carry(farm, plan) };
}

/** Where they leave sheaves, or piles of cane, and when. */
function layOut({ seed, order }: Farm, task: Task, lanes: Lane[][], stack: Spot): Sheaf[] {
  const { every, across } = STYLES[task].lays;
  const { radius } = STYLES[task].stack;
  const out: Sheaf[] = [];
  if (!every) return out;
  lanes.forEach((plot, i) => {
    for (const lane of plot) {
      const length = Math.abs(lane.to - lane.from);
      for (let along = every / 2; along < length - GATHER.clear; along += every)
        for (const share of across) {
          const n = out.length;
          const loose = (tag: number) => (sample(seed, n, tag) - 0.5) * 2 * GATHER.loose;
          const there = along + loose(Dice.along);
          const y = lane.y + share * lane.wide + loose(Dice.across) * 0.6;
          const at: Spot = [lane.from + lane.way[0] * there, y];
          if (apart(at, stack) < radius + 1.6) continue;
          const lies = sample(seed, n, Dice.lies);
          out.push({
            at,
            plot: i,
            laid: lane.starts + (there + GATHER.clear) / paceOf(lane),
            taken: Infinity,
            lies: lies < 0.45 ? 0 : lies < 0.75 ? 1 : 2,
          });
        }
    }
  });
  return out.filter(({ plot }) => plot < order.length);
}

/** Whoever carries the harvest to the stack: they fetch what lies there, as much as they can at a time. */
function carry(farm: Farm, plan: Omit<Plan, 'carrier' | 'loads'>): Pick<Plan, 'carrier' | 'loads'> {
  const { task, round, lanes, sheaves, corner, inward, stack, dikes } = plan;
  const { load: usual, most } = STYLES[task].lays;
  const starts = lanes[0]![0]!.starts;
  /** On the dike beside the stack. */
  const home: Spot = [stack[0], corner[1]];
  const facing: Spot = [0, inward[1]];
  const track = new Track(round);
  track.put({ t: starts, at: home, way: facing, does: 'waits' });
  const loads: { t: number; share: number }[] = [];
  let sum = 0;
  /** From which side of a plot it is cut: from there one gets to all that lies in it. */
  const edgeOf = (i: number) => {
    const { at, size } = farm.order[i]!;
    return at[1] + (cornerOf(task, farm.order[i]!)[1] ? size[1] : 0);
  };
  const lengthOf = (way: readonly Spot[]) =>
    way.reduce((sum, at, i) => (i ? sum + apart(way[i - 1]!, at) : 0), 0);
  const wait = (t: number) => {
    if (t > track.last.t) track.put({ t, at: home, way: facing, does: 'waits', load: 0 });
  };
  const unload = (count: number, way: readonly Spot[]) => {
    track.walk([...way, home], GANG.laden, { does: 'drops', way: facing });
    const { t } = track.last;
    sum += count;
    loads.push({ t: t + GATHER.drops[1], share: sum });
    track.put({ t: t + GATHER.drops[1], at: home, way: facing, does: 'drops', load: 0 });
    track.put({ t: t + GATHER.drops[0], at: home, way: facing, does: 'waits', load: 0 });
  };
  for (let i = 0; i < farm.order.length; i++) {
    const edge = edgeOf(i);
    if (task === 'pick') {
      // The pickers fill their basket behind the row.
      const { behind, seconds: takes, every, least } = GATHER.waits;
      for (let next = lanes[i]![0]!.starts + every * 0.6; ; next += 7) {
        const lane = lanes[i]!.find(({ starts, ends }) => next >= starts && next + takes < ends);
        if (next > lanes[i]!.at(-1)!.ends) break;
        if (!lane) continue;
        const x = frontAt(lane, next) - lane.way[0] * behind;
        if (Math.abs(x - lane.from) < least || Math.sign(x - lane.from) !== lane.way[0]) continue;
        const there: Spot = [x, lane.y];
        const out: Spot[] = [...dikes(home, [x, edge]), [x, edge], there];
        const leaves = next - lengthOf([home, ...out]) / GANG.walk;
        if (leaves < track.last.t + GATHER.pause) continue;
        wait(leaves);
        track.walk(out, GANG.walk, { does: 'waits', way: lane.way });
        track.put({ t: next + takes, at: there, way: lane.way, does: 'waits', load: usual });
        unload(1, [[x, edge], ...dikes([x, edge], home)]);
        next = track.last.t;
      }
      continue;
    }
    const left = sheaves.filter(({ plot }) => plot === i);
    while (left.length) {
      // What lies there by the time they come; and nobody goes back for the last few of a plot.
      const soon = track.last.t + GATHER.pause + lengthOf([home, ...dikes(home, [left[0]!.at[0], edge])]) / GANG.walk; // prettier-ignore
      const there = left.filter(({ laid }) => laid < soon).length;
      const takes = clamp(there, usual, most);
      const all = left.length - takes < usual / 2 || (left.length <= most && left.at(-1)!.laid < soon + GATHER.saves); // prettier-ignore
      const batch = left.splice(0, all ? left.length : takes);
      const [a, z] = [batch[0]!, batch.at(-1)!];
      const [out, back] = [a, z].map(({ at }): Spot[] => [
        ...dikes(home, [at[0], edge]),
        [at[0], edge],
      ]) as [Spot[], Spot[]];
      const turned = lengthOf([home, ...back, z.at]) < lengthOf([home, ...out, a.at]) - 25;
      const [go, come] = turned ? [back, out] : [out, back];
      const route = turned ? [...batch].reverse() : batch;
      const travels = lengthOf([home, ...go, route[0]!.at]) / GANG.walk;
      const ready = Math.max(...batch.map(({ laid }) => laid)) + 2;
      const leaves = Math.max(track.last.t + GATHER.pause, ready - travels);
      wait(leaves);
      route.forEach((sheaf, n) => {
        const points: Spot[] = n ? [sheaf.at] : [...go, sheaf.at];
        const way = unit(less(sheaf.at, points.at(-2) ?? track.last.at));
        const stands = { does: 'gathers', way, back: [-way[0], -way[1]] as Spot } as const;
        track.walk(points, n ? GANG.laden : GANG.walk, stands);
        const { t, load } = track.last;
        sheaf.taken = t + GATHER.picks[1];
        track.put({ t: sheaf.taken, at: sheaf.at, ...stands, load: load + 1 });
        track.put({ t: t + GATHER.picks[0], at: sheaf.at, ...stands });
      });
      unload(batch.length, [...come].reverse());
    }
  }
  // They sit down by the stack with the others, until it all starts over.
  const seat: Spot = [corner[0] + inward[0] * SEATS.carrier, corner[1] + inward[1] * SEATS.off];
  const ends = round + starts;
  if (track.last.t < ends - 60) {
    track.walk([[seat[0], corner[1]], seat], GANG.walk, { does: 'sits', way: facing, load: 0 });
    const back: Spot[] = [[seat[0], corner[1]], home];
    const leaves = ends - GANG.early - lengthOf([seat, ...back]) / GANG.walk;
    track.put({ t: leaves, at: seat, way: facing, does: 'sits', load: 0 });
    track.walk(back, GANG.walk, { does: 'waits', way: facing, load: 0 });
  }
  track.put({ t: ends, at: home, way: facing, does: 'waits', load: 0 });
  for (const load of loads) load.share /= sum;
  return { carrier: track, loads };
}

/** The ways of `n` people side by side through all the lanes of a farm, and back to where they began. */
export function rowOf(plan: Omit<Plan, 'rows'>, n: number): Track[] {
  const { round, lanes, corner, inward, dikes } = plan;
  const tracks = Array.from({ length: n }, () => new Track(round));
  /** Which way round they stand: those who leave a plot first go furthest into the next one. */
  let side: number = 1;
  /** How far from the middle of a lane each of them is. */
  const offOf = (k: number, { wide }: Lane) => (side * (k - (n - 1) / 2) * wide) / n;
  /** They are at the start of a lane, and work along it: if the work has gone ahead, they first catch up. */
  const work = (track: Track, k: number, lane: Lane) => {
    const y = lane.y + offOf(k, lane);
    const back: Spot = [-lane.way[0], 0];
    const works = { does: 'works', way: lane.way, back } as const;
    const { t } = track.last;
    if (t < lane.starts) track.put({ t: lane.starts, at: [lane.from, y], ...works });
    else if (t > lane.starts) {
      const ahead = Math.abs(frontAt(lane, t) - lane.from);
      const at = t + ahead / (GANG.walk - paceOf(lane)) + 0.3;
      Object.assign(track.last, { does: 'walks', back: NOWHERE });
      track.put({ t: at, at: [frontAt(lane, at), y], ...works });
    }
    track.put({ t: lane.ends, at: [lane.to, y], ...works });
  };
  const begins = lanes[0]![0]!;
  tracks.forEach((track, k) => {
    const y = begins.y + offOf(k, begins);
    track.put({ t: begins.starts, at: [begins.from, y], back: [-begins.way[0], 0], way: begins.way, does: 'works' }); // prettier-ignore
  });
  lanes.forEach((plot, i) => {
    plot.forEach((lane, j) => {
      const before = plot[j - 1];
      tracks.forEach((track, k) => {
        if (before) {
          const off = offOf(k, lane);
          const along: Spot[] = [[before.to, before.y + off], [lane.from, lane.y + off]]; // prettier-ignore
          track.walk(along, GANG.walk, { does: 'waits', way: lane.way, back: [-lane.way[0], 0] });
        }
        work(track, k, lane);
      });
    });
    const last = plot.at(-1)!;
    const next = lanes[i + 1]?.[0];
    if (!next) return;
    const turns = dikes([last.to, last.y], [next.from, next.y]);
    const out = Math.sign((turns[0]?.[1] ?? next.y) - last.y) || 1;
    const into = Math.sign(next.y - (turns.at(-1)?.[1] ?? last.y)) || 1;
    const ends = tracks.map((_, k) => offOf(k, last));
    side *= turns.length ? out * into : 1;
    tracks.forEach((track, k) => {
      const y = last.y + ends[k]!;
      const rank = ends.filter((off) => off * out > ends[k]! * out).length;
      track.walk([[last.to, y]], GANG.walk, { does: 'waits', way: last.way });
      track.put({ ...track.last, t: track.last.t + rank * GANG.file });
      const to: Spot = [next.from, next.y + offOf(k, next)];
      track.walk([...turns, to], GANG.walk, { does: 'waits', way: next.way, back: [-next.way[0], 0] }); // prettier-ignore
    });
  });
  // To the dike by the stack, and in time back to where they start.
  const last = lanes.at(-1)!.at(-1)!;
  const off = tracks.map((_, k) => offOf(k, last));
  side = 1;
  tracks.forEach((track, k) => {
    // Whoever sits next to the corner starts furthest from it.
    const place = inward[1] < 0 ? k : n - 1 - k;
    const x = corner[0] + inward[0] * (SEATS.from + place * SEATS.apart);
    const seat: Spot = [x, corner[1] + inward[1] * SEATS.off];
    const way: Spot = [0, inward[1]];
    const turns = dikes([last.to, last.y], [x, corner[1]]);
    track.walk([[last.to, last.y + off[k]!]], GANG.walk, { does: 'waits', way: last.way });
    track.put({ ...track.last, t: track.last.t + place * GANG.file });
    track.walk([...turns, [x, corner[1]], seat], GANG.walk, { does: 'sits', way });
    const y = begins.y + offOf(k, begins);
    const back: Spot[] = [[x, corner[1]], corner, [begins.from, y]];
    const far = SEATS.off + apart(back[0]!, corner) + apart(corner, back[2]!);
    const ends = round + begins.starts;
    track.put({ t: ends - GANG.early - far / GANG.walk, at: seat, way, does: 'sits' });
    const starts = { way: begins.way, back: [-begins.way[0], 0] as Spot };
    track.walk(back, GANG.walk, { does: 'waits', ...starts });
    track.put({ t: ends, at: back[2]!, does: 'works', ...starts });
  });
  return tracks;
}

/** How many of a row there is room for with characters of that size. */
function shownOf(
  { gang, task }: Pick<Plan, 'gang' | 'task'>,
  { down: turned }: Pick<Farm, 'down'>,
  { wide, tall, crowd }: Pick<FieldScene, 'wide' | 'tall' | 'crowd'>,
): number {
  const room = GANG.room[task === 'reap' ? 'reap' : 'other'][sizeOf(wide)]![+turned]!;
  const fits = Math.floor(WORK[task].lane / (room * (turned ? wide : tall)));
  return Math.max(1, Math.min(fits, Math.ceil(gang * Math.min(1, crowd * 1.2))));
}
/** Seconds into the farm's round. */
export function roundAt(farm: Farm, task: Task, worked: number): number {
  const { seconds, rest } = workOf(farm, task);
  const { turn, since, rests } = shiftOf(farm, task, worked);
  return rests === undefined
    ? turn * seconds + since
    : (farm.order.length + rests * rest) * seconds;
}
/** How much is on the stack, 0-1 of all that is ever there. */
export function stackAt({ loads, round, rest }: Plan, t: number): number {
  let share = 0;
  for (const load of loads) if (load.t <= t) ({ share } = load);
  const rests = (t - (round - rest)) / rest;
  return share * (1 - smooth((rests - HAULED[0]) / (HAULED[1] - HAULED[0])));
}

/** A sheaf, up close and from further off: along the screen, down it, and aslant. */
const SHEAVES: readonly (readonly Art[])[] = [
  [[['=#%*', 'dapl']], [['*', 'l'], ['#', 'a'], ['"', 'd']], [[' %*', ' pl'], ['=#', 'da']]], // prettier-ignore
  [[['=%*', 'dpl']], [['*', 'l'], ['"', 'd']], [[' *', ' l'], ['=', 'd']]], // prettier-ignore
  [[['%', 'p']], [['*', 'l']], [['%', 'p']]],
];
const art = (key: string, draw: () => Art, bare?: boolean) => ({
  key: `reaper:${key}`,
  art: draw,
  ...(bare && { bare }),
});
const sheafArts = SHEAVES.map((arts, size) =>
  arts.map((drawing, lies) => art(`sheaf${size}/${lies}`, () => drawing, true)),
);
/** Canes side by side, `long` characters across the rows. */
const canes = (long: number, down: boolean, size: number): Art => {
  const role = (i: number) => 'plpd'[(i * 7) % 4]!;
  if (!down) {
    const roles = Array.from({ length: long }, (_, i) => role(i)).join('');
    return [['='.repeat(long), roles]];
  }
  return Array.from({ length: long }, (_, i): [string, string] =>
    size > 1 ? ['|', 'p'] : ['||', `${role(i)}${role(i + 1)}`],
  );
};
/** How long a pile of cane is, m. */
const CANE = 3;

/** How a circle runs `u` across and `v` down from its middle. */
const bow = (u: number, v: number) => {
  const far = Math.hypot(u, v) || 1;
  const [across, down] = [-v / far, u / far];
  if (Math.abs(down) < 0.42) return '-';
  if (Math.abs(across) < 0.42) return '|';
  return across * down < 0 ? '/' : '\\';
};
/** Dice for one character of a drawing. */
const speck = (col: number, row: number) => sample(977, col * 64 + row, 3);
/**
 * A stack from above, so many characters wide and high to either side of its middle. Straw lies in
 * rings, one bright and one dark, lit from the upper left; ears of corn lie in a heap; canes one
 * beside the other, of which there are more and more.
 */
export function stackArt(task: Task, across: number, down: number, turned: boolean): Art {
  const [right, below] = [Math.max(0, Math.round(across)), Math.max(0, Math.round(down))];
  const lines: [string, string][] = [];
  const rings = Math.max(1, Math.round(down + 0.3));
  for (let row = -below; row <= below; row++) {
    let [glyphs, roles] = ['', ''];
    for (let col = -right; col <= right; col++) {
      const [u, v] = [col / (across + 0.4), row / (down + 0.4)];
      const far = Math.hypot(u, v);
      const dice = speck(col, row);
      let [glyph, role] = [' ', ' '];
      if (task === 'cut') {
        const end = turned ? Math.abs(row) === below : Math.abs(col) === right;
        // Some stick out further than the others.
        if (!end || dice < 0.6) {
          glyph = end ? 'o' : turned ? '|' : '=';
          role = end ? 'l' : dice < 0.4 ? 'p' : dice < 0.7 ? 'l' : dice < 0.85 ? 'a' : 'd';
        }
      } else if (far <= 1) {
        if (task === 'pick') {
          glyph = far > 0.8 && dice < 0.3 ? '.' : 'o08O%'[Math.floor(dice * 5)]!;
          role = dice < 0.2 && far < 0.8 ? 'h' : u + v < -0.3 ? 'l' : u + v > 0.7 ? 'd' : 'p';
        } else {
          const ring = Math.min(rings - 1, Math.floor(far * rings));
          const outer = ring === rings - 1;
          glyph = far < 0.5 / rings ? '@' : outer && Math.abs(v) < 0.35 ? (u < 0 ? '(' : ')') : bow(u, v); // prettier-ignore
          if (!outer && ring % 2 === 0 && dice < 0.25) glyph = '"';
          const light = (u + v) / Math.SQRT2;
          role = outer ? (light < 0.1 ? 'l' : 'd') : (rings - ring) % 2 ? 'p' : 'a';
        }
      }
      [glyphs, roles] = [glyphs + glyph, roles + role];
    }
    lines.push([glyphs, roles]);
  }
  return lines;
}

/** Straw, ears or leaves that fly off the stack. */
export type Burst = { map: LngLat; since: number; seed: number; bits: number; seconds: number; paints: Paints; wind: Spot }; // prettier-ignore
export function scatter(
  { wide, tall, mark }: Pen,
  { seed, bits, seconds, paints, wind }: Burst,
  age: number,
) {
  if (age < 0 || age > seconds) return;
  for (let i = 0; i < bits; i++) {
    const own = (tag: number) => sample(seed, i, Dice.bit + tag);
    const lasts = seconds * (0.6 + 0.4 * own(20));
    if (age > lasts) continue;
    const way = 2 * Math.PI * ((i + own(21)) / bits);
    const [slow, fast] = BURST.speed;
    // Soon there is only the wind in it.
    const far = (slow + (fast - slow) * own(22)) * 0.55 * easeOut(age / lasts, 2.4);
    const blown = BURST.wind * age * age * 0.5;
    const [x, y] = [Math.cos(way) * far + wind[0] * blown, Math.sin(way) * far + wind[1] * blown];
    const glyph = BITS[Math.floor(own(23) * BITS.length + age * 7) % BITS.length]!;
    mark(glyph, x / wide, y / tall, faded(paints[+(own(24) < 0.35)]!, Math.floor((3 * age) / lasts))); // prettier-ignore
  }
}

/** When somebody was clicked, s, and how far behind their work they were then. */
export type Wave = { since: number; lag: number };
/** How far behind their work somebody is after they have waved, s: they make up for it bit by bit. */
export function lagOf(wave: Wave | undefined, time: number): number {
  if (!wave || time < wave.since) return wave?.lag ?? 0;
  const age = time - wave.since;
  const most = Math.min(WAVE.late, wave.lag + WAVE.seconds);
  if (age < WAVE.seconds) return Math.min(most, wave.lag + age);
  return most * (1 - smooth((age - WAVE.seconds) / WAVE.makesUp));
}
export const waves = (wave: Wave | undefined, time: number) =>
  !!wave && time >= wave.since && time < wave.since + WAVE.seconds;

export class Reapers implements Crew {
  readonly commutes = true;
  private plans = new Map<number, { order: Farm['order']; plan: Plan }>();
  private waved = new Map<number, Wave>();
  private bursts: Burst[] = [];
  private poked: LngLat | undefined;
  /** The stacks in view: where on the land, and how far a click may be from their middle, m. */
  private stacks: { at: Spot; near: number }[] = [];
  private ground: FieldScene['ground'] | undefined;
  private time = -Infinity;
  /** When something was last heard of them, s. */
  private heard = -Infinity;

  update(scene: FieldScene): Harvest {
    const { time, wide, ground, bounds } = scene;
    const gone = time - this.time;
    this.time = time;
    if (gone < 0 || gone > 60) this.clear();
    const [west, south, east, north] = bounds;
    const around = OUTSIDE / 110_000;
    const inView = ([lng, lat]: LngLat) =>
      lng > west - around && lng < east + around && lat > south - around && lat < north + around;
    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    const click = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    [this.stacks, this.ground] = [[], ground];
    let room = Math.round(MOST * scene.crowd);
    if (wide <= FAR.people)
      for (const farm of farmsWith(scene, 'reap', 'pick', 'cut')) {
        const plan = this.planOf(farm, farm.job as Task);
        const worked = scene.worked(farm);
        const spot = click && ofFarm(farm, click);
        room -= this.lying(scene, farm, plan, worked, room, inView, touches, spot);
        if (!scene.out(farm)) continue;
        this.people(scene, farm, plan, worked, inView, added, spot);
        if (gone > 0 && gone < CUES.gap) this.listen(scene, farm, plan, worked, gone, inView, cues);
      }
    this.bursts = this.bursts.filter(({ since, seconds }) => time - since < seconds);
    for (const burst of this.bursts)
      touches.push(touchOf(burst.seed, burst.map, 'over', (pen) => scatter(pen, burst, time - burst.since))); // prettier-ignore
    return {
      added,
      touches,
      cues,
      ...(this.bursts.length && { fastest: BURST.speed[1] }),
    };
  }

  /** The farms are made anew as more of the map comes in, but most are what they were. */
  planOf(farm: Farm, task: Task): Plan {
    const { plans } = this;
    const { key, order } = farm;
    const known = plans.get(key);
    if (known?.plan.task === task && known.order.length === order.length && known.order.every((plot, i) => plot === order[i])) return known.plan; // prettier-ignore
    if (plans.size > KEPT) plans.clear();
    const plan = planOf(farm, task);
    plans.set(key, { order, plan });
    return plan;
  }

  /** What lies on the ground, and the stack; returns how many sheaves that are. */
  private lying(
    scene: FieldScene,
    farm: Farm,
    plan: Plan,
    worked: number,
    room: number,
    inView: (at: LngLat) => boolean,
    touches: LiveTouch[],
    click: Spot | undefined,
  ): number {
    const { ground, wide, tall, time, wind } = scene;
    const { task, sheaves, stack, loads } = plan;
    const { seed, down: turned } = farm;
    const { paints } = STYLES[task];
    const now = roundAt(farm, task, worked);
    // The carrier may be a little behind, and then so is what they pick up.
    const theirs = now - lagOf(this.waved.get(drawSeedOf(seed, CARRIER)), time);
    const size = sizeOf(wide);
    const tied = sheafArts[Math.min(size, sheafArts.length - 1)]!;
    let count = 0;
    if (wide <= FAR.sheaves) {
      for (const [i, sheaf] of sheaves.entries()) {
        const { laid, taken, lies } = sheaf;
        if (now < laid || theirs >= taken) continue;
        const map = (sheaf.map ??= ground.mapIn(farm, sheaf.at));
        if (count >= room || !inView(map)) continue;
        count++;
        const draw = ({ art: draws }: Pen) => {
          if (task !== 'cut') return draws(tied[lies]!, 0, 0, paints);
          // Across the rows, which run along the farm.
          const long = Math.max(2, Math.round(CANE / (turned ? wide : tall)));
          const down = !turned;
          draws(art(`canes${long}/${+down}/${size}`, () => canes(long, down, size), true), 0, 0, paints); // prettier-ignore
        };
        touches.push(touchOf(drawSeedOf(seed, 100 + i), map, 'ground', draw));
      }
    }
    // On a map that leans a thresher eats its way through it (threshers.ts).
    const threshes = scene.leans && task === 'reap';
    const share = threshes ? threshedAt(plan, now).left : stackAt(plan, theirs);
    if (share <= 0.01 || wide > FAR.stack) return count;
    const map = ground.mapIn(farm, stack);
    if (!inView(map)) return count;
    const { radius } = STYLES[task].stack;
    const reach = Math.max(LEAST_STACK, radius * Math.sqrt(share));
    // Canes are all as long; there are only more of them.
    const [along, deep] = task === 'cut' ? [CANE * 0.7, Math.max(0.4, radius * 0.7 * share)] : [reach, reach]; // prettier-ignore
    const half = (at: number) => Math.round(at * 4) / 4;
    const [across, down] = turned ? [half(deep / wide), half(along / tall)] : [half(along / wide), half(deep / tall)]; // prettier-ignore
    const heap: Paints = task === 'pick' ? [paints[1]!, paints[1]!] : paints;
    const drawing = art(`stack-${task}${+turned}/${across}x${down}`, () => stackArt(task, across, down, turned)); // prettier-ignore
    // It stands up where the map leans, all but the canes: those lie flat.
    if (scene.leans && task !== 'cut')
      touches.push(...heaped(drawSeedOf(seed, 99), map, { radius: reach, high: STYLES[task].stack.high * Math.sqrt(share), key: task, paints: heap }, scene, (across, down) => stackArt(task, across, down, turned))); // prettier-ignore
    else
      touches.push(
        touchOf(drawSeedOf(seed, 99), map, 'ground', (pen) => pen.art(drawing, 0, 0, heap)),
      );

    const blows: Spot = [wind.dir[0] * wind.strength, wind.dir[1] * wind.strength];
    const burst = { map, paints: heap, wind: blows };
    const near = Math.max(reach + 0.4, 2 * wide);
    this.stacks.push({ at: inFarm(farm, stack), near });
    if (click && apart(click, stack) < near && !(threshes && atMachine(plan, click))) {
      const { bits, seconds } = BURST;
      this.bursts.push({ ...burst, since: time, seed: drawSeedOf(seed, Math.floor(time * 8)), bits, seconds }); // prettier-ignore
    }
    if (wide > FAR.straw || !scene.out(farm)) return count;
    // A little of it flies as each load comes down.
    for (const { t } of loads) {
      const age = theirs - t;
      if (age < 0 || age > BURST.soon) continue;
      const few: Burst = { ...burst, since: 0, seed: Math.round(t), bits: BURST.few, seconds: BURST.soon }; // prettier-ignore
      touches.push(touchOf(drawSeedOf(seed, 98), map, 'over', (pen) => scatter(pen, few, age)));
    }
    return count;
  }

  private people(
    scene: FieldScene,
    farm: Farm,
    plan: Plan,
    worked: number,
    inView: (at: LngLat) => boolean,
    added: VisibleAgent[],
    click: Spot | undefined,
  ) {
    const { time, wide, tall, ground } = scene;
    const { seed, down: turned } = farm;
    const { task } = plan;
    const { label, carries } = STYLES[task];
    const n = shownOf(plan, farm, scene);
    let row = plan.rows.get(n);
    if (!row) plan.rows.set(n, (row = rowOf(plan, n)));
    const { least, most, across, down } = GANG.behind;
    const reach = clamp(turned ? down * tall : across * wide, least, most);
    const trip = scene.trip(farm);
    const hands = [
      ...row.map((track, k) => handOf(farm, task, track, k, worked, time, this.waved)),
      handOf(farm, task, plan.carrier, CARRIER, worked, time, this.waved),
    ].map((hand): Hand => {
      if (!trip) return hand;
      const { pose, k } = hand;
      const walked = pose.walked + trip.walked + k * 0.4;
      return {
        ...hand,
        pose: { ...pose, ...onTrip(trip, pose.at, pose.way), does: 'walks', walked },
      };
    });
    const places = hands.map(({ k, pose: { at, back, does }, turn, stroke }) => {
      const own = k === CARRIER ? 0 : GANG.uneven * sample(seed, k, Dice.uneven);
      const goes = scene.leans && task === 'pick' && k !== CARRIER && does === 'works';
      const into =
        goes && sample(seed + k, turn, Dice.into) < GANG.into.share
          ? GANG.into.far * Math.sin(Math.PI * stroke) ** 2
          : 0;
      return plus(at, back, reach + own - into);
    });
    if (click) {
      const near = Math.max(WAVE.near, WAVE.characters * wide);
      const far = places.map((at) => apart(at, click));
      if (Math.min(...far) < near)
        hands.forEach(({ id, wave }, i) => {
          // Those who work beside whoever was clicked look up as well.
          if (far[i]! > WORK[task].lane + near || waves(wave, time)) return;
          this.waved.set(id, { since: time + far[i]! * WAVE.spreads, lag: lagOf(wave, time) });
        });
    }
    hands.forEach((hand, i) => {
      const { k, id, pose } = hand;
      const place = stand(ground, farm, places[i]!, pose.way);
      if (!inView([place.lng, place.lat])) return;
      const flap = walkFlap(pose.walked, GANG.stride);
      added.push({
        kind: 'person',
        ...place,
        flap,
        drawSeed: id,
        stays: true,
        fieldLabel: k === CARRIER ? carries : label,
        drawn: drawnOf(farm, task, hand, flap, time),
      });
    });
  }

  /** A sickle goes through the rice, or a bolo through the cane, now and then. */
  private listen(
    { ground, time, wide }: FieldScene,
    farm: Farm,
    { task, rows }: Plan,
    worked: number,
    gone: number,
    inView: (at: LngLat) => boolean,
    cues: WildCue[],
  ) {
    if (task === 'pick' || wide > FAR.stack || time - this.heard < CUES.hush) return;
    const row = [...rows.values()].at(-1) ?? [];
    for (const [k, track] of row.entries()) {
      const { turn } = STYLES[task];
      const at = worked / turn + sample(farm.seed, k, Dice.phase) - STEPS[0][0];
      const stroke = Math.floor(at);
      if (stroke === Math.floor(at - gone / turn)) continue;
      if (sample(farm.seed + k, stroke, Dice.cue) > CUES.chance) continue;
      const pose = track.at(roundAt(farm, task, worked));
      const id = drawSeedOf(farm.seed, k);
      const map = ground.mapIn(farm, pose.at);
      if (pose.does !== 'works' || this.waved.has(id) || !inView(map)) continue;
      this.heard = time;
      cues.push({ kind: 'sickle', id, lng: map[0], lat: map[1] });
      return;
    }
  }

  /** A stack: a click there makes the straw fly. */
  minds(at: LngLat): boolean {
    const land = this.ground?.meters(at);
    return !!land && this.stacks.some((stack) => apart(stack.at, land) < stack.near);
  }
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.stacks = [];
    this.waved.clear();
    this.bursts = [];
    this.poked = undefined;
    this.heard = -Infinity;
  }
}

/** Which of the farm's people the carrier is. */
const CARRIER = 20;
/** Somebody at a moment: which one, what they do, and for whoever cuts how far through a stroke they are. */
type Hand = {
  k: number;
  id: number;
  pose: ReturnType<Track['at']>;
  wave: Wave | undefined;
  waves: boolean;
  stroke: number;
  turn: number;
};
function handOf(
  farm: Farm,
  task: Task,
  track: Track,
  k: number,
  worked: number,
  time: number,
  waved: Map<number, Wave>,
): Hand {
  const id = drawSeedOf(farm.seed, k);
  const wave = waved.get(id);
  if (wave && time > wave.since + WAVE.seconds + WAVE.makesUp) waved.delete(id);
  const now = roundAt(farm, task, worked) - lagOf(wave, time);
  const { turn } = STYLES[task];
  const at = worked / turn + sample(farm.seed, k, Dice.phase);
  const stroke = at - Math.floor(at);
  let pose = track.at(now);
  if (pose.does === 'works') {
    // They stand while they cut, and then move up to the edge of the crop again.
    const { holds, eases } = STROKES;
    const late = stroke < holds ? stroke : holds * (1 - smooth((stroke - holds) / (1 - holds)));
    const share = smooth(Math.min(now - pose.since, pose.until - now) / eases);
    // Not back to where they came from, though.
    pose = { ...track.at(Math.max(pose.since, now - late * turn * share)), does: 'works' };
  }
  return { k, id, pose, wave, waves: waves(wave, time), stroke, turn: Math.floor(at) };
}

/** What somebody looks like, from the lowest to the top. */
function drawnOf(
  { seed }: Farm,
  task: Task,
  { k, pose, waves: hails, stroke, turn }: Hand,
  flap: number,
  time: number,
): Drawn[] {
  const { figure, tool, toolColor, accent, paints } = STYLES[task];
  const first = Math.floor(sample(seed, 0, Dice.shirt) * SHIRTS.length);
  // Nobody has the same as whoever is beside them.
  const shirt = SHIRTS[(first + k * 3) % SHIRTS.length]!;
  const colors = [shirt, TROUSERS, STRAW] as const;
  const { does, load } = pose;
  const one = (figure: Figure, step = 0): Drawn => ({ figure, step, colors });
  const over: Drawn[] = [];
  if (k === CARRIER) {
    if (task === 'pick')
      over.push({ figure: load ? REAPER.ears : REAPER.basket, colors: paints, bare: true });
    else if (load) {
      const carried = task === 'cut' ? REAPER.canes : load < 3 ? REAPER.armful : load < 6 ? REAPER.bundle : REAPER.load; // prettier-ignore
      over.push({ figure: carried, colors: paints, bare: true });
    }
  } else if (tool && (does === 'walks' || does === 'waits') && !hails)
    over.push({ figure: tool, colors: [toolColor], bare: true });
  if (hails) return [one(REAPER.stands, Math.floor(time / 0.4 + k) & 1 ? 9 : 8), ...over];
  if (does === 'works') {
    if (sample(seed + k, turn, Dice.breather) < STROKES.breathers && stroke < STROKES.holds)
      return [one(REAPER.stretches)];
    const step = STEPS.find(([until]) => stroke < until)?.[1] ?? 0;
    // They are side by side: the margin round one would wipe out the hands of the next.
    return [{ figure, step, colors: [shirt, accent, STRAW], bare: true }];
  }
  if (does === 'gathers') return [one(REAPER.gathers), ...over];
  if (does === 'sits') {
    const dice = sample(seed + k, Math.floor(time / 3.1 + k * 0.37), Dice.seat);
    return [one(REAPER.sits, dice < 0.6 ? 0 : dice < 0.75 ? 1 : dice < 0.9 ? 2 : 3)];
  }
  // They wait for each other, and look around.
  if (does === 'waits' || does === 'drops') {
    const dice = sample(seed + k, Math.floor(time / 2.3 + k * 0.37), Dice.seat);
    return [one(REAPER.stands, dice < 0.6 ? 0 : dice < 0.8 ? 1 : 2), ...over];
  }
  return [one(REAPER.walks, flap), ...over];
}

/** Something drawn in single characters that is there for as long as it is asked for. */
export const touchOf = (id: number, at: LngLat, layer: 'ground' | 'over', draw: (pen: Pen) => void): LiveTouch => ({ id, at, seconds: Infinity, age: 0, layer, draw, ...(layer === 'ground' && { under: true }) }); // prettier-ignore
