/**
 * A flock of ducks that flows over the stubble like one shape, with its herder behind it (SPEC.md §4
 * "Rice plots"). Their way is a loop through the farm's plots, and along it they are like water in a
 * ditch: as much ground to each wherever they are, so where the way is narrow, over a dike, the flock
 * draws out and hurries, and where it widens, where they feed, it gathers. All of that is a sum over
 * the farm's seed and its clock. Only how far the visitor has sent a duck off its place is kept.
 */
import type { Drawn, Figure } from '../../drawings/stamps';
import { BirdPose } from '../../life/birds';
import { drawSeedOf, sample } from '../../life/exhaust';
import { SHIRT_PAINTS, walkFlap } from '../../life/people';
import type { VisibleAgent } from '../../life/simulate';
import { between } from '../../touch/ink';
import type { LiveTouch, Pen } from '../../touch/touches';
import type { LngLat, WildCue } from '../../wildlife/scene';
import type { Farm } from '../farms';
import { DUCKS } from '../figures/ducks';
import { ofFarm, type Plot, type Spot } from '../land';
import { onTrip, type Trip } from '../commute';
import {
  Cast,
  farmsWith,
  HAIL,
  hailReach,
  stand,
  type Crew,
  type FieldScene,
  type Harvest,
} from '../scene';

const FLOCK = {
  size: [35, 60],
  /** The share of them that is out however few of a crowd are to be shown. */
  least: 0.55,
  /** So many flocks in view at most, all told, and from how much ground to a character, m, none. */
  most: 3,
  far: 2.7,
  /** How much ground each has, m², and how many times as long as it is wide. */
  room: 1.55,
  long: 1.5,
  /** Whoever the visitor sends closer to another than this, m, steps aside, at most so fast, m/s. */
  apart: 0.6,
  aside: 1.6,
  /** Of a view from farther off, a mark for so much of its ground, in characters. */
  marks: 0.75,
  /** The share of white ones, and of drakes, with their dark green heads. */
  white: 0.12,
  drakes: 0.35,
} as const;
/** The way: m, and m² of flock that go by in a second. */
const WAY = {
  /** How wide the flock is under way, where it feeds, and over a dike; and how soon that changes. */
  wide: 5,
  feeds: 4.2,
  dike: -1.7,
  soon: { feeds: 6.5, dike: 3.6 },
  /** How wide it takes its corners at most, and how far from the middle of a plot it goes by it. */
  corner: 15,
  strays: 7,
  /** How wide half of it is at most, as a share of the bend's own: or those inside would crowd. */
  bends: 0.33,
  /** Between two places it is worked out for, m, and then m² of flock. */
  step: 0.5,
  grain: 1.25,
  /** How fast they go, how long they take to get going and to stop, s, and how long they feed, s. */
  flow: 2.4,
  ease: 5,
  stay: [18, 50],
  /** So many seconds from the first to the last: who goes ahead leaves first, and stops first. */
  lag: 5,
} as const;
/**
 * How a duck goes about in the flock, m and s. Slow waves run through all of them, so neighbors drift
 * the same way and never through each other; and as it feeds it goes round its place by itself.
 */
const OWN = {
  drifts: [0.36, 0.32],
  /** How long such a wave is, and how long it takes to pass. */
  long: [10.5, 9],
  every: [21, 27],
  feeds: 0.07,
  round: [6, 11],
  /** How far it turns from side to side meanwhile, rad. */
  looks: 1.3,
  /** The whole flock winds a little, so far to the sides, every so many m, and s. */
  winds: 0.6,
  winding: 15,
  wound: 23,
  /** A step, and how far it rolls from one foot to the other. */
  stride: 0.2,
  waddle: 0.05,
  /** Seconds between two looks at what a duck does as it feeds, and how often it dips. */
  dip: [0.9, 1.7],
  dips: 0.62,
} as const;
/** Round the cursor, as water goes round a stone, m, but at least so many characters. */
const STONE = { least: 1.9, characters: 2.2, most: 4.5, long: 2.1, smooth: 0.3 } as const;
/** After a click: how far off it is heard, m, how fast they go, m/s, and for how long, s. */
const FRIGHT = {
  near: 9,
  fades: 9,
  speed: [5, 8.5],
  slows: 0.62,
  /** Until when their wings beat, s, and how often. */
  flaps: [0.7, 1.3],
  beats: 9,
  /** How long until they are quite at ease again. */
  calms: 7,
} as const;
/** How soon a duck is where it wants to be, s, how fast it goes there at most, m/s: scared, and calm. */
const BACK = { takes: [1.7, 0.36], most: [1.5, 3.4], turns: 0.16, hurries: 2.3 } as const;
/**
 * How fast a duck turns, rad/s. Which way it goes is taken from where it is so soon after, s, and with
 * less speed than this, m/s, it is more or less standing.
 */
const TURNS = 7,
  SOON = 0.4,
  STANDS = 0.05;
/** m: how far behind the last of them the herder walks, how far to the sides, and how long their step is. */
const HERDER = { behind: 3, sides: 1.5, every: 24, stride: 0.5, far: 5 } as const;
/** m and s: from the herder's hand, how long it is, how far it swings, rad, and the strip of cloth on it. */
const POLE = {
  hand: [0.35, 0.42],
  long: 4.7,
  /** How far from their middle the herder is drawn, in characters. */
  clear: [2, 1.2],
  swings: 0.62,
  every: 6.8,
  flutters: 2.5,
  /** Up to how much ground to a character, m, there is a pole, and a second character of the cloth. */
  far: 1.3,
  cloth: 0.7,
  bamboo: 0xe2d2a0,
  strip: 0xff6250,
} as const;
/**
 * What they stir up as they feed: by one in so many, from its bill, m, and how far it flies; and until
 * how much ground to a character, m. Straw, and drops where the ground is still wet.
 */
