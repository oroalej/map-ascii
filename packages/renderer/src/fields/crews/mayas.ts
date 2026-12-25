/**
 * Maya birds on the ripe rice and round its scarecrow, and on what the reapers leave (SPEC.md §4
 * "Rice plots"). A flock feeds in a loose patch, gets up now and then by the shared time, wheels over
 * the field and comes down on another plot: every visitor finds the same birds at the same place. The
 * cursor scares them. Whoever is next to it goes first, and the alarm runs through the flock from
 * there; from then on they are the visitor's own, until the clock sends them on.
 *
 * In the air they are one body: it alone looks for its way, and each bird has a place of its own in
 * it, a little beside and behind, so a turn runs through all of them. Everything is in meters along a
 * farm and across it (land.ts), and moves in steps of the same length from the same moments on,
 * whatever the frames do.
 */
import { BirdPose } from '../../life/birds';
import { drawSeedOf, sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import type { Drawn } from '../../drawings/stamps';
import { between } from '../../touch/ink';
import type { LngLat } from '../../wildlife/scene';
import { cornerOf, isToil, shiftOf, WORK, type Farm } from '../farms';
import { FIGURES } from '../figures/mayas';
import { laneAt, lanesOf } from '../fronts';
import { LAND, ofFarm, uncrossed, type Plot, type Spot } from '../land';
import { farmsWith, stand, type Crew, type FieldScene, type Harvest } from '../scene';

const FLOCK = {
  /** How many there are on ripe rice, and after the harvest; and in view at most. */
  guard: [25, 40],
  glean: [8, 18],
  most: 80,
  /**
   * Where a character covers more ground than this, m, there is nothing left of them, nor of the
   * scarecrow; from here on some of them are left out, or they would be one blot.
   */
  far: 2.5,
  full: 1,
  /** In harder rain than this, 0-1, they leave, and below that they are back. */
  rain: [0.55, 0.35],
} as const;
/** How far a patch reaches from its middle, m along and across, and how far it keeps from a dike. */
const PATCH = { guard: [8, 5.5], glean: [4.6, 1.9], dike: 1.2 } as const;
/**
 * How often they get up by themselves, s, and by how much that differs from one time to the next. A
 * flock that has just been scared first has a rest, s.
 */
const CALM = {
  guard: { every: 65, shift: 25 },
  glean: { every: 46, shift: 18 },
  rest: 12,
} as const;
/**
 * On their feet: how long each stays at a place, s, how far from its own spot it hops, m, and how
 * long that takes, s; and how often a few of them swap places, s, how many, and how fast, m/s.
 */
const FEED = {
  stay: [1.3, 4.5],
  about: 0.8,
  /** And out of the patch at most, m. */
  edge: 0.5,
  hop: 0.22,
  swap: 7,
  swaps: [2, 4],
  near: 6,
  speed: 4.5,
  soon: 0.35,
} as const;
/**
 * How close the cursor may come, m and characters, and a click. How fast the alarm runs through
 * them, m/s, and how much longer each takes, s; and the same when nobody scares them. How far from
 * the cursor they come down again, m, and what of a patch that has to be true of as well.
 */
const SHY = {
  meters: 4.5,
  characters: 3.5,
  click: 15,
  wave: 9,
  late: 0.16,
  calm: { wave: 6, late: 0.7 },
  land: 26,
  /**
   * In the air, m: how near it makes the body turn away, how near its way down may pass it, and how
   * near it pushes a single bird aside.
   */
  body: 17,
  path: 11,
  bird: 4,
  push: 9,
  /** How long one is seen to flee, s. */
  flees: 2.5,
} as const;
/** The body: how fast it goes, m/s, and gets faster, m/s²; and how fast it turns, radians a second. */
const BODY = {
  speed: 8.6,
  start: 2.5,
  gain: 11,
  turn: 2.1,
  /** How long it flies straight off, s, and how long it wheels before it comes down. */
  burst: 1.1,
  scared: [8, 11],
  calm: [4, 7],
  /** The same where they only move up after the reapers. */
  hop: [1, 1.6],
  /** A cursor that comes after it keeps it up for so much longer, s. */
  chased: 3.2,
  /** They give up after so long, s, and are back so long after that at the soonest. */
  patience: 22,
  gone: 8,
  /** Where the cursor is in their way down they go round for so much longer at most, s. */
  waits: 6,
  /** How wide it wheels, m, and over the place where it comes down. */
  round: 10.5,
  over: 6,
  /** So near that place, m, they begin to come down: over so many s. */
  near: 10,
  stream: 1.7,
} as const;
/**
 * A bird in the body: how far behind it is, s; how much of where it sat it keeps, and how far it is
 * off the middle besides, m; how hard it holds to its place, 1/s; and at most, m/s.
 */
const WING = {
  lag: 1.35,
  keeps: 0.36,
  off: 3.2,
  hold: 1.3,
  soon: 4.5,
  down: 6,
  most: 12.5,
  /** So long after it is up it still flies straight off, s, and so soon it falls back to its place. */
  bursts: 0.7,
  falls: 0.55,
} as const;
/** How far the gleaners keep from the people, m. */
const ROW = 7.5;
/** So far from the place they are to come down at they come from at least, m. */
const COME = 40;
/** How many characters it is from the middle of one that is drawn to its edge, about. */
const DRAWN = 4;

/** A step, s; so many of them the body's way is kept; and a longer gap, s, is another visit. */
const STEP = 0.05,
  TRAIL = 32,
  GAP = 5;
const TAU = 2 * Math.PI;

const COLORS = {
  /** Chestnut on the back and lighter on the wing, with a dark head: as dark as still shows. */
  sits: [0xa8623c, 0x7d5a4c],
  flies: [0xdc9c86, 0x9a5a40, 0x9a5a40],
  /** What becomes of a shirt out there: washed-out red, blue, white. */
  shirts: [0xd0685a, 0x7f9fd0, 0xd9d0ba],
  wood: 0xa8855c,
  straw: 0xcfae62,
} as const;
/** The scarecrow, at a click: how long it wobbles, s, how often a second, and how near that is, m. */
const WOBBLE = { s: 1.8, rate: 2.3, near: 1.8 } as const;
/** How hard a gust lifts its rags, and sends them flying; and how many times a second they beat. */
const RAGS = { lifts: 0.1, flies: 0.42, rate: [3, 6], room: 0.55 } as const;
/** How far out on its arm one of them sits, m, and how often one dares, where they are near. */
const ARM = { out: 1.15, dares: 0.75, near: 12 } as const;

const LABELS = {
  scarecrow: 'Scarecrow (simulated)',
  guard: 'Maya bird on the ripe rice (simulated)',
  glean: 'Maya bird after the harvest (simulated)',
} as const;

/** Somewhere they may feed. `turn` says how they sit there, 0-1. */
type Place = { x: number; y: number; half: Spot; turn: number; plot: Plot };
type Bird = {
  /** Its number in the flock, and what is its own. */
  i: number;
  seed: number;
  drawSeed: number;
  /** Where it is, and was a step ago; how fast it goes, m/s; and which way it looks. */
  x: number;
  y: number;
  from: [number, number];
  vx: number;
  vy: number;
  way: number;
  /** It `sits`, `hops` to its goal, `flies` with the body or `lands` at its goal. */
  mode: 'sits' | 'hops' | 'flies' | 'lands';
  /** Which of the places in the patch it has. */
  seat: number;
  goal: [number, number];
  /** Where a hop began, when, and when it is over. */
  start: [number, number];
  since: number;
  until: number;
  /** Which of its hops it is at. */
  hop: number;
  /** When it takes off, or comes down. */
  bolt: number;
  /** Until when it flees; and since when it is up, and which way it went at first. */
  flees: number;
  took: number;
  exit: number;
  /** Its place in the body: m along and across, and how many steps behind. */
  off: [number, number];
  lag: number;
};
type Body = {
  x: number;
  y: number;
  way: number;
  speed: number;
  /** All sit, or some are `up`; they come `down`; they leave, or are gone. */
  phase: 'sits' | 'up' | 'down' | 'leaves' | 'away';
  /** Which way it flies off, and until when; when it did, and when it may come down. */
  exit: number;
  burst: number;
  since: number;
  until: number;
  /** What it wheels round, and which way. */
  middle: Spot;
  side: 1 | -1;
  /** Since when it is near its goal. */
  near: number | undefined;
  /** Where it was in the last steps, and how fast it went: x, y, vx, vy for each. */
  trail: Float64Array;
};
type Flock = {
  farm: Farm;
  gleans: boolean;
  seed: number;
  birds: Bird[];
  body: Body;
  /** Where they feed or come down, and which of its times by the clock that was. */
  place: Place | undefined;
  /** When they get up by themselves next. */
  due: number;
  /** Somebody scared them up: they come down where there is room, and not where the clock says. */
  scared: boolean;
  /** Which swap of places was the last. */
  swap: number;
  /** One of them sits on the scarecrow's arm. */
  arm: Spot | undefined;
  stays: boolean;
};
/** What a flock goes by in a step. */
type Now = {
  /** From where to where the cursor went since the last step, m of the farm. */
  sweep: readonly [Spot, Spot] | undefined;
  /** How close that may come, m. */
  reach: number;
  poked: Spot | undefined;
  /** The birds stay out: by day, and while it does not pour. */
  stays: boolean;
  /** The clock of the farm's work at a shared time. */
  worked: (time: number) => number;
  /** Nothing is to be seen of a bird there, nor of any so many m round it. */
  unseen: (x: number, y: number, by?: number) => boolean;
};

const clamp = (at: number, least: number, most: number) => Math.max(least, Math.min(most, at));
const apart = (a: Spot, x: number, y: number) => Math.hypot(a[0] - x, a[1] - y);
/** How far it is to turn from one way to another, -π to π. */
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const part = (at: number) => at - Math.floor(at);

/** The nearest point to a place on the way the cursor went. */
function nearestOn([from, to]: readonly [Spot, Spot], x: number, y: number): [number, number] {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const on = clamp(((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return [from[0] + dx * on, from[1] + dy * on];
}

/** When the flock gets up by itself for the `k`th time, s. */
const wakes = ({ seed, gleans }: Flock, k: number) => {
  const { every, shift } = CALM[gleans ? 'glean' : 'guard'];
  return k * every + shift * (sample(seed, k, 301) - 0.5);
};
/** Which time was the last. */
function wokeAt(flock: Flock, time: number): number {
  const { every } = CALM[flock.gleans ? 'glean' : 'guard'];
  let k = Math.floor(time / every) + 1;
  while (wakes(flock, k) > time) k--;
  return k;
}

/** A place in a plot, as far through it along and across as that, 0-1. */
function placeIn(plot: Plot, half: Spot, u: number, v: number, turn: number): Place {
  const { at, size } = plot;
  // A small plot has room for a small patch.
  const [a, b] = half.map((far, i) => Math.min(far, size[i]! / 2 - PATCH.dike)) as [number, number];
  const middle = (i: 0 | 1, far: number, to: number) =>
    at[i] + between([far + PATCH.dike, size[i] - far - PATCH.dike], to);
  return { x: middle(0, a, u), y: middle(1, b, v), half: [a, b], turn, plot };
}

/** Where the row of people is at a time of the work's clock, or from where to where it walks. */
function rowAt(farm: Farm, worked: number): readonly [Spot, Spot] {
  const { job, order } = farm;
  if (!isToil(job)) return [[NaN, NaN], [NaN, NaN]]; // prettier-ignore
  const { turn, since, done } = shiftOf(farm, job, worked);
  const at = (i: number, share: number): Spot => {
    const plot = order[i]!;
    const [x, y] = laneAt(plot.size, WORK[job].lane, cornerOf(job, plot), share).at;
    return [plot.at[0] + x, plot.at[1] + y];
  };
  if (turn && since < WORK[job].walk) return [at(turn - 1, 1), at(turn, 0)];
  return [at(turn, done), at(turn, done)];
}
/** How far a patch is from the row of people, m. */
function fromRow(farm: Farm, { x, y, half }: Place, worked: number): number {
  const row = rowAt(farm, worked);
  let least = Infinity;
  for (const share of [0, 0.5, 1]) {
    const [px, py] = [0, 1].map((i) => between([row[0][i]!, row[1][i]!], share)) as [
      number,
      number,
    ];
    const [dx, dy] = [Math.abs(px - x) - half[0], Math.abs(py - y) - half[1]];
    least = Math.min(least, Math.hypot(Math.max(0, dx), Math.max(0, dy)));
  }
  return least;
}

/** Where there is something for them at a farm that is being cut, from one time of its work to another. */
function gleanings(farm: Farm, from: number, to: number, turn: number): Place[] {
  const { job, order } = farm;
  if (!isToil(job)) return [];
  const shift = shiftOf(farm, job, from);
  // As the field starts over, the stubble goes.
  if (shift.rests !== undefined && shift.rests > 0.08) return [];
  const found: Place[] = [];
  for (let i = 0; i <= shift.turn; i++) {
    const plot = order[i]!;
    const { lane } = WORK[job];
    const { count, wide } = lanesOf(plot.size, lane);
    const [, flipped] = cornerOf(job, plot);
    const front = i === shift.turn ? laneAt(plot.size, lane, cornerOf(job, plot), shift.done) : undefined; // prettier-ignore
    const cut = shift.done >= 1 || !front ? count : front.lane;
    // In the lanes that are all cut, and in this one behind them.
    for (let l = 0; l < count; l++) {
      const mine = front && l === cut && shift.done < 1;
      if (l > cut || (l === cut && !mine)) break;
      const across = (flipped ? count - 1 - l : l) + 0.5;
      const [long, far] = [plot.size[0], front?.at[0] ?? 0];
      for (let n = 0; n < 6; n++) {
        const place = placeIn(plot, PATCH.glean, (n + 0.5) / 6, 0.5, part(turn + 0.17 * n));
        place.y = plot.at[1] + across * wide;
        const [near, end] = [place.x - plot.at[0] - place.half[0], place.x - plot.at[0] + place.half[0]]; // prettier-ignore
        if (mine && (front.way > 0 ? end > far : near < far)) continue;
        if (near < 0 || end > long) continue;
        let clear = true;
        for (let at = from; clear && at <= to + 7; at += 8) clear = fromRow(farm, place, at) > ROW;
        if (clear) found.push(place);
      }
    }
  }
  return found;
}

/** Where the clock has a flock come down the `k`th time, if anywhere. */
function placeOf(flock: Flock, k: number, worked: Now['worked']): Place | undefined {
  const { farm, gleans, seed } = flock;
  const { order } = farm;
  const dice = (tag: number) => sample(seed, k, tag);
  if (!gleans) {
    // Never the same plot twice, if there are others.
    const next = order.length === 5 ? 2 : 1;
    const plot = order[(((k * next) % order.length) + order.length) % order.length]!;
    return placeIn(plot, PATCH.guard, dice(302), dice(303), dice(304));
  }
  const from = worked(wakes(flock, k));
  const until = from + wakes(flock, k + 1) - wakes(flock, k) + 4;
  return nearestTo(
    gleanings(farm, from, until, dice(304)),
    ({ x, y }, i) => apart(rowAt(farm, from)[0], x, y) + 5 * sample(seed, k * 64 + i, 305),
  );
}
/** The one there is the least against. */
function nearestTo(places: readonly Place[], against: (place: Place, i: number) => number) {
  let best: Place | undefined,
    least = Infinity;
  places.forEach((place, i) => {
    const sum = against(place, i);
    if (sum < least) [best, least] = [place, sum];
  });
  return best;
}

/** Whether the cursor is in the way of the body to a place. */
const blocked = ({ x, y }: Body, cursor: Spot | undefined, toX: number, toY: number) =>
  !!cursor &&
  apart(cursor, ...nearestOn([[x, y], [toX, toY]], cursor[0], cursor[1])) < SHY.path; // prettier-ignore

/** Where they come down when somebody has scared them: well away from the cursor, if there is such a place. */
function refuge(flock: Flock, t: number, { sweep, worked }: Now): Place | undefined {
  const { farm, gleans, seed, body } = flock;
  const k = Math.floor(t);
  const dice = (tag: number) => sample(seed, k, tag);
  const places = gleans
    ? gleanings(farm, worked(t), worked(Math.max(flock.due, t + CALM.rest)) + 10, dice(306))
    : farm.order.flatMap((plot, i) =>
        [0.15, 0.85].flatMap((u, j) =>
          [0.15, 0.85].map((v, n) =>
            placeIn(plot, PATCH.guard, u, v, sample(seed, k + 4 * i + 2 * j + n, 307)),
          ),
        ),
      );
  const cursor = sweep?.[1];
  const left = flock.place;
  return nearestTo(
    places.filter(
      ({ x, y, half }) =>
        !cursor || apart(cursor, x, y) > SHY.land + Math.max(...half) + FEED.about,
    ),
    ({ x, y }, i) => {
      let sum = 0.05 * Math.abs(apart([body.x, body.y], x, y) - 24) + sample(seed, k + i, 308);
      // Not where they were, nor past the cursor again.
      if (left && apart([left.x, left.y], x, y) < 15) sum += 2;
      if (blocked(body, cursor, x, y)) sum += 2;
      return sum;
    },
  );
}

/** Where the `seat`th of the birds in a patch belongs: evenly about, but in no pattern. */
function seatIn(place: Place, seat: number, seed: number): [number, number] {
  // However few of them are shown, they are all over the patch.
  const far = Math.sqrt(part(0.37 + place.turn + (seat + 1) * 0.7548776662));
  const way = TAU * part(3.7 * place.turn + (seat + 1) * 0.569840291);
  const stir = (tag: number) => 0.7 * (sample(seed, seat, tag) - 0.5);
  const at = (i: 0 | 1, on: number) =>
    clamp(on * far * place.half[i], -place.half[i], place.half[i]);
  return [place.x + at(0, Math.cos(way)) + stir(309), place.y + at(1, Math.sin(way)) + stir(310)];
}
const seatOf = ({ place, seed, arm }: Flock, { i, seat }: Bird): [number, number] =>
  !i && arm ? [arm[0], arm[1]] : seatIn(place!, seat, seed);

/** The middle of a farm's largest plot, which way the scarecrow there faces, and one of its hands. */
export function scarecrowOf({ order, seed }: Farm): { plot: Plot; at: Spot; way: Spot; arm: Spot } {
  const area = ({ size }: Plot) => size[0] * size[1];
  const plot = order.reduce((best, one) => (area(one) > area(best) ? one : best));
  const at: Spot = [plot.at[0] + plot.size[0] / 2, plot.at[1] + plot.size[1] / 2];
  const turn = (Math.floor(4 * sample(seed, 0, 311)) * TAU) / 4;
  const way: Spot = [Math.round(Math.cos(turn)), Math.round(Math.sin(turn))];
  const side = sample(seed, 1, 311) < 0.5 ? ARM.out : -ARM.out;
  return { plot, at, way, arm: [at[0] - way[1] * side, at[1] + way[0] * side] };
}

/** Somewhere new to feed: everybody has a seat of their own there, and one may dare more. */
function choose(flock: Flock, place: Place) {
  const { farm, gleans, seed, birds } = flock;
  flock.place = place;
  flock.arm = undefined;
  if (!gleans) {
    const { plot, at, arm } = scarecrowOf(farm);
    const dares = sample(seed, Math.round(place.turn * 1e6), 312) < ARM.dares;
    if (dares && plot === place.plot && apart(at, place.x, place.y) < ARM.near) flock.arm = arm;
  }
  for (const bird of birds) bird.seat = bird.i;
}

/** The whole flock gets up: whoever is nearest to `at` first, and the rest as it runs through them. */
function rouse(flock: Flock, t: number, at: Spot, exit: number, scared: boolean) {
  const { birds, body, seed } = flock;
  const sitting = birds.filter(({ mode }) => mode === 'sits' || mode === 'hops');
  if (!sitting.length) return;
  let first = sitting[0]!,
    least = Infinity;
  const middle: [number, number] = [0, 0];
  for (const bird of sitting) {
    const far = apart(at, bird.x, bird.y);
    if (far < least) [first, least] = [bird, far];
    middle[0] += bird.x / sitting.length;
    middle[1] += bird.y / sitting.length;
  }
  const { wave, late } = scared ? SHY : SHY.calm;
  for (const bird of sitting) {
    const { i, x, y } = bird;
    const wait = (apart(at, x, y) - least) / wave + late * sample(bird.seed, Math.floor(t), 313);
    // Up at once if that is sooner than it would have been.
    if (t + wait < bird.bolt) bird.bolt = t + (bird === first ? 0 : wait);
    if (scared) bird.flees = Infinity;
    bird.exit = scared ? Math.atan2(y - at[1], x - at[0]) : exit;
    const [off, way] = [
      Math.sqrt(sample(bird.seed, 1, 314)) * WING.off,
      TAU * sample(seed, i, 315),
    ];
    bird.off = [
      (x - middle[0]) * WING.keeps + off * Math.cos(way),
      (y - middle[1]) * WING.keeps + off * Math.sin(way),
    ];
  }
  flock.scared ||= scared;
  if (body.phase !== 'sits') return;
  Object.assign(body, { x: first.x, y: first.y, way: exit, speed: BODY.start, since: t });
  for (let i = 0; i < TRAIL; i++) body.trail.set([first.x, first.y, 0, 0], 4 * i);
  fly(flock, t, exit);
  const up = scared ? BODY.scared : flock.gleans ? BODY.hop : BODY.calm;
  body.until = t + between(up, sample(seed, Math.floor(t), 316));
}
/** They all go for good, those too who have only just come down or are about to. */
function leave(flock: Flock, t: number, exit: number) {
  rouse(flock, t, sideOf(flock, exit), exit, false);
  Object.assign(flock.body, { phase: 'leaves', exit, since: t });
  for (const bird of flock.birds) if (bird.mode === 'lands') bird.mode = 'flies';
}
/** It flies off that way, and then wheels, over the field if it can. */
function fly(flock: Flock, t: number, exit: number, cursor?: Spot) {
  const { body, seed, birds } = flock;
  Object.assign(body, { phase: 'up', exit, burst: t + BODY.burst, near: undefined });
  let [side, middle, least]: [1 | -1, Spot, number] = [1, [body.x, body.y], Infinity];
  for (const way of [1, -1] as const)
    for (const ahead of [6, 13, 20, 28]) {
      const out = BODY.round * way;
      const at: [number, number] = [
        clamp(body.x + Math.cos(exit) * ahead - Math.sin(exit) * out, 0, LAND.block),
        clamp(body.y + Math.sin(exit) * ahead + Math.cos(exit) * out, 0, LAND.deep),
      ];
      // Its way round is clear of the cursor all along, if there is room for that.
      const near = cursor ? Math.max(0, BODY.round + SHY.body - apart(cursor, ...at)) : 0;
      const sum = 3 * near + ahead + 4 * sample(seed, Math.floor(t) + way, 317);
      if (sum < least) [side, middle, least] = [way, at, sum];
    }
  Object.assign(body, { side, middle });
  for (const bird of birds) {
    if (bird.mode === 'lands') bird.mode = 'flies';
    if (bird.mode === 'flies') bird.bolt = Infinity;
  }
}

/** What comes that close to one of them on the ground scares them all, and what does in the air turns them. */
function alarm(flock: Flock, t: number, sweep: readonly [Spot, Spot], reach: number) {
  const { birds, body } = flock;
  const [from, to] = sweep;
  const moves = Math.hypot(to[0] - from[0], to[1] - from[1]) > 0.02;
  let first: Bird | undefined,
    least = reach;
  const middle: [number, number, number] = [0, 0, 0];
  for (const bird of birds) {
    if (bird.mode !== 'sits' && bird.mode !== 'hops') continue;
    const far = apart(nearestOn(sweep, bird.x, bird.y), bird.x, bird.y);
    if (far < least && bird.bolt > t) [first, least] = [bird, far];
    middle[0] += bird.x;
    middle[1] += bird.y;
    middle[2]++;
  }
  if (first) {
    const at = nearestOn(sweep, first.x, first.y);
    const [mx, my] = [middle[0] / middle[2], middle[1] / middle[2]];
    // Away from it over the others; or ahead of the hand, where it is right among them.
    const exit =
      apart(at, mx, my) > 2
        ? Math.atan2(my - at[1], mx - at[0])
        : moves
          ? Math.atan2(to[1] - from[1], to[0] - from[0])
          : TAU * sample(flock.seed, Math.floor(t), 318);
    const starts = body.phase === 'sits';
    rouse(flock, t, at, exit, true);
    if (starts) return fly(flock, t, exit, at);
  }
  if (body.phase === 'sits' || body.phase === 'away') return;
  const at = nearestOn(sweep, body.x, body.y);
  const near = apart(at, body.x, body.y);
  const { place } = flock;
  const waits = body.phase === 'down' && place && apart(to, place.x, place.y) < SHY.land;
  if (!(waits || first || (near < SHY.body && moves) || near < SHY.bird)) return;
  flock.scared = true;
  const exit = near > 0.5 ? Math.atan2(body.y - at[1], body.x - at[0]) : body.way;
  if (body.phase === 'down') fly(flock, t, near < 2 * SHY.body ? exit : body.way, to);
  else if (near < SHY.body) Object.assign(body, { exit, burst: Math.max(body.burst, t + 0.4) });
  if (body.phase === 'up') body.until = Math.max(body.until, t + BODY.chased);
  for (const bird of birds)
    if (bird.mode === 'flies' && apart(nearestOn(sweep, bird.x, bird.y), bird.x, bird.y) < SHY.body)
      bird.flees = Math.max(bird.flees, t + 1);
}

/** Has the body fly a step, and decide where to go. */
function lead(flock: Flock, t: number, now: Now) {
  const { body, birds } = flock;
  const { phase, side } = body;
  if (phase === 'sits' || phase === 'away') return;
  const cursor = now.sweep?.[1];
  // It looks for a place a few times a second.
  if (phase === 'up' && t >= body.until && stepOf(t) % 6 === 0) {
    const k = wokeAt(flock, t);
    const due = flock.scared ? undefined : placeOf(flock, k, now.worked);
    const goal =
      due && !(cursor && apart(cursor, due.x, due.y) < SHY.land + due.half[0])
        ? due
        : refuge(flock, t, now);
    if (!flock.stays || (!goal && t - body.since > BODY.patience))
      leave(flock, t, cursor ? Math.atan2(body.y - cursor[1], body.x - cursor[0]) : body.way);
    else if (goal && (t > body.until + BODY.waits || !blocked(body, cursor, goal.x, goal.y))) {
      choose(flock, goal);
      Object.assign(body, { phase: 'down', middle: [goal.x, goal.y], near: undefined });
    }
  }
  const round = body.phase === 'down' ? BODY.over : BODY.round;
  const [dx, dy] = [body.x - body.middle[0], body.y - body.middle[1]];
  const far = Math.hypot(dx, dy);
  let way = body.exit;
  if (body.phase === 'down' && far > BODY.near + 2) way = Math.atan2(-dy, -dx);
  else if (body.phase !== 'leaves' && (body.phase === 'down' || t > body.burst))
    way = Math.atan2(dy, dx) + (side * TAU) / 4 - side * clamp((round - far) / 4, -1, 1);
  if (cursor) {
    const shy = 1 - apart(cursor, body.x, body.y) / SHY.body;
    if (shy > 0) {
      const off = Math.atan2(body.y - cursor[1], body.x - cursor[0]);
      way += turnTo(way, off) * Math.min(1, 1.8 * shy);
    }
  }
  body.way += clamp(turnTo(body.way, way), -BODY.turn * STEP, BODY.turn * STEP);
  body.speed = Math.min(BODY.speed, body.speed + BODY.gain * STEP);
  const [vx, vy] = [Math.cos(body.way) * body.speed, Math.sin(body.way) * body.speed];
  body.x += vx * STEP;
  body.y += vy * STEP;
  mark(body, t, vx, vy);
  if (body.phase === 'down' && body.near === undefined && far < BODY.near) {
    body.near = t;
    for (const bird of birds) if (bird.mode === 'flies') bird.bolt = pours(bird, t);
  }
  // Not before the last of them is out of the view, however large it is.
  if (body.phase === 'leaves' && t - body.since > 3 && birds.every(({ x, y }) => now.unseen(x, y)))
    Object.assign(body, { phase: 'away', until: t + BODY.gone });
}
const stepOf = (t: number) => Math.round(t / STEP);
const mark = ({ trail, x, y }: Body, t: number, vx: number, vy: number) =>
  trail.set([x, y, vx, vy], 4 * (stepOf(t) % TRAIL));
/** When a bird goes down, once the body is there: they come in a stream. */
const pours = ({ seed, lag }: Bird, t: number) =>
  t + lag * STEP + BODY.stream * sample(seed, Math.floor(t), 319);

/** They come in from out of the view, already together. */
function arrive(flock: Flock, t: number, place: Place, now: Now) {
  const { body, birds, seed } = flock;
  choose(flock, place);
  const way = TAU * sample(seed, Math.floor(t), 320);
  const at = (far: number): [number, number] => [
    place.x - Math.cos(way) * far,
    place.y - Math.sin(way) * far,
  ];
  // The whole flock fits in a ring round the middle of it, as long as it is.
  const spread = WING.off + 1.5;
  const half = (WING.lag * BODY.speed) / 2;
  let far = COME;
  while (!now.unseen(...at(far + half), half + spread)) far += 10;
  const [x, y] = at(far);
  const [vx, vy] = [Math.cos(way) * BODY.speed, Math.sin(way) * BODY.speed];
  Object.assign(body, { x, y, way, speed: BODY.speed, phase: 'down', near: undefined });
  Object.assign(body, { middle: [place.x, place.y], since: t, side: 1 });
  for (let i = 0; i < TRAIL; i++)
    body.trail.set([x - vx * i * STEP, y - vy * i * STEP, vx, vy], 4 * ((stepOf(t) - i + 2 * TRAIL) % TRAIL)); // prettier-ignore
  for (const bird of birds) {
    const [off, turn] = [Math.sqrt(sample(bird.seed, 1, 314)) * spread, TAU * sample(seed, bird.i, 315)]; // prettier-ignore
    bird.off = [off * Math.cos(turn), off * Math.sin(turn)];
    bird.x = x - vx * bird.lag * STEP + bird.off[0];
    bird.y = y - vy * bird.lag * STEP + bird.off[1];
    Object.assign(bird, { mode: 'flies', vx, vy, way, bolt: Infinity, flees: -Infinity });
    bird.took = -Infinity;
    bird.from = [bird.x, bird.y];
  }
}

/** A bird goes over to somewhere near: a hop, or if it is further a flutter. */
function hop(bird: Bird, t: number, goal: [number, number]) {
  const far = apart(goal, bird.x, bird.y);
  bird.mode = 'hops';
  bird.start = [bird.x, bird.y];
  bird.goal = goal;
  bird.since = t;
  bird.until = t + (far > 1.2 ? FEED.soon + far / FEED.speed : FEED.hop);
  if (far > 0.05) bird.way = Math.atan2(goal[1] - bird.y, goal[0] - bird.x);
}
const flutters = ({ mode, start, goal }: Bird) =>
  mode === 'hops' && Math.hypot(goal[0] - start[0], goal[1] - start[1]) > 1.2;

/** What a bird on the ground does: it hops about its seat, by the clock alone. */
function feed(flock: Flock, bird: Bird, t: number) {
  if (bird.mode === 'hops') {
    const share = clamp((t - bird.since) / (bird.until - bird.since), 0, 1);
    const at = share * share * (3 - 2 * share);
    bird.x = between([bird.start[0], bird.goal[0]], at);
    bird.y = between([bird.start[1], bird.goal[1]], at);
    if (share < 1) return;
    bird.mode = 'sits';
  }
  const stay = between(FEED.stay, sample(bird.seed, 2, 321));
  const n = Math.floor(t / stay + sample(bird.seed, 3, 321));
  // Whoever has heard the alarm only waits for its turn.
  if (n === bird.hop || bird.bolt < Infinity) return;
  bird.hop = n;
  const dice = (tag: number) => sample(bird.seed, n, tag);
  // It only turns now and then; and out on an arm there is nowhere to go.
  if (dice(322) < 0.3 || (!bird.i && flock.arm)) {
    bird.way += (dice(323) - 0.5) * 3;
    return;
  }
  const [x, y] = seatOf(flock, bird);
  const [far, way] = [FEED.about * Math.sqrt(dice(324)), TAU * dice(325)];
  const { x: mx, y: my, half } = flock.place!;
  const within = (at: number, middle: number, i: 0 | 1) =>
    clamp(at, middle - half[i] - FEED.edge, middle + half[i] + FEED.edge);
  hop(bird, t, [within(x + Math.cos(way) * far, mx, 0), within(y + Math.sin(way) * far, my, 1)]);
}
/** Now and then a few that sit near each other swap their seats, one after another. */
function swap(flock: Flock, t: number) {
  const { birds, seed } = flock;
  const n = Math.floor(t / FEED.swap + sample(seed, 0, 326));
  if (n === flock.swap) return;
  flock.swap = n;
  const first = birds[1 + Math.floor(sample(seed, n, 327) * (birds.length - 1))]!;
  const few = birds
    .filter(
      (bird) => bird.i && bird.mode !== 'flies' && bird.mode !== 'lands' && bird.bolt === Infinity,
    )
    .map((bird) => ({ bird, far: apart(seatOf(flock, first), ...seatOf(flock, bird)) }))
    .filter(({ far }) => far < FEED.near)
    .sort((a, b) => a.far - b.far)
    .slice(0, Math.floor(between(FEED.swaps, sample(seed, n, 328))))
    .map(({ bird }) => bird);
  if (few.length < 2) return;
  const seats = few.map(({ seat }) => seat);
  few.forEach((bird, i) => {
    bird.seat = seats[(i + 1) % seats.length]!;
    hop(bird, t, seatOf(flock, bird));
  });
}

/** Has a bird in the air fly a step, towards a velocity. */
function steer(bird: Bird, vx: number, vy: number, soon: number, now: Now) {
  if (now.sweep) {
    const [cx, cy] = nearestOn(now.sweep, bird.x, bird.y);
    const near = Math.hypot(bird.x - cx, bird.y - cy);
    const push = (SHY.push * Math.max(0, 1 - near / SHY.bird)) / (near || 1);
    vx += (bird.x - cx) * push;
    vy += (bird.y - cy) * push;
  }
  const most = Math.min(1, WING.most / (Math.hypot(vx, vy) || 1));
  const share = 1 - Math.exp(-soon * STEP);
  bird.vx += (vx * most - bird.vx) * share;
  bird.vy += (vy * most - bird.vy) * share;
  bird.x += bird.vx * STEP;
  bird.y += bird.vy * STEP;
  if (Math.hypot(bird.vx, bird.vy) > 0.8)
    bird.way += clamp(turnTo(bird.way, Math.atan2(bird.vy, bird.vx)), -12 * STEP, 12 * STEP);
}
/** In its place in the body, as far behind it as it is. */
function follow({ body }: Flock, bird: Bird, t: number, now: Now) {
  const age = t - bird.took;
  const lag = Math.min(bird.lag, Math.floor((WING.falls * age) / STEP));
  const at = 4 * ((stepOf(t) - lag + TRAIL) % TRAIL);
  const [x, y, vx, vy] = [0, 1, 2, 3].map((i) => body.trail[at + i]!) as [number, number, number, number]; // prettier-ignore
  const wave = (rate: number, tag: number) =>
    0.35 * Math.sin((rate + sample(bird.seed, tag, 329)) * t + TAU * sample(bird.seed, tag, 330));
  const [dx, dy] = [
    x + bird.off[0] + wave(1.6, 0) - bird.x,
    y + bird.off[1] + wave(1.9, 1) - bird.y,
  ];
  // First away from what scared it, wherever the others go.
  const own = clamp(1 - age / WING.bursts, 0, 1);
  const to = (velocity: number, off: number, out: number) =>
    (velocity + off * WING.hold) * (1 - own) + BODY.speed * out * own;
  steer(bird, to(vx, dx, Math.cos(bird.exit)), to(vy, dy, Math.sin(bird.exit)), WING.soon, now);
}

/** A step of the whole flock, up to the shared time `t`. */
function advance(flock: Flock, t: number, now: Now) {
  const { birds, body } = flock;
  for (const bird of birds) bird.from = [bird.x, bird.y];
  if (now.stays !== flock.stays) {
    flock.stays = now.stays;
    if (!now.stays && body.phase !== 'away')
      leave(flock, t, TAU * sample(flock.seed, Math.floor(t), 331));
  }
  if (t >= flock.due) {
    const k = wokeAt(flock, t);
    flock.due = wakes(flock, k + 1);
    if (flock.stays && body.phase === 'sits') wake(flock, t, k, now);
    else if (flock.stays && body.phase === 'away' && t > body.until) {
      const place = placeOf(flock, k, now.worked);
      const cursor = now.sweep?.[1];
      if (place && !(cursor && apart(cursor, place.x, place.y) < SHY.land + place.half[0]))
        arrive(flock, t, place, now);
    } else if (body.phase === 'down' && body.near === undefined && !flock.scared) {
      // It is a long way into a large view, and by now there may be people where they were to go.
      const place = placeOf(flock, k, now.worked);
      if (place) {
        choose(flock, place);
        body.middle = [place.x, place.y];
      }
    }
  }
  if (now.sweep) alarm(flock, t, now.sweep, now.reach);
  if (now.poked) alarm(flock, t, [now.poked, now.poked], SHY.click);
  lead(flock, t, now);
  if (body.phase === 'sits') swap(flock, t);
  if (body.phase === 'away') return;
  let any = false;
  for (const bird of birds) {
    if (bird.mode === 'sits' || bird.mode === 'hops') {
      if (t < bird.bolt) {
        feed(flock, bird, t);
        any ||= bird.bolt < Infinity;
        continue;
      }
      bird.mode = 'flies';
      if (bird.flees === Infinity) bird.flees = t + SHY.flees;
      bird.vx = bird.vy = 0;
      bird.took = t;
      bird.bolt = body.near === undefined ? Infinity : pours(bird, t + 1);
    }
    any = true;
    if (bird.mode === 'flies' && body.phase === 'down' && t >= bird.bolt) {
      bird.mode = 'lands';
      bird.goal = seatOf(flock, bird);
    }
    if (bird.mode === 'flies') {
      follow(flock, bird, t, now);
      continue;
    }
    const [dx, dy] = [bird.goal[0] - bird.x, bird.goal[1] - bird.y];
    const left = Math.hypot(dx, dy);
    if (left < 0.15) {
      Object.assign(bird, { mode: 'sits', vx: 0, vy: 0, bolt: Infinity, flees: -Infinity });
      continue;
    }
    const speed = Math.min(BODY.speed, 0.9 + 2.3 * left) / left;
    steer(bird, dx * speed, dy * speed, WING.down, now);
  }
  if (!any && body.phase === 'down') {
    body.phase = 'sits';
    if (flock.scared) flock.due = Math.max(flock.due, t + CALM.rest);
    flock.scared = false;
  }
}
/** The edge of the patch opposite to the way they fly off. */
const sideOf = ({ place }: Flock, exit: number): Spot => [
  place!.x - Math.cos(exit) * place!.half[0],
  place!.y - Math.sin(exit) * place!.half[1],
];
/** They get up by themselves, unless the next place is right here. */
function wake(flock: Flock, t: number, k: number, now: Now) {
  const { place, seed, gleans } = flock;
  const next = placeOf(flock, k, now.worked);
  if (place && next && gleans && apart([place.x, place.y], next.x, next.y) < 6) return;
  const to = next && Math.atan2(next.y - place!.y, next.x - place!.x);
  const dice = sample(seed, k, 332);
  const exit = gleans && to !== undefined ? to + dice - 0.5 : TAU * dice;
  rouse(flock, t, sideOf(flock, exit), exit, false);
}

/** A flock as it is by now, with nobody here to scare it: at it, or on the wing. */
function meet(farm: Farm, time: number, now: Now): Flock {
  const gleans = farm.job !== 'guard';
  const [few, many] = gleans ? FLOCK.glean : FLOCK.guard;
  const seed = farm.seed ^ 0x3a7a5;
  const size = few + Math.floor((many - few + 1) * sample(seed, 0, 333));
  const flock: Flock = {
    ...{ farm, gleans, seed, place: undefined, arm: undefined, due: 0, swap: NaN },
    ...{ scared: false, stays: true },
    birds: Array.from({ length: size }, (_, i): Bird => {
      const own = Math.floor(sample(seed, i, 334) * 0x100000000);
      return {
        ...{ i, seed: own, drawSeed: drawSeedOf(farm.seed, 1000 + i), seat: i, hop: NaN },
        ...{ x: 0, y: 0, from: [0, 0], vx: 0, vy: 0, way: TAU * sample(own, 0, 335) },
        ...{ mode: 'sits', goal: [0, 0], start: [0, 0], since: 0, until: 0 },
        ...{ bolt: Infinity, flees: -Infinity, took: -Infinity, exit: 0, off: [0, 0] },
        lag: Math.round((WING.lag * sample(own, 0, 336)) / STEP),
      };
    }),
    body: {
      ...{ x: 0, y: 0, way: 0, speed: 0, phase: 'sits', exit: 0, burst: 0, since: 0, until: 0 },
      ...{ middle: [0, 0], side: 1, near: undefined, trail: new Float64Array(4 * TRAIL) },
    },
  };
  const k = wokeAt(flock, time);
  flock.due = wakes(flock, k);
  const place = placeOf(flock, k - 1, now.worked) ?? placeOf(flock, k, now.worked);
  if (!place) {
    flock.body.phase = 'away';
    return flock;
  }
  choose(flock, place);
  for (const bird of flock.birds) [bird.x, bird.y] = seatOf(flock, bird);
  const alone: Now = { ...now, sweep: undefined, poked: undefined };
  for (let n = Math.ceil(flock.due / STEP); n * STEP <= time; n++) advance(flock, n * STEP, alone);
  return flock;
}

export class Mayas implements Crew {
  private flocks = new Map<number, Flock>();
  /** The farms of the last frame that had no flock. */
  private bare = new Set<number>();
  private time = -Infinity;
  /** Where the cursor was at the last step, on the land. */
  private pointer: Spot | undefined;
  private poked: LngLat | undefined;
  /** When the scarecrow of a farm was last clicked, s. */
  private wobbles = new Map<number, number>();

  update(scene: FieldScene): Harvest {
    const { time, wide, ground, bounds } = scene;
    const { flocks, bare } = this;
    const gone = time - this.time;
    const [first, last] = [Math.floor(this.time / STEP) + 1, Math.floor(time / STEP)];
    const before = gone < 0 || gone > GAP ? undefined : this.pointer;
    const click = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    this.time = time;
    this.bare = new Set();
    if (gone < 0 || gone > GAP || wide > FLOCK.far) {
      flocks.clear();
      bare.clear();
    }
    if (wide > FLOCK.far) return {};
    const farms = farmsWith(scene, 'guard', 'reap', 'pick');
    const [west, south, east, north] = bounds;
    const squeeze = Math.cos((south * Math.PI) / 180);
    /** Or no more than so many m out of it, besides what of a drawing there reaches in. */
    const inView = ([lng, lat]: LngLat, by = 0) => {
      const y = (by + DRAWN * wide) / 111_320;
      const x = y / squeeze;
      return lng > west - x && lng < east + x && lat > south - y && lat < north + y;
    };
    const added: VisibleAgent[] = [];
    // The birds come after what stands, and there are only so many: those nearest to the middle.
    for (const farm of farms) {
      if (farm.job !== 'guard') continue;
      const scarecrow = this.scarecrow(scene, farm, click && ofFarm(farm, click));
      if (inView([scarecrow.lng, scarecrow.lat], 5)) added.push(scarecrow);
    }
    const here = farms.length;
    for (const [key, { farm, body, birds }] of flocks) {
      if (farms.some((one) => one.key === key)) continue;
      // Their farm is far out of the view by now, but some may be on the wing in the middle of it.
      const flies = body.phase !== 'sits' && body.phase !== 'away';
      if (flies && birds.some(({ x, y }) => inView(ground.mapIn(farm, [x, y])))) farms.push(farm);
      else flocks.delete(key);
    }
    let room = FLOCK.most * scene.crowd;
    for (const { birds } of flocks.values()) room -= birds.length;
    const reach = Math.max(SHY.meters, SHY.characters * wide);
    let flies = false;
    for (const [i, farm] of farms.entries()) {
      let flock = flocks.get(farm.key);
      const dry = scene.rain < FLOCK.rain[flock?.stays === false || bare.has(farm.key) ? 1 : 0];
      const worked = scene.worked(farm);
      const now: Now = {
        sweep: undefined,
        reach,
        poked: undefined,
        stays: i < here && scene.out(farm) && dry,
        worked: (at) => worked + at - time,
        unseen: (x, y, by) => !inView(ground.mapIn(farm, [x, y]), by),
      };
      if (!flock || flock.gleans !== (farm.job !== 'guard')) {
        const watched = flock || bare.has(farm.key);
        if (!now.stays || room <= 0) {
          this.bare.add(farm.key);
          continue;
        }
        flock = meet(farm, time, now);
        // Whoever has looked at the empty field all along sees them come, and that at once.
        if (watched && flock.birds.some(({ x, y }) => !now.unseen(x, y))) {
          Object.assign(flock.body, { phase: 'away', until: -Infinity });
          flock.due = time;
        }
        room -= flock.birds.length;
        flocks.set(farm.key, flock);
      } else {
        flock.farm = farm;
        const to = scene.pointer && ofFarm(farm, scene.pointer);
        const from = to && before ? ofFarm(farm, before) : to;
        now.poked = click && ofFarm(farm, click);
        for (let n = Math.max(first, last - GAP / STEP); n <= last; n++) {
          // All of its way counts, however quick it was: once.
          now.sweep = to && [n === first ? from! : to, to];
          advance(flock, n * STEP, now);
          now.poked = undefined;
        }
      }
      if (flock.body.phase === 'away') continue;
      const share = part(time / STEP);
      // From afar there are fewer of them.
      const shown = flock.birds.length * scene.crowd * Math.min(1, FLOCK.full / wide);
      for (const bird of flock.birds) {
        if (bird.i >= shown) break;
        const agent = look(scene, flock, bird, share);
        if (!inView([agent.lng, agent.lat])) continue;
        flies ||= bird.mode === 'flies' || bird.mode === 'lands';
        added.push(agent);
      }
    }
    if (last >= first || !before) this.pointer = scene.pointer;
    // A click between two steps waits for the next.
    if (click && last < first) this.poked = scene.ground.lngLat(click);
    return { added, ...(flies && { fastest: WING.most }) };
  }

  /** It stands there day and night; what the wind and a click do to it is all it does. */
  private scarecrow(
    { ground, wide, time, wind, gust }: FieldScene,
    farm: Farm,
    click: Spot | undefined,
  ): VisibleAgent {
    const { at, way } = scarecrowOf(farm);
    if (click && apart(click, ...(at as [number, number])) < Math.max(WOBBLE.near, 2 * wide))
      this.wobbles.set(farm.key, time);
    const place = stand(ground, farm, at, way);
    const [bar, shirt] = [FIGURES.scarecrow, COLORS.shirts];
    const paint = shirt[Math.floor(sample(farm.seed, 2, 311) * shirt.length)]!;
    const age = time - (this.wobbles.get(farm.key) ?? -Infinity);
    const swing =
      age >= 0 && age < WOBBLE.s ? Math.sin(TAU * WOBBLE.rate * age) * (1 - age / WOBBLE.s) : 0;
    const lean = swing > 0.25 ? 1 : swing < -0.25 ? 2 : 0;
    const drawn: Drawn[] = [{ figure: bar, step: lean, colors: [paint, COLORS.wood], tall: 1.6 }];
    if (wide < RAGS.room) {
      const blows = gust(place.lng, place.lat);
      const flies = blows > RAGS.flies;
      const beat = Math.floor(time * RAGS.rate[+flies]!) & 1;
      // Hanging and lifted, or lifted and out.
      const lifted = lean ? 1 + beat : blows > RAGS.lifts ? beat + +flies : 0;
      const ahead = uncrossed(farm, way);
      const with_ = ahead[0] * wind.dir[0] + ahead[1] * wind.dir[1] > 0.05;
      const rags = lifted && with_ ? lifted + 2 : lifted;
      drawn.push({ figure: FIGURES.tatters, step: rags, colors: [paint], bare: true });
    }
    if (wide < 0.9)
      drawn.push({ figure: FIGURES['old-hat'], colors: [COLORS.straw, COLORS.wood], bare: true });
    return {
      ...place,
      ...{ kind: 'person', prop: 'ball', known: 'scarecrows', parked: true, stays: true, flap: 0 },
      drawSeed: drawSeedOf(farm.seed, 999),
      drawn,
      fieldLabel: LABELS.scarecrow,
    };
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.flocks.clear();
    this.bare.clear();
    this.wobbles.clear();
    this.pointer = this.poked = undefined;
    this.time = -Infinity;
  }
}

/** Wings out, swept back, drawn in, and out again: ten times a second. */
const BEATS = [0, 1, 2, 1] as const,
  BEAT = 10;
/** A bird as whoever is drawn, `share` of a step past the last but one. */
function look(
  { ground, time }: FieldScene,
  { farm, gleans }: Flock,
  bird: Bird,
  share: number,
): VisibleAgent {
  const { mode, from, way, seed, flees } = bird;
  const at: Spot = [between([from[0], bird.x], share), between([from[1], bird.y], share)];
  const flutter = flutters(bird);
  const flies = mode === 'flies' || mode === 'lands' || flutter;
  const beat = Math.floor(time * BEAT + sample(seed, 4, 337) * 4);
  // It sits, pecks and looks about.
  const does = sample(seed, Math.floor(time * 1.4 + sample(seed, 5, 337)), 338);
  const step = flies ? BEATS[beat & 3]! : does < 0.45 ? 0 : does < 0.85 ? 1 : 2;
  const scared = flies && !flutter && time < flees;
  return {
    kind: 'bird',
    ...stand(ground, farm, at, [Math.cos(way), Math.sin(way)]),
    flap: flies ? beat & 1 : 0,
    bird: {
      species: 'maya',
      pose: !flies ? BirdPose.perched : beat & 1 ? BirdPose.raised : BirdPose.spread,
      ...(scared && { flees: true }),
      ...((flutter || mode === 'lands') && { flutters: true }),
      ...(!flies && { afoot: true }),
    },
    drawn: [
      {
        figure: flies ? FIGURES['maya-flies'] : FIGURES['maya-feeds'],
        step,
        colors: flies ? COLORS.flies : COLORS.sits,
        // They sit right in the rice, and the room round each would wipe out the next one.
        bare: true,
      },
    ],
    drawSeed: bird.drawSeed,
    fieldLabel: gleans ? LABELS.glean : LABELS.guard,
  };
}