const SPECKS = {
  share: 3,
  bill: 0.45,
  flies: 0.45,
  far: 0.62,
  colors: [0xf6dc90, 0xa9d8ee],
} as const;

const LABELS = {
  duck: 'Duck of a herded flock (simulated)',
  feeds: 'Duck feeding in the stubble (simulated)',
  herder: 'Duck herder (simulated)',
} as const;
/** The body, the head and the bill: brown ones, drakes and white ones. */
const COLORS = {
  brown: [
    [0xb9814c, 0x9a6a40, 0xffa53c],
    [0xa8764a, 0x8f6440, 0xf59a3a],
    [0xc99a66, 0xa87850, 0xffa53c],
  ],
  drake: [0x9c8a74, 0x37b070, 0xffc84a],
  white: [0xf4f1e6, 0xfffdf4, 0xffa53c],
} as const;

const TAU = 2 * Math.PI;
/** A longer gap than this, s, is somewhere else in time. */
const AWAY = 1.5;
const smooth = (t: number) => {
  const at = Math.min(1, Math.max(0, t));
  return at * at * (3 - 2 * at);
};
const bump = (far: number, wide: number) => Math.exp(-((far / wide) ** 2));
/** What is around the place `at` in a round of numbers, up to `half` of them to both sides. */
const meanOf = (all: readonly number[], at: number, half: number) => {
  let sum = 0;
  for (let by = -half; by <= half; by++) sum += all[(at + by + all.length) % all.length]!;
  return sum / (2 * half + 1);
};
const round = (at: number, whole: number) => ((at % whole) + whole) % whole;

/** Where two plots touch. */
const touch = (a: Plot, b: Plot) => Math.abs(a.row - b.row) + Math.abs(a.col - b.col) === 1;
/** Through all the plots and back to the first, only ever into one next to it. */
export function tourOf(order: readonly Plot[]): Plot[] {
  const tour: Plot[] = [];
  order.forEach((from, i) => {
    const to = order[(i + 1) % order.length]!;
    const next = new Map<Plot, Plot>();
    const found = [to];
    for (const at of found)
      for (const plot of order)
        if (plot !== to && !next.has(plot) && touch(at, plot)) {
          next.set(plot, at);
          found.push(plot);
        }
    for (let at: Plot | undefined = from; at && at !== to; at = next.get(at)) tour.push(at);
  });
  return tour;
}

/** Numbers a place on the way: where it is, which way it goes, how wide it is, and how far along. */
const STRIDE = 6;
type Place = { x: number; y: number; tx: number; ty: number; wide: number; far: number };
/** From one place to feed to the next: m² of flock, and s since the start of the round. */
type Leg = { from: number; to: number; at: number; walks: number; stays: number };
export type Way = {
  places: Float64Array;
  /** The whole round, in m² of flock and in s. */
  whole: number;
  seconds: number;
  legs: readonly Leg[];
  /** How far along it the dikes are, and the places to feed, m, and how long it is. */
  dikes: readonly number[];
  feeds: readonly number[];
  length: number;
};
/** About `every` m, but a whole number of times to the round, so that nothing jumps as it closes. */
const evenly = ({ length }: Way, every: number) => length / Math.max(1, Math.round(length / every));

/** A closed way through these corners, a place every so many m, and which of the places are corners. */
function roundOff(corners: readonly Spot[]): { line: Spot[]; at: number[] } {
  const points: Spot[] = [];
  const middles: number[] = [];
  corners.forEach((corner, i) => {
    const [before, after] = [corners.at(i - 1)!, corners[(i + 1) % corners.length]!];
    const [ax, ay] = [corner[0] - before[0], corner[1] - before[1]],
      [bx, by] = [after[0] - corner[0], after[1] - corner[1]];
    const [a, b] = [Math.hypot(ax, ay), Math.hypot(bx, by)];
    const turn = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    const half = Math.tan(Math.abs(turn) / 2);
    // As wide a bend as there is room for up to half way to the next corners.
    const wide = Math.min(WAY.corner, Math.min(a, b) / 2 / (half || 1e-6));
    const [ux, uy] = [ax / a, ay / a];
    const side = Math.sign(turn);
    const from = [corner[0] - ux * wide * half, corner[1] - uy * wide * half] as const;
    const parts = 2 * Math.ceil((wide * Math.abs(turn)) / WAY.step / 2);
    middles.push(points.length + parts / 2);
    for (let part = 0; part <= parts; part++) {
      const angle = parts ? (Math.abs(turn) * part) / parts : 0;
      const [on, off] = [wide * Math.sin(angle), wide * (1 - Math.cos(angle)) * side];
      points.push([from[0] + ux * on - uy * off, from[1] + uy * on + ux * off]);
    }
  });
  const far = [0];
  points.forEach((at, i) => {
    const next = points[(i + 1) % points.length]!;
    far.push(far[i]! + Math.hypot(next[0] - at[0], next[1] - at[1]));
  });
  const around = far.at(-1)!;
  const steps = Math.round(around / WAY.step);
  let from = 0;
  const line = Array.from({ length: steps }, (_, i): Spot => {
    const here = (i / steps) * around;
    while (far[from + 1]! <= here) from++;
    const share = (here - far[from]!) / (far[from + 1]! - far[from]!);
    const [a, b] = [points[from]!, points[(from + 1) % points.length]!];
    return [between([a[0], b[0]], share), between([a[1], b[1]], share)];
  });
  const [xs, ys] = [0, 1].map((axis) => line.map((at) => at[axis]!));
  return {
    line: line.map((_, i) => [meanOf(xs!, i, 4), meanOf(ys!, i, 4)]),
    at: middles.map((middle) => Math.round((far[middle]! / around) * steps) % steps),
  };
}

/** The round of a farm's flock: over each dike at one place, and for a while in the plots between. */
export function wayOf({ seed, order }: Pick<Farm, 'seed' | 'order'>): Way {
  const tour = tourOf(order);
  if (sample(seed, 0, 141) < 0.5) tour.reverse();
  const count = tour.length;
  const passes = (a: Plot, b: Plot) =>
    tour.filter((plot, i) => {
      const next = tour[(i + 1) % count]!;
      return (plot === a && next === b) || (plot === b && next === a);
    }).length;
  // Where they go over each dike, and which way. Where they come back the same way, they keep to
  // the right.
  const gates = tour.map((from, i) => {
    const to = tour[(i + 1) % count]!;
    const heads: Spot = [to.col - from.col, to.row - from.row];
    const runs = heads[0] ? 1 : 0;
    const low = Math.max(from.at[runs], to.at[runs]),
      high = Math.min(from.at[runs] + from.size[runs], to.at[runs] + to.size[runs]);
    const right = runs ? heads[0] : -heads[1];
    const aside = passes(from, to) > 1 ? 0.24 * right : 0.24 * (sample(seed, i, 142) - 0.5);
    const at: [number, number] = [0, 0];
    at[runs] = between([low, high], 0.5 + aside);
    at[1 - runs] = Math.max(from.at[1 - runs]!, to.at[1 - runs]!);
    return { at, heads };
  });
  // The corners of the way, and which of them, or half way to the next, are where they feed.
  const corners: Spot[] = [];
  const meals: number[] = [];
  tour.forEach((plot, i) => {
    const [into, out] = [gates[(i + count - 1) % count]!, gates[i]!];
    const [ax, ay] = [into.heads[0] + out.heads[0], into.heads[1] + out.heads[1]];
    if (ax && ay) {
      meals.push(corners.length);
      corners.push(into.heads[0] ? [out.at[0], into.at[1]] : [into.at[0], out.at[1]]);
    } else if (ax || ay) {
      // Straight on, past the middle on one side or the other.
      const strays = (sample(seed, i, 143) - 0.5) * WAY.strays;
      const aside = into.heads[0] ? 1 : 0;
      const at: [number, number] = [0, 0];
      at[1 - aside] = plot.at[1 - aside]! + plot.size[1 - aside]! / 2;
      at[aside] = (into.at[aside] + out.at[aside]) / 2 + strays;
      meals.push(corners.length);
      corners.push(at);
    } else {
      // In and out by the same side: once round in there.
      const deep = plot.size[into.heads[0] ? 0 : 1] / 2 + 3;
      const far = ({ at, heads }: typeof into, by: number): Spot => [
        at[0] + heads[0] * by,
        at[1] + heads[1] * by,
      ];
      meals.push(corners.length + 0.5);
      corners.push(far(into, deep), far(out, -deep));
    }
  });
  const { line, at: turns } = roundOff(corners);
  const steps = line.length;
  const far = [0];
  line.forEach((at, i) => {
    const next = line[(i + 1) % steps]!;
    far.push(far[i]! + Math.hypot(next[0] - at[0], next[1] - at[1]));
  });
  const length = far[steps]!;
  const feeds = meals
    .map((corner) => {
      const [a, b] = [Math.floor(corner), Math.ceil(corner)].map((k) => turns[k]!);
      return far[Math.round((a! + b!) / 2)]!;
    })
    .sort((a, b) => a - b);
  const plotAt = ([x, y]: Spot) =>
    order.find(
      ({ at: [left, top], size }) =>
        x >= left && y >= top && x < left + size[0] && y < top + size[1],
    );
  const on = line.map(plotAt);
  const dikes = far.slice(0, steps).filter((_, i) => on[i] !== on[(i + 1) % steps]);

  // How wide it is all along, and so how much of the flock there is room for up to there.
  const off = (a: number, b: number) => Math.abs(round(a - b + length / 2, length) - length / 2);
  const heads = line.map((_, i) => {
    const [a, b] = [line[(i + steps - 2) % steps]!, line[(i + 2) % steps]!];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  });
  const roomy = line.map((_, i) => {
    const turn = heads[(i + 3) % steps]! - heads[(i + steps - 3) % steps]!;
    const bend = Math.abs(round(turn + Math.PI, TAU) - Math.PI) / (6 * WAY.step);
    const over = Math.max(...dikes.map((at) => bump(off(far[i]!, at), WAY.soon.dike)));
    const food = Math.max(...feeds.map((at) => bump(off(far[i]!, at), WAY.soon.feeds)));
    const wide = WAY.wide + over * WAY.dike + (1 - over) * food * WAY.feeds;
    return Math.min(wide, (2 * WAY.bends) / (bend + 1e-6));
  });
  const wides = roomy.map((_, i) => meanOf(roomy, i, 5));
  const flock = [0];
  wides.forEach((wide, i) =>
    flock.push(flock[i]! + ((wide + wides[(i + 1) % steps]!) / 2) * (far[i + 1]! - far[i]!)),
  );
  const whole = flock[steps]!;
  const grains = Math.ceil(whole / WAY.grain);
  const places = new Float64Array((grains + 1) * STRIDE);
  let at = 0;
  for (let i = 0; i <= grains; i++) {
    const here = (i / grains) * whole;
    while (at < steps - 1 && flock[at + 1]! < here) at++;
    const share = (here - flock[at]!) / (flock[at + 1]! - flock[at]!);
    const [a, b] = [line[at]!, line[(at + 1) % steps]!];
    // Which way it goes there, from the places round it.
    const [before, after] = [line[(at + steps - 1) % steps]!, line[(at + 2) % steps]!];
    const tx = between([b[0] - before[0], after[0] - a[0]], share),
      ty = between([b[1] - before[1], after[1] - a[1]], share);
    const long = Math.hypot(tx, ty) || 1;
    places.set(
      [
        between([a[0], b[0]], share),
        between([a[1], b[1]], share),
        tx / long,
        ty / long,
        between([wides[at]!, wides[(at + 1) % steps]!], share),
        between([far[at]!, far[at + 1]!], share),
      ],
      i * STRIDE,
    );
  }

  let seconds = 0;
  const stops = feeds.map((place) => flock[far.indexOf(place)]!);
  const legs = stops.map((from, i): Leg => {
    const to = i + 1 < stops.length ? stops[i + 1]! : stops[0]! + whole;
    const walks = (to - from) / WAY.flow + WAY.ease;
    const stays = between(WAY.stay, sample(seed, i, 146));
    const leg = { from, to, at: seconds, walks, stays };
    seconds += walks + stays;
    return leg;
  });
  return { places, whole, seconds, legs, dikes, feeds, length };
}

/** What is there of the way, `flock` m² into the round. */
export function placeOf({ places, whole }: Way, flock: number, to: Place): Place {
  const last = places.length / STRIDE - 1;
  const at = (round(flock, whole) / whole) * last;
  const i = Math.min(last - 1, Math.floor(at)) * STRIDE;
  const share = at - i / STRIDE;
  const here = (part: number) =>
    places[i + part]! + (places[i + STRIDE + part]! - places[i + part]!) * share;
  to.x = here(0);
  to.y = here(1);
  to.tx = here(2);
  to.ty = here(3);
  to.wide = here(4);
  to.far = here(5);
  return to;
}

/** How far the middle of the flock is, in m² of it, and how much they are feeding, 0-1. */
export function flowAt({ legs, seconds }: Way, time: number): [flock: number, feeds: number] {
  const at = round(time, seconds);
  let i = legs.length - 1;
  while (i > 0 && legs[i]!.at > at) i--;
  const { from, to, at: starts, walks, stays } = legs[i]!;
  const { flow, ease } = WAY;
  const t = at - starts;
  if (t >= walks) return [to, smooth((t - walks) / 3) * smooth((walks + stays - t) / 3)];
  const left = walks - t;
  if (t < ease && t < walks / 2) return [from + (flow * t * t) / (2 * ease), 0];
  return [left < ease ? to - (flow * left * left) / (2 * ease) : from + flow * (t - ease / 2), 0];
}

/** One of the flock: what is its own, always the same. */
type Duck = {
  drawSeed: number;
  /** Its place in the flock under way: m ahead of its middle, and to its sides, -1 to 1. */
  ahead: number;
  side: number;
  /** How much later than its middle it does what the flock does, s. */
  lag: number;
  /** Where the waves through the flock are when they reach it, rad. */
  drifts: Spot;
  /** How fast it goes round its place as it feeds, and which way, rad/s, and from where, rad. */
  turns: number;
  from: number;
  /** Seconds between two looks at whether it dips its head, and whether the ground is wet there. */
  dips: number;
  wet: boolean;
  /** Which foot it starts with, 0-1. */
  foot: number;
  colors: readonly [number, number, number];
};
/** What the visitor did to it: how far off its place it is, m, how fast it goes, and since when. */
type Astray = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** To which side of the cursor it goes. */
  sx: number;
  sy: number;
  /** Until when it flaps, and since when it has been calming down. */
  flaps: number;
  scared: number;
  /** How far all that has taken it, m, and which way it is drawn. */
  walked: number;
  way: number;
};

/** The ducks of a farm: spread out evenly, and however few of the first of them there are, too. */
function ducksOf(seed: number): Duck[] {
  const count = Math.round(between(FLOCK.size, sample(seed, 0, 150)));
  // Rounded in front and drawn out behind.
  const reach = lengthOf(count) / 2;
  const broad = (q: number) => Math.sqrt(Math.max(0, 1 - q * q)) * (1 + 0.15 * q);
  const places: [number, number][] = [];
  let dice = 0;
  for (let i = 0; i < count; i++) {
    let best: [number, number] = [0, 0],
      far = -1;
    for (let tries = 0; tries < 14;) {
      const q = 2 * sample(seed, dice, 151) - 1,
        side = 2 * sample(seed, dice++, 152) - 1;
      if (Math.abs(side) > broad(q)) continue;
      tries++;
      const at: [number, number] = [q * reach, (side * WAY.wide) / 2];
      const near = places.reduce((least, to) => Math.min(least, gapOf(at, to)), Infinity);
      if (near > far) [best, far] = [at, near];
    }
    places.push(best);
  }
  // Room for each: they push each other off until all have it, and stay in the shape.
  const wants = Math.sqrt((FLOCK.room / FLOCK.long) * 1.1);
  for (let pass = 0; pass < 60; pass++) {
    for (let i = 0; i < count; i++)
      for (let j = 0; j < i; j++) {
        const [a, b] = [places[i]!, places[j]!];
        const gap = gapOf(a, b) || 1e-6;
        if (gap >= wants) continue;
        const by = (0.3 * (wants - gap)) / gap;
        for (const axis of [0, 1] as const) {
          const push = (a[axis] - b[axis]) * by;
          a[axis] += push;
          b[axis] -= push;
        }
      }
    for (const at of places) {
      const [q, side] = [at[0] / reach, (2 * at[1]) / WAY.wide];
      const out = Math.hypot(q, side / (1 + 0.15 * q));
      if (out > 1.04) for (const axis of [0, 1] as const) at[axis] *= 1.04 / out;
    }
  }
  return places.map(([ahead, aside], i) => {
    const own = (tag: number) => sample(seed, i, tag);
    const look = own(153);
    return {
      drawSeed: drawSeedOf(seed, i + 1),
      ahead,
      side: (2 * aside) / WAY.wide,
      lag: ((-ahead / reach) * WAY.lag) / 2,
      drifts: [
        TAU * (aside / OWN.long[0] + (0.4 * ahead) / OWN.long[1] + sample(seed, 0, 154)),
        TAU * (ahead / OWN.long[1] - (0.4 * aside) / OWN.long[0] + sample(seed, 0, 155)),
      ],
      turns: (TAU / between(OWN.round, own(160))) * (own(161) < 0.5 ? 1 : -1),
      from: TAU * own(156),
      dips: between(OWN.dip, own(162)),
      wet: own(165) < 0.4,
      foot: own(172),
      colors:
        look < FLOCK.white
          ? COLORS.white
          : look < FLOCK.white + FLOCK.drakes
            ? COLORS.drake
            : COLORS.brown[Math.floor(own(163) * COLORS.brown.length)]!,
    };
  });
}
/** How long a flock of so many is under way, m. */
const lengthOf = (count: number) => (count * FLOCK.room) / (WAY.wide * (Math.PI / 4));
/** How close two of them are, m: ahead and behind they need more room than beside each other. */
const gapOf = (a: Spot, b: Spot) => Math.hypot((a[0] - b[0]) / FLOCK.long, a[1] - b[1]);

type Flock = {
  farm: Farm;
  /** Which plots it goes through: with more of the map in, there may be others. */
  key: string;
  way: Way;
  /** How far into its round it was when the clock started, s. */
  since: number;
  ducks: readonly Duck[];
  astray: Astray[];
  /** The clock of the last frame, s, and where the cursor was in it, m, and how fast it went, m/s. */
  clock: number;
  cursor: Spot | undefined;
  goes: [number, number];
  /** When the herder was last clicked, by the clock. */
  waved: number;
};
/** One that is in its place, with nobody near who disturbs it. */
const calm = (): Astray => ({
  ...{ x: 0, y: 0, vx: 0, vy: 0, sx: 0, sy: 0 },
  ...{ flaps: -Infinity, scared: -Infinity, walked: 0, way: NaN },
});
const keyOf = ({ order }: Farm) => order.map(({ row, col }) => 3 * row + col).join('');
function flockOf(farm: Farm): Flock {
  const way = wayOf(farm);
  const ducks = ducksOf(farm.seed);
  const since = sample(farm.seed, 0, 140) * way.seconds;
  const astray = ducks.map(calm);
  const none = { clock: NaN, cursor: undefined, waved: -Infinity };
  return { farm, key: keyOf(farm), way, since, ducks, astray, goes: [0, 0], ...none };
}

/** Where a duck is unless the visitor sends it off, m, and which way the flock goes there, m/s. */
type Now = { x: number; y: number; gx: number; gy: number; feeds: number; steps: number };
const place: Place = { x: 0, y: 0, tx: 0, ty: 0, wide: 0, far: 0 };
function nowOf({ way, since }: Flock, duck: Duck, time: number): Now {
  const { drifts, side, lag, ahead, foot } = duck;
  const wave = (axis: 0 | 1) =>
    OWN.drifts[axis] * Math.sin((TAU * time) / OWN.every[axis] + drifts[axis]);
  const [flock, feeds] = flowAt(way, time + since - lag);
  placeOf(way, flock + (ahead + wave(0)) * WAY.wide, place);
  const { x, y, tx, ty, wide, far } = place;
  const winds = Math.sin(TAU * (far / evenly(way, OWN.winding) - time / OWN.wound));
  const steps = (2 * far) / evenly(way, 2 * OWN.stride) + foot;
  const aside = (side * wide) / 2 + winds * OWN.winds + wave(1);
  const [turn, reach] = [duck.turns * time + duck.from, feeds * OWN.feeds];
  return {
    x: x - ty * aside + reach * Math.cos(turn),
    y: y + tx * aside + reach * Math.sin(turn),
    ...{ gx: tx, gy: ty, feeds, steps },
  };
}

/** Whether something of a flock may be in the view. */
function inView(
  { bounds, ground, worked }: FieldScene,
  { farm, way, since, ducks }: Flock,
  trip: Trip | undefined,
) {
  const { x, y } = placeOf(way, flowAt(way, worked(farm) + since)[0], place);
  const { at } = onTrip(trip, [x, y], [1, 0]);
  return within(bounds, ground.mapIn(farm, at), lengthOf(ducks.length) + HERDER.behind);
}
/** Whether a place is in the bounds or no more than `by` m out of them. */
const within = (
  [west, south, east, north]: FieldScene['bounds'],
  [lng, lat]: LngLat,
  by: number,
) => {
  const off = by / 110_000;
  return lng > west - off && lng < east + off && lat > south - off && lat < north + off;
};

export class Ducks implements Crew {
  readonly commutes = true;
  private cast = new Cast();
  private flocks = new Map<number, Flock>();
  private pokes: LngLat[] = [];
  private quacked = -Infinity;

  update(scene: FieldScene): Harvest {
    const { pokes } = this;
    this.pokes = [];
    const added: VisibleAgent[] = [],
      touches: LiveTouch[] = [],
      cues: WildCue[] = [];
    const kept = new Set<number>();
    let fastest = 0;
    if (scene.wide <= HERDER.far && scene.harvest?.ducks) {
      const farms = farmsWith(scene, 'herd').filter(scene.out);
      for (const farm of this.cast.pick(scene, farms, FLOCK.most * scene.crowd)) {
        kept.add(farm.key);
        let flock = this.flocks.get(farm.key);
        if (flock?.farm !== farm) {
          if (flock?.key === keyOf(farm)) flock.farm = farm;
          else this.flocks.set(farm.key, (flock = flockOf(farm)));
        }
        const trip = scene.trip(farm);
        if (!inView(scene, flock, trip)) continue;
        // The pole is over the ducks.
        const [person, ...pole] = herder(scene, flock, pokes, trip);
        if (person) added.push(person);
        if (scene.wide > FLOCK.far) continue;
        const now = flock.ducks.map((duck) => nowOf(flock, duck, scene.worked(farm)));
        fastest = Math.max(fastest, this.disturb(scene, flock, now, pokes, cues));
        show(scene, flock, now, trip, added, touches);
        added.push(...pole);
      }
    }
    for (const key of this.flocks.keys()) if (!kept.has(key)) this.flocks.delete(key);
    return { added, touches, cues, ...(fastest > BACK.most[0] && { fastest }) };
  }

  /** Moves whoever the visitor sent off its place, or sends it now, and says how fast they go, m/s. */
  private disturb(
    scene: FieldScene,
    flock: Flock,
    now: Now[],
    pokes: readonly LngLat[],
    cues: WildCue[],
  ): number {
    const { clock, ground, wide, pointer } = scene;
    const { farm, ducks } = flock;
    const gone = clock - flock.clock;
    flock.clock = clock;
    if (!(gone >= 0 && gone < AWAY)) {
      flock.astray = ducks.map(calm);
      flock.cursor = undefined;
    }
    const { astray } = flock;
    const seconds = gone > 0 && gone < AWAY ? gone : 0;
    for (const poke of pokes) {
      const at = ofFarm(farm, ground.meters(poke));
      const who = frighten(flock, now, at, clock);
      if (!who || clock - this.quacked < 1) continue;
      this.quacked = clock;
      const [lng, lat] = poke;
      cues.push({ kind: 'quacks', id: who.drawSeed, lng, lat });
    }

    const cursor = pointer && ofFarm(farm, pointer);
    if (!cursor || !flock.cursor) flock.goes = [0, 0];
    else if (seconds) {
      const share = 1 - Math.exp(-seconds / STONE.smooth);
      for (const axis of [0, 1] as const)
        flock.goes[axis] +=
          ((cursor[axis] - flock.cursor[axis]) / seconds - flock.goes[axis]) * share;
    }
    flock.cursor = cursor;

    let fastest = 0;
    const steps = Math.ceil(seconds / 0.04);
    astray.forEach((off, i) => {
      const [duck, at] = [ducks[i]!, now[i]!];
      const [wantX, wantY] = cursor ? asideOf(off, at, cursor, flock.goes, wide) : [0, 0];
      const ease = smooth((clock - off.scared) / FRIGHT.calms);
      const [takes, most] = [between(BACK.takes, ease), between(BACK.most, ease)];
      // One that nobody disturbs is in its place already.
      const moves = wantX || wantY || off.x || off.y || off.vx || off.vy;
      for (let step = 0; moves && step < steps; step++) {
        const dt = seconds / steps;
        if (clock < off.flaps) {
          const left = Math.exp(-dt / FRIGHT.slows);
          off.vx *= left;
          off.vy *= left;
        } else {
          let [vx, vy] = [(wantX - off.x) / takes, (wantY - off.y) / takes];
          const over = Math.hypot(vx, vy) / most;
          if (over > 1) [vx, vy] = [vx / over, vy / over];
          const share = 1 - Math.exp(-dt / BACK.turns);
          off.vx += (vx - off.vx) * share;
          off.vy += (vy - off.vy) * share;
        }
        off.x += off.vx * dt;
        off.y += off.vy * dt;
      }
      // It heads the way it goes; one that hardly moves looks where the flock goes.
      const soon = nowOf(flock, duck, scene.worked(farm) + SOON);
      const looks = duck.turns * scene.worked(farm) + duck.from;
      const way =
        at.feeds * OWN.looks * Math.sin(looks) * (1 - Math.min(1, Math.hypot(off.vx, off.vy))) +
        Math.atan2(
          (soon.y - at.y) / SOON + off.vy + STANDS * at.gy,
          (soon.x - at.x) / SOON + off.vx + STANDS * at.gx,
        );
      const turn = round(way - off.way + Math.PI, TAU) - Math.PI;
      const quick = seconds ? TURNS * seconds : Infinity;
      off.way = Number.isNaN(off.way) ? way : off.way + Math.min(quick, Math.max(-quick, turn));
      const speed = Math.hypot(off.vx, off.vy);
      off.walked += speed * seconds;
      fastest = Math.max(fastest, speed);
      // Back in its place, it is as if nobody had been there.
      if (!wantX && !wantY && speed < 0.01 && Math.hypot(off.x, off.y) < 0.01)
        Object.assign(off, calm(), { way: off.way });
      at.x += off.x;
      at.y += off.y;
    });
    if (seconds) makeRoom(astray, now, FLOCK.aside * seconds);
    return fastest;
  }

  /** The visitor clicked there. */
  poke(at: LngLat) {
    this.pokes.push(at);
  }
  clear() {
    this.cast.clear();
    this.flocks.clear();
    this.pokes = [];
    this.quacked = -Infinity;
  }
}

/**
 * Nobody stands on anybody: where the visitor has sent one too close to another both step aside, no
 * more than `most` m at a time. Those in their places have room as it is.
 */
function makeRoom(astray: readonly Astray[], now: readonly Now[], most: number) {
  const { apart } = FLOCK;
  const off = astray.map(({ x, y }) => Math.min(1, Math.hypot(x, y) / apart));
  for (let i = 1; i < now.length; i++)
    for (let j = 0; j < i; j++) {
      const stray = Math.max(off[i]!, off[j]!);
      if (!stray) continue;
      const [a, b] = [now[i]!, now[j]!];
      const [dx, dy] = [a.x - b.x, a.y - b.y];
      const gap = Math.hypot(dx, dy);
      if (gap >= apart || !gap) continue;
      const by = Math.min(most * stray, (apart - gap) / 2) / gap;
      for (const spot of [a, astray[i]!]) {
        spot.x += dx * by;
        spot.y += dy * by;
      }
      for (const spot of [b, astray[j]!]) {
        spot.x -= dx * by;
        spot.y -= dy * by;
      }
    }
}

/** All of them burst away from `at`, those closest to it the fastest; returns the closest, if any hears it. */
function frighten({ ducks, astray }: Flock, now: readonly Now[], [x, y]: Spot, clock: number) {
  const away = now.map((at, i) => [at.x + astray[i]!.x - x, at.y + astray[i]!.y - y] as const);
  const fars = away.map(([dx, dy]) => Math.hypot(dx, dy));
  const nearest = Math.min(...fars);
  if (!(nearest < FRIGHT.near)) return undefined;
  ducks.forEach(({ drawSeed }, i) => {
    const dice = (tag: number) => sample(drawSeed, Math.floor(clock * 10), tag);
    const power = Math.exp(-fars[i]! / FRIGHT.fades);
    const way = Math.atan2(away[i]![1], away[i]![0]) + (dice(166) - 0.5) * 0.9;
    const speed = between(FRIGHT.speed, dice(167)) * power;
    Object.assign(astray[i]!, {
      ...{ vx: Math.cos(way) * speed, vy: Math.sin(way) * speed, sx: 0, sy: 0 },
      ...{ flaps: clock + between(FRIGHT.flaps, dice(168)) * (0.4 + 0.6 * power), scared: clock },
    });
  });
  return ducks[fars.indexOf(nearest)];
}

/**
 * How far off its place, m, a duck goes round the cursor, which is as a stone to them: it stays on the
 * side it comes by, and those further out make room as well. `goes` is how fast the cursor moves.
 */
function asideOf(
  off: Astray,
  { x, y, gx, gy }: Now,
  cursor: Spot,
  goes: Spot,
  wide: number,
): [number, number] {
  const reach = Math.min(STONE.most, Math.max(STONE.least, STONE.characters * wide));
  // Which way they pass it: as the flock goes, less as the cursor does. Forth or back is the same.
  const pace = WAY.flow / WAY.wide;
  let [ax, ay] = [gx * pace - goes[0], gy * pace - goes[1]];
  if (ax * gx + ay * gy < 0) [ax, ay] = [-ax, -ay];
  ax += 0.1 * gx;
  ay += 0.1 * gy;
  const long = Math.hypot(ax, ay) || 1;
  [ax, ay] = [ax / long, ay / long];
  const [dx, dy] = [x - cursor[0], y - cursor[1]];
  const past = (dx * ax + dy * ay) / (reach * STONE.long),
    out = dy * ax - dx * ay;
  const half = reach * (1 - past * past);
  if (half <= 0) {
    off.sx = off.sy = 0;
    return [0, 0];
  }
  const before = off.sy * ax - off.sx * ay;
  const side = before && Math.abs(out) < half / 2 ? Math.sign(before) : out < 0 ? -1 : 1;
  [off.sx, off.sy] = [-ay * side, ax * side];
  const from = out * side;
  const by = (from > 0 ? Math.hypot(from, half) : half) - from;
  return [off.sx * by, off.sy * by];
}

/** Puts the ducks in the frame. */
function show(
  { ground, clock, worked, wide, tall, crowd, bounds }: FieldScene,
  flock: Flock,
  now: readonly Now[],
  trip: Trip | undefined,
  added: VisibleAgent[],
  touches: LiveTouch[],
) {
  const { farm, ducks, astray } = flock;
  const time = worked(farm);
  // From farther off a mark stands for a few of them, always the same ones: the first are spread over
  // all of the flock, so it keeps its shape.
  const share = FLOCK.least + (1 - FLOCK.least) * Math.min(1, crowd);
  const marks = (ducks.length * FLOCK.room) / (wide * tall * FLOCK.marks);
  const few = Math.ceil(Math.min(ducks.length * share, Math.max(9, marks)));
  for (let i = 0; i < few; i++) {
    const [duck, off, { x, y, feeds, steps: walked }] = [ducks[i]!, astray[i]!, now[i]!];
    const steps = walked + (off.walked + (trip?.walked ?? 0)) / OWN.stride;
    const goes = onTrip(trip, [x, y], [Math.cos(off.way), Math.sin(off.way)]);
    const [u, v] = goes.way;
    // From one foot to the other it rolls.
    const rolls = Math.sin(Math.PI * steps) * OWN.waddle;
    const at = stand(ground, farm, [goes.at[0] - v * rolls, goes.at[1] + u * rolls], [u, v]);
    if (!within(bounds, [at.lng, at.lat], 3)) continue;
    const flees = clock < off.flaps || Math.hypot(off.vx, off.vy) > BACK.hurries;
    const beat = time / duck.dips + duck.foot;
    const dips =
      !flees && !trip && feeds > 0.6 && sample(duck.drawSeed, Math.floor(beat), 164) < OWN.dips;
    const [figure, step] = flees
      ? [DUCKS['duck-flaps'], clock * FRIGHT.beats + i / 3]
      : dips
        ? [DUCKS['duck-dips'], 2 * beat]
        : [DUCKS['duck-walks'], steps];
    added.push({
      kind: 'bird',
      ...at,
      flap: Math.floor(steps) & 1,
      drawSeed: duck.drawSeed,
      fieldLabel: feeds > 0.6 ? LABELS.feeds : LABELS.duck,
      bird: { species: 'duck', pose: BirdPose.perched, afoot: true },
      drawn: [{ figure, step: Math.floor(step) & 1, colors: duck.colors, bare: true }],
    });
    if (dips && wide <= SPECKS.far && i % SPECKS.share === 0)
      touches.push(speck(duck, ground.mapIn(farm, [x + u * SPECKS.bill, y + v * SPECKS.bill]), beat % 1)); // prettier-ignore
  }
}

/** A drop or a bit of straw that flies up where one dips its bill; `age` 0-1. */
function speck({ drawSeed, wet }: Duck, at: [number, number], age: number): LiveTouch {
  const color = SPECKS.colors[wet ? 1 : 0];
  const draw = ({ wide, tall, mark }: Pen) => {
    if (age > 0.7) return;
    for (const side of [-1, 1]) {
      const way = TAU * sample(drawSeed, side, 169);
      const far = SPECKS.flies * (0.3 + age);
      mark(age < 0.35 ? "'" : '.', (Math.cos(way) * far) / wide, (Math.sin(way) * far) / tall, color); // prettier-ignore
    }
  };
  return { id: drawSeed, at, seconds: Infinity, age: 0, layer: 'ground', draw };
}

/** Behind the last of them their herder walks, with a long pole over them. */
function herder(
  scene: FieldScene,
  flock: Flock,
  pokes: readonly LngLat[],
  trip: Trip | undefined,
): VisibleAgent[] {
  const { ground, wide, worked, bounds, clock } = scene;
  const { farm, way, since, ducks } = flock;
  const { seed } = farm;
  const time = worked(farm);
  const [middle, feeds] = flowAt(way, time + since - WAY.lag / 2);
  const last = middle - (lengthOf(ducks.length) / 2) * WAY.wide;
  const { x: tailX, y: tailY, wide: broad } = placeOf(way, last, place);
  const { x, y, tx, ty, far } = placeOf(way, last - HERDER.behind * broad, place);
  // On the way the herder keeps now to one side of them and now to the other.
  const aside = HERDER.sides * Math.sin((TAU * far) / evenly(way, HERDER.every));
  const work: Spot = [x - ty * aside, y + tx * aside];
  const { at, way: looks } = onTrip(trip, work, [tailX - work[0], tailY - work[1]]);
  const spot = stand(ground, farm, at, looks);
  if (!within(bounds, [spot.lng, spot.lat], POLE.long + 2)) return [];
  const reach = hailReach(wide);
  const near = (poke: LngLat) => {
    const [px, py] = ofFarm(farm, ground.meters(poke));
    return Math.hypot(px - at[0], py - at[1]) < reach;
  };
  if (pokes.some(near)) flock.waved = clock;
  const waves = clock - flock.waved < HAIL.seconds;
  const drawSeed = drawSeedOf(seed, 0);
  const flap = trip
    ? walkFlap(far + trip.walked, HERDER.stride)
    : feeds
      ? 0
      : walkFlap(far, evenly(way, 2 * HERDER.stride) / 2);
  const paint = SHIRT_PAINTS[Math.floor(sample(seed, 0, 170) * SHIRT_PAINTS.length)]!;
  const person: VisibleAgent = {
    kind: 'person',
    ...spot,
    flap,
    people: [
      {
        figure: 'adult',
        kind: 'farmer',
        paint,
        lateral: 0,
        back: 0,
        flap,
        ...(waves && { pose: 'hail' }),
      },
    ],
    drawSeed,
    fieldLabel: LABELS.herder,
    stays: true,
  };
  return wide > POLE.far ? [person] : [person, poleOf(scene, spot, drawSeed, time)];
}

/** One character of the pole, or of the cloth on it. */
const markOf = (glyph: string): Figure => ({ key: `fields:pole${glyph}`, sizes: [[[[glyph, 'p']]]] }); // prettier-ignore
const MARKS = Object.fromEntries([..."'-.|/\\~"].map((glyph) => [glyph, markOf(glyph)]));
/**
 * The herder's pole, a line of single characters from the hand on, whichever way it points. It is over
 * the ducks, and they are drawn after all people: so it comes after them, as one more on foot.
 */
function poleOf(
  { ground, wide, tall }: FieldScene,
  { lng, lat, ahead }: ReturnType<typeof stand>,
  drawSeed: number,
  time: number,
): VisibleAgent {
  const [here, there] = [ground.meters([lng, lat]), ground.meters(ahead!)];
  const [u, v] = [there[0] - here[0], there[1] - here[1]];
  const swing = (TAU * time) / POLE.every + TAU * sample(drawSeed, 0, 171);
  const turn = Math.atan2(v, u) + POLE.swings * Math.sin(swing);
  const [east, south] = [Math.cos(turn), Math.sin(turn)];
  const drawn: Drawn[] = [];
  /** A character so many of them off the hand, unless the herder is there. */
  const mark = (glyph: string, col: number, row: number, color: number) => {
    const [x, y] = [col * wide, row * tall];
    const [front, right] = [POLE.hand[0] + x * u + y * v, POLE.hand[1] - x * v + y * u];
    const [cols, rows] = [(front * u - right * v) / wide, (front * v + right * u) / tall];
    if (Math.abs(cols) < POLE.clear[0] && Math.abs(rows) < POLE.clear[1]) return;
    drawn.push({ figure: MARKS[glyph]!, colors: [color], at: [front, right], bare: true });
  };
  const [dx, dy] = [(east * POLE.long) / wide, (south * POLE.long) / tall];
  const [ax, ay] = [Math.abs(dx), Math.abs(dy)];
  const steps = Math.max(2, Math.round(Math.max(ax, ay)));
  for (let i = 0; i <= steps; i++) {
    const [x, y] = [(dx * i) / steps, (dy * i) / steps];
    const [col, row] = [Math.round(x), Math.round(y)];
    // One that lies nearly flat goes down through a character bit by bit.
    const flat = y - row < -0.17 ? "'" : y - row > 0.17 ? '.' : '-';
    const steep = ax < ay * 0.4 ? '|' : dx * dy < 0 ? '/' : '\\';
    mark(ax > ay ? flat : steep, col, row, POLE.bamboo);
  }
  // The cloth hangs back from the way the pole swings, and flutters.
  const drags = turn - 0.9 * Math.cos(swing);
  const [x, y] = [Math.round(dx), Math.round(dy)];
  const flies = Math.floor(time * POLE.flutters) & 1;
  mark('~', x, y, POLE.strip);
  if (wide < POLE.cloth) {
    const [col, row] = [Math.round(1.2 * Math.cos(drags)), Math.round(0.8 * Math.sin(drags))];
    mark(flies ? '~' : '-', x + col, y + row, POLE.strip);
  }
  const bird = { species: 'duck', pose: BirdPose.perched, afoot: true } as const;
  return { kind: 'bird', lng, lat, ahead: ahead!, flap: 0, drawSeed: drawSeedOf(drawSeed, 0), fieldLabel: LABELS.herder, bird, drawn }; // prettier-ignore
}
