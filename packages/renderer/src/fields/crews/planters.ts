/**
 * A row of people that plants rice, stepping backward across the water (SPEC.md §4 "Rice plots").
 *
 * The ground says how far the planting has come (fronts.ts), and everybody stands a step behind that,
 * facing it. Where they are is a sum over the farm and its clock: each keeps to a list of posts, one
 * for every lane and the dike where they sit while the farm starts over, and walks from one to the
 * next. Only what the visitor does is remembered.
 */
import { SIZES } from '../../characters';
import type { Drawn } from '../../drawings/stamps';
import { PEOPLE } from '../../life/config';
import { drawSeedOf, sample } from '../../life/exhaust';
import { walkFlap } from '../../life/people';
import type { VisibleAgent } from '../../life/simulate';
import type { LiveTouch } from '../../touch/touches';
import type { LngLat, WildCue } from '../../wildlife/scene';
import { onTrip, tripFlap } from '../commute';
import { cornerOf, laneTimes, roundOf, shiftOf, WORK, type Farm } from '../farms';
import { PLANTER } from '../figures/planters';
import { laneAt, lanesOf } from '../fronts';
import { inFarm, type Plot, type Spot } from '../land';
import { farmsWith, stand, type Crew, type FieldScene, type Harvest } from '../scene';

export const ROW = {
  /** How many there are, and how much of a lane each needs at least, m. */
  people: [6, 8],
  room: 1.05,
  /** With a small crowd (`WildScene.crowd`) at least so many of them are left. */
  least: 3,
  /** How far behind what is planted their feet stay, m: as far as they reach. */
  gap: 0.85,
  /** A small step back every so many s, how much of that it takes, and how many seedlings between two. */
  step: 2.5,
  moves: 0.3,
  sets: 2,
  /** How much later than the one beside them each steps, as a share of a step, and by their own whim. */
  ripple: [0.17, 0.12],
} as const;
/** From one post to the next. */
const WALK = {
  /** m/s: at ease, to where they rest, and as fast as they like to. A long way to a plot takes more. */
  ease: 1.05,
  rest: 1,
  brisk: 1.3,
  /** To straighten up, to turn round where they get to and to bend down again, s. */
  rise: 0.45,
  turn: 0.55,
  bend: 0.3,
  /** Each goes so much after the one ahead, s. */
  apart: 0.55,
  /** Nobody goes sooner than so long after the last seedling, s, and some take a little longer to rise. */
  done: 0.1,
  whim: 0.8,
  /** The last is at the next plot so long before its planting starts, s, or if they must, so long after. */
  early: 1.5,
  late: 1.5,
  /** How far along the dike they get onto it, and off again, m. */
  slant: 1.2,
  /** The way they face is taken over so much of the way, m, to either side of where they are. */
  look: 0.35,
} as const;
/** At rest: how far apart they sit, m, how evenly, and how much of the dike stays free at its ends. */
const SEAT = { apart: 2.3, uneven: 0.7, ends: 2 } as const;
/** Now and then one of them holds their back: whose turn it may be, every so many s, and for how long. */
const STRETCH = { every: 14, lasts: 3.2, share: 0.6 } as const;
/** The visitor's cursor: how close, m and characters, and how long they still look when it is gone, s. */
const LOOK = { near: [0.9, 1.6], stays: 0.7 } as const;
/** A click: how close, m and characters; how long they wave, s; and how soon the ones beside them do. */
const WAVE = { near: [1.3, 2.5], lasts: 2.8, beside: 0.35, beats: 3 } as const;
/** Bundles of seedlings that wait in the water: one to so many m of a lane, and up to what ground to a character, m. */
const SHEAF = { every: 11, from: 3.5, far: 1.2 } as const;
/** How many characters each needs, beside each other on the screen and one over the other, for each size. */
const PITCH = [[2.8, 1.9], [2, 0.8], [1, 0.8], [1, 0.8], [1, 0.8]] as const; // prettier-ignore
/** Up to how much ground to a character there are people, m, and how far out of the view, m. */
const FAR = 5,
  OUTSIDE = 4;
/** One seedling is heard in so many, at most every so many s, and none after a gap in the frames, s. */
const HEARD = { share: 0.22, apart: 1.1, gap: 1 } as const;

const COLORS = {
  shirts: [0xf2553f, 0x72c8f7, 0xf1efe6, 0xff93c0, 0x3ed0be, 0xf99b40, 0xb98bf0, 0x5f97ff],
  legs: [0x86a8dc, 0xb08a68, 0xaab0ba, 0xd6bf94, 0x9dbb8e],
  hats: [0xf0c040, 0xf0c040, 0xe9cf8c, 0xd9a93c],
  seedlings: 0x4fe04a,
  skin: 0xe69e70,
} as const;
/** What the dice are for. */
const Dice = { people: 401, shirt: 402, hat: 403, legs: 404, whim: 405, stretch: 406, idle: 407, heard: 408, sheaf: 409, seat: 410, glow: 411 } as const; // prettier-ignore

const { seconds: TURN, walk: BREAK, lane: LANE } = WORK.plant;
/** How exactly the edge of the farmland is looked for, m. */
const RIM = 0.5;

const clamp = (at: number, least = 0, most = 1) => Math.min(most, Math.max(least, at));
const smooth = (at: number) => clamp(at) ** 2 * (3 - 2 * clamp(at));
const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Part of the way from facing one way to facing another. */
function turning(from: Spot, to: Spot, share: number): Spot {
  const angle = Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1]);
  const [cos, sin] = [Math.cos(angle * share), Math.sin(angle * share)];
  return [from[0] * cos - from[1] * sin, from[0] * sin + from[1] * cos];
}

/** A lane of a plot, or the dike in front of the first one, `rests`. All of it in the farm's own m and s. */
type Post = {
  plot: Plot;
  rests: boolean;
  /** Seconds into the farm's round. */
  from: number;
  to: number;
  /** Which way the planting goes, from where along the farm, and how far. */
  way: 1 | -1;
  start: number;
  length: number;
  /** The middle of the lane, across the farm, and how far apart they stand. */
  middle: number;
  spacing: number;
  /** Those who were first in the row are last here: they came round a corner in single file. */
  flipped: boolean;
  /** From where to where in the lane each has farmland under them, m: a road may cut a corner off. */
  open: Spot[];
  /** How far out of line each place is, m. */
  aside?: readonly number[];
};
/** The way somebody walks from one post to the next, and when. */
type Leg = {
  from: number;
  to: number;
  path: Spot[];
  ends: number[];
  before: Spot;
  after: Spot;
  /** Whether they are still bent over when they go. */
  bent: boolean;
};
type Person = { id: number; phase: number; colors: readonly [number, number, number]; legs: Leg[] };
type Sheaf = { id: number; at: Spot; from: number; to: number };
export type Plan = {
  /** How long a round of the farm takes, s, and when in it each post is. */
  round: number;
  posts: Post[];
  /** Whether they start the next round the other way about. */
  flips: boolean;
  people: Person[];
  sheaves: Sheaf[];
};

/** How far from where the lane starts the feet of somebody are, m, and what they are at there. */
export function pace(
  { from, to, length }: Pick<Post, 'from' | 'to' | 'length'>,
  phase: number,
  at: number,
): { along: number; within: number; count: number } {
  const steps = Math.max(1, Math.round((to - from) / ROW.step));
  const taken = ((clamp(at, from, to) - from) / (to - from)) * steps + phase;
  const count = Math.floor(taken);
  const within = taken - count;
  const gone = (count + smooth(within / ROW.moves) - phase) * (length / steps);
  // The last bit is planted from the dike.
  return { along: Math.min(length, ROW.gap + Math.max(0, gone)), within, count };
}

/** Where the `i`th of `n` stands across the farm. */
function across({ middle, spacing, flipped, aside }: Post, i: number, n: number) {
  const place = flipped ? n - 1 - i : i;
  return middle + (place - (n - 1) / 2) * spacing + (aside?.[place] ?? 0);
}
function spotAt(post: Post, { phase }: Pick<Person, 'phase'>, i: number, n: number, at: number) {
  const [first, last] = post.open[i]!;
  const along = post.rests ? first : clamp(pace(post, phase, at).along, first, last);
  return [post.start + post.way * along, across(post, i, n)] as Spot;
}
/** When somebody is done with a lane and gets up from it: long ago, if a road cuts theirs short. */
const doneAt = ({ to, open, length }: Post, { phase }: Pick<Person, 'phase'>, i: number) =>
  open[i]![1] < length ? -Infinity : to + WALK.done + phase * WALK.whim;
/** At work they face what is planted, and at rest what is yet to be. */
const facing = ({ rests, way }: Post): Spot => [rests ? way : -way, 0];
const dikeAt = (post: Post) => (post.rests ? post.start : post.start + post.way * post.length);

/**
 * Over which dike along the farm, if any, they get from one post to the next, and whether that turns
 * the row about: round a corner and back they come in single file, whoever was first to the far side.
 */
function detour(farm: Farm, from: Post, to: Post): { by?: number; flips: boolean } {
  if (Math.abs(dikeAt(from) - to.start) < 0.01) return { flips: false };
  if (from.plot.row !== to.plot.row) return { by: farm.border, flips: false };
  const top = from.plot.at[1],
    bottom = top + from.plot.size[1];
  const by = from.middle + to.middle < top + bottom ? top : bottom;
  return { by, flips: true };
}

/** Where the farmland under a lane begins and ends, at one side of it, m from its start. */
function openAt({ start, way, length }: Post, y: number, on: (at: Spot) => boolean): Spot {
  let first = 0,
    last = length;
  const there = (along: number) => on([start + way * along, y]);
  while (first < length && !there(first + RIM / 2)) first += RIM;
  while (last > first && !there(last - RIM / 2)) last -= RIM;
  // Most of a plot is farmland (farms.ts), so a side of a lane without any is rare: they plant there too.
  return first < last ? [first, last] : [0, length];
}

/**
 * Everything a farm's people do in a round; `flipped`, whether they start it the other way about, and
 * `on` says where there is farmland.
 */
export function planOf(farm: Farm, flipped = false, on: (at: Spot) => boolean = () => true): Plan {
  const { seed, order } = farm;
  const posts: Post[] = [];
  const lanes = order.map((plot) => lanesOf(plot.size, LANE));
  const [least, most] = ROW.people;
  const room = Math.floor(Math.min(...lanes.map(({ wide }) => wide)) / ROW.room);
  const n = clamp(least + Math.floor(sample(seed, 0, Dice.people) * (most - least + 1)), least, Math.max(least, room)); // prettier-ignore
  order.forEach((plot, turn) => {
    const { count, wide } = lanes[turn]!;
    const corner = cornerOf('plant', plot);
    const { takes, turn: between } = laneTimes('plant', plot.size);
    for (let lane = 0; lane < count; lane++) {
      const { at, way } = laneAt(plot.size, LANE, corner, (lane + 0.5) / count);
      const from = turn * TURN + BREAK + lane * (takes + between);
      const start = plot.at[0] + (way > 0 ? 0 : plot.size[0]);
      posts.push({ plot, rests: false, from, to: from + takes, way, start, length: plot.size[0], middle: plot.at[1] + at[1], spacing: wide / n, flipped: false, open: [] }); // prettier-ignore
    }
  });
  const round = roundOf('plant', order.length);
  const first = posts[0]!;
  // They sit in front of where they will go on.
  const deep = first.plot.size[1];
  const rest: Post = {
    ...first,
    rests: true,
    from: order.length * TURN,
    to: round,
    middle: first.plot.at[1] + deep / 2,
    spacing: Math.min(SEAT.apart, (deep - SEAT.ends) / n),
    aside: Array.from({ length: n }, (_, i) => (sample(seed, i, Dice.seat) - 0.5) * SEAT.uneven),
  };
  const before: Post = { ...rest, from: -Infinity, to: 0 };
  const all = [before, ...posts, rest];
  const ways = all.slice(1).map((post, i) => detour(farm, all[i]!, post));
  before.flipped = flipped;
  ways.forEach(({ flips }, i) => (all[i + 1]!.flipped = all[i]!.flipped !== flips));
  for (const post of all)
    post.open = Array.from({ length: n }, (_, i) => openAt(post, across(post, i, n), on));

  const shirt = Math.floor(sample(seed, 0, Dice.shirt) * COLORS.shirts.length);
  const pick = (among: readonly number[], i: number, tag: number) =>
    among[Math.floor(sample(seed, i, tag) * among.length)]!;
  const people = Array.from({ length: n }, (_, i): Person => {
    const [ripple, whim] = ROW.ripple;
    return {
      id: drawSeedOf(seed, i),
      phase: (i * ripple + sample(seed, i, Dice.whim) * whim) % 1,
      // No two of the same color in a row.
      colors: [
        COLORS.shirts[(shirt + 3 * i) % COLORS.shirts.length]!,
        pick(COLORS.legs, i, Dice.legs),
        pick(COLORS.hats, i, Dice.hat),
      ],
      legs: [],
    };
  });
  ways.forEach(({ by }, k) => {
    const [from, to] = [all[k]!, all[k + 1]!];
    /** Whether they stay in the plot, and go straight on in the next lane. */
    const near = from.plot === to.plot && !from.rests && !to.rests;
    const stops = WALK.rise + WALK.turn + WALK.bend;
    const queue = (n - 1) * WALK.apart;
    /** How long each may walk if all of them see the last lane through, s. */
    const time = to.from - from.to + WALK.late - WALK.done - queue - stops;
    /** `through` the water of the next plot, which is a shorter way than round it on the dikes. */
    const pathOf = (person: Person, i: number, through: boolean) => {
      const [a, b] = [across(from, i, n), across(to, i, n)];
      const path: Spot[] = [spotAt(from, person, i, n, from.to)];
      // The dikes they walk on, or the edge of the farmland where that ends before them.
      const line = from.start + from.way * from.open[i]![from.rests ? 0 : 1],
        goal = to.start + to.way * to.open[i]![0];
      const side = Math.sign((by ?? b) - a);
      // Off the dike again only past where the lane they come from ends: that is all planted by then.
      const past = Math.min(WALK.slant, (n / 2) * to.spacing + (b - to.middle) * side); // prettier-ignore
      if (by === undefined && Math.abs(b - a) > 2 * WALK.slant)
        path.push([line, a + side * WALK.slant], [goal, b - side * past]);
      else if (by !== undefined) {
        path.push([line, a], [line, by]);
        const { at, size } = to.plot;
        const last = Math.sign(b - by) * Math.min(WALK.slant, Math.abs(b - by));
        if (through) path.push([clamp(line, at[0], at[0] + size[0]), by]);
        else path.push([goal, by], [goal, b - last]);
      }
      // In the next lane some come when it has begun: as far as they are after their first step there.
      path.push(spotAt(to, person, i, n, to.from + (near ? ROW.step : 0)));
      return path;
    };
    const pathsOf = (through: boolean) => {
      const paths = people.map((person, i) => pathOf(person, i, through));
      return { paths, longest: Math.max(...paths.map((path) => lengths(path).at(-1)!)) };
    };
    const dry = pathsOf(false);
    const hurry = !to.rests && dry.longest > time * WALK.brisk;
    const { paths, longest } = hurry && by === farm.border ? pathsOf(true) : dry;
    // Whoever has the least way to the first corner, or is furthest ahead, goes first.
    const ahead = (i: number) => {
      const a = across(from, i, n);
      const side = by === undefined ? across(to, i, n) - a : by - a;
      return by === undefined ? -Math.sign(side) * a : Math.abs(side);
    };
    const file = people.map((_, i) => i).sort((i, j) => ahead(i) - ahead(j) || i - j);
    const speed = to.rests ? WALK.rest : clamp(longest / time, WALK.ease, near ? WALK.brisk : Infinity); // prettier-ignore
    file.forEach((i, rank) => {
      const person = people[i]!;
      const path = paths[i]!;
      const after = rank * WALK.apart;
      const takes = stops + lengths(path).at(-1)! / speed;
      const soonest = from.to + WALK.done + after;
      const starts =
        near || to.rests
          ? soonest
          : Math.max(soonest, to.from - WALK.early - queue + after - takes);
      const bent = !from.rests && starts < doneAt(from, person, i) + WALK.bend;
      const leg: Leg = { from: starts, to: starts + takes, path, ends: [], before: facing(from), after: facing(to), bent }; // prettier-ignore
      // From and to exactly where their work has them at those moments.
      path[0] = spotAt(from, person, i, n, leg.from);
      path[path.length - 1] = spotAt(to, person, i, n, leg.to);
      leg.ends = lengths(path);
      person.legs.push(leg);
    });
  });
  return { round, posts: all, flips: all.at(-1)!.flipped !== flipped, people, sheaves: sheavesOf(farm, posts, round, on) }; // prettier-ignore
}
/** How far along a path each of its corners is, m. */
const lengths = (path: readonly Spot[]) => {
  let far = 0;
  return path.map((spot, i) => (far += i ? apart(path[i - 1]!, spot) : 0));
};

/** The bundles lie there before anybody comes, set down one by one while the row is still elsewhere. */
function sheavesOf(
  { seed, order }: Farm,
  posts: readonly Post[],
  round: number,
  on: (at: Spot) => boolean,
): Sheaf[] {
  let id = 0;
  return posts
    .flatMap((post) => {
      const { plot, from, to, way, start, length, middle, spacing } = post;
      const turn = order.indexOf(plot);
      const [comes, takes] = turn ? [(turn - 1) * TURN + BREAK, TURN - BREAK] : [-40, 80];
      const count = Math.max(0, Math.round((length - SHEAF.from) / SHEAF.every));
      return Array.from({ length: count }, (_, j) => {
        const dice = (tag: number) => sample(seed, id * 8 + tag, Dice.sheaf);
        const along = SHEAF.from + ((j + 0.15 + 0.7 * dice(0)) / count) * (length - SHEAF.from);
        const at: Spot = [start + way * along, middle + (dice(1) - 0.5) * 6 * spacing];
        const sheaf: Sheaf = {
          id: drawSeedOf(seed, 64 + id),
          at,
          from: comes + dice(2) * takes,
          // Somebody takes it up when their feet get there.
          to: from + ((along - ROW.gap - 0.6) / length) * (to - from),
        };
        id++;
        return sheaf;
      });
    })
    .filter(({ at, from, to }) => from < to && to < round && on(at));
}

type Doing = {
  at: Spot;
  way: Spot;
  act: 'plants' | 'walks' | 'stands' | 'stretches' | 'sits';
  step: number;
  /** The seedlings they have set since the round began, while they are at it. */
  sets?: number;
};
/** The drawings of `plants` (figures/planters.ts). */
const Plants = { sets: 0, back: 1, takes: 2, looks: 3, half: 4 } as const;
/** What they do on the dike: they rest, swing a foot, eat, or fan themselves, as often as it is listed. */
const SEATED = [0, 0, 0, 0, 1, 1, 2, 3] as const;

/** What the `i`th of them does `at` seconds into the round. */
export function doingAt(plan: Plan, seed: number, i: number, at: number): Doing {
  const { posts, people } = plan;
  const person = people[i]!;
  const n = people.length;
  const next = person.legs.findIndex((leg) => at < leg.to);
  const leg = person.legs[next];
  if (leg && at >= leg.from) return walking(leg, at, posts[next]!, posts[next + 1]!);
  const post = posts[next < 0 ? posts.length - 1 : next]!;
  const spot = spotAt(post, person, i, n, at);
  const way = facing(post);
  /** How far into its turn whatever they do every so many s is, and the dice for that turn. */
  const beat = (every: number, tag: number) => {
    const turn = Math.floor(at / every);
    return { into: at - turn * every, dice: sample(seed, turn, tag) };
  };
  /** On their feet with nothing to do: they look left and right at times. */
  const glances = () => {
    const { dice } = beat(3.5 + person.phase, Dice.idle + 16 * (i + 1));
    return dice < 0.2 ? 1 : dice < 0.4 ? 2 : 0;
  };
  if (post.rests) {
    const { into, dice } = beat(3 + 0.7 * person.phase, Dice.idle + 16 * (i + 1));
    const does = SEATED[Math.floor(dice * SEATED.length)]!;
    const back = Math.floor(into / 0.45) & 1;
    return { at: spot, way, act: 'sits', step: back ? (does === 3 ? 4 : 0) : does };
  }
  const { into, dice } = beat(STRETCH.every, Dice.stretch);
  const aches = Math.floor((dice / STRETCH.share) * n) === i;
  if (at > post.to + WALK.done) {
    // The plot is done, and it is not yet time to go: they stand up on the dike.
    const since = at - doneAt(post, person, i);
    if (since < 0) return { at: spot, way, act: 'plants', step: Plants.takes };
    if (since < WALK.bend) return { at: spot, way, act: 'plants', step: Plants.half };
    if (aches && into < STRETCH.lasts && into < since)
      return { at: spot, way, act: 'stretches', step: 0 };
    return { at: spot, way, act: 'stands', step: glances() };
  }
  if (at < post.from) return { at: spot, way, act: 'plants', step: Plants.takes };
  const began = at - into,
    free = [person.legs[next - 1]!.to, (leg?.from ?? Infinity) - STRETCH.lasts] as const;
  if (aches && into < STRETCH.lasts && began > free[0] && began < free[1]) {
    const bends = Math.min(into, STRETCH.lasts - into) < WALK.bend;
    return bends
      ? { at: spot, way, act: 'plants', step: Plants.half }
      : { at: spot, way, act: 'stretches', step: 0 };
  }
  const { along, within, count } = pace(post, person.phase, at);
  const [first, last] = post.open[i]!;
  // Nothing to plant for them yet, or no more, where a road cuts the lane short: they wait at its edge.
  const idle = Math.max(first - along, last < post.length ? along - last : 0);
  if (idle > 0)
    return idle < 0.1
      ? { at: spot, way, act: 'plants', step: Plants.half }
      : { at: spot, way, act: 'stands', step: glances() };
  const from = count * ROW.sets;
  // While a foot goes back the hand is on its way to the next one.
  if (within < ROW.moves) {
    const step = within < ROW.moves / 2 ? Plants.back : Plants.takes;
    return { at: spot, way, act: 'plants', step, sets: from - 1 };
  }
  const hand = ((within - ROW.moves) / (1 - ROW.moves)) * ROW.sets;
  const part = hand % 1;
  const step = part < 0.45 ? Plants.sets : part < 0.7 ? Plants.back : Plants.takes;
  return { at: spot, way, act: 'plants', step, sets: from + Math.floor(hand) };
}

/** Up from what they were doing, along the dikes, round to face their work, and down to it. */
function walking(leg: Leg, at: number, from: Post, to: Post): Doing {
  const { path, ends, before, after, bent } = leg;
  const far = ends.at(-1)!;
  const onto = (along: number): Spot => {
    let i = 1;
    while (i < ends.length - 1 && ends[i]! < along) i++;
    const [a, b] = [path[i - 1]!, path[i]!];
    const share = clamp((along - ends[i - 1]!) / (ends[i]! - ends[i - 1]! || 1));
    return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
  };
  const heading = (along: number): Spot => {
    const [a, b] = [onto(clamp(along - WALK.look, 0, far)), onto(clamp(along + WALK.look, 0, far))];
    const long = apart(a, b) || 1;
    return [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  };
  const since = at - leg.from,
    left = leg.to - at;
  if (since < WALK.rise) {
    const spot = path[0]!;
    if (since < WALK.bend / 2 && (bent || from.rests))
      return { at: spot, way: before, act: bent ? 'plants' : 'sits', step: bent ? Plants.half : 0 };
    const way = turning(before, heading(0), smooth(since / WALK.rise));
    return { at: spot, way, act: 'stands', step: 0 };
  }
  const ending = WALK.turn + WALK.bend;
  if (left < ending) {
    const spot = path.at(-1)!;
    if (left < WALK.bend && !to.rests)
      return { at: spot, way: after, act: 'plants', step: Plants.half };
    const way = turning(heading(far), after, smooth((ending - left) / WALK.turn));
    return { at: spot, way, act: 'stands', step: 0 };
  }
  const walks = leg.to - leg.from - WALK.rise - ending;
  const along = ((since - WALK.rise) / walks) * far;
  return { at: onto(along), way: heading(along), act: 'walks', step: walkFlap(along, PEOPLE.stride) }; // prettier-ignore
}

/** Which are left if only every so many are shown: those in the middle, and then evenly out from it. */
const kept = (i: number, n: number, every: number) => (i - ((n - 1) >> 1)) % every === 0;
/** In which order they come as there is room for more. */
function rankOf(i: number, n: number): number {
  const off = Math.abs(i - ((n - 1) >> 1));
  let level = 0;
  while (level < 3 && off % (8 >> level)) level++;
  return level * 16 + off;
}

/** What the visitor's cursor and clicks have somebody do, by `FieldScene.clock`. */
type Mood = { looks?: number; waves?: number };

/**
 * With the sun low, degrees, its colors lie in the water all round them (fields/mirror.ts). Now and then
 * one who isn't bent over it takes that in, so many seconds long.
 */
const GLOW = { sun: [-4, 8], dry: 0.15, every: 14, share: 0.35, shows: 3 } as const;
function takesIn({ clock, sunAltitude, rain }: FieldScene, id: number, act: Doing['act']) {
  const [low, high] = GLOW.sun;
  if (act === 'plants' || act === 'walks' || rain > GLOW.dry) return {};
  if (sunAltitude < low || sunAltitude > high) return {};
  const at = clock + (Math.abs(id) % 97) * 1.7;
  const turn = Math.floor(at / GLOW.every);
  if (at % GLOW.every > GLOW.shows || sample(id, turn, Dice.glow) > GLOW.share) return {};
  return { emoji: { id: `planter/${id}/${turn}`, subject: 'person', mood: 'love' } } as const;
}

export class Planters implements Crew {
  readonly commutes = true;
  private plans = new WeakMap<Farm, [Plan?, Plan?]>();
  private moods = new Map<number, Mood>();
  /** How many seedlings each had set in the last frame, and when that was. */
  private sets = new Map<number, number>();
  private last = -Infinity;
  private heard = -Infinity;
  private poked: LngLat | undefined;

  update(scene: FieldScene): Harvest {
    const { clock, wide, ground } = scene;
    const poked = this.poked;
    this.poked = undefined;
    if (wide > FAR) return {};
    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    const fresh = clock - this.last < HEARD.gap && clock >= this.last;
    this.last = clock;
    const sets = new Map<number, number>();
    for (const [id, { looks = -Infinity, waves = -Infinity }] of this.moods)
      if (clock > looks + LOOK.stays && clock > waves + WAVE.lasts) this.moods.delete(id);
    const click = poked && ground.meters(poked);
    for (const farm of farmsWith(scene, 'plant')) {
      const [plan, at] = this.planAt(scene, farm);
      this.bundles(scene, farm, plan, at, touches);
      if (!scene.out(farm)) continue;
      const { people } = plan;
      const shown = this.shown(scene, farm, plan);
      const trip = scene.trip(farm);
      const doing = shown.map((i): Doing => {
        const now = doingAt(plan, farm.seed, i, at);
        const step = trip && tripFlap(trip, i * 0.37, PEOPLE.stride);
        return step === undefined ? now : { ...onTrip(trip, now.at, now.way), act: 'walks', step };
      });
      /** Where they are seen to be, on the land: who is bent over has their hat ahead of their feet. */
      const seen = doing.map(({ at: [x, y], way: [u, v], act }) => {
        const lean = act === 'plants' ? 0.5 : 0;
        return inFarm(farm, [x + u * lean, y + v * lean]);
      });
      if (click) this.wave(clock, wide, click, shown, people, seen);
      shown.forEach((i, k) => {
        const person = people[i]!;
        const { at: spot, way, act, step, sets: count } = doing[k]!;
        const place = stand(ground, farm, spot, way);
        if (!inside(scene, place)) return;
        const near = scene.pointer && apart(scene.pointer, seen[k]!) < Math.max(LOOK.near[0], LOOK.near[1] * wide); // prettier-ignore
        if (near) this.moods.set(person.id, { ...this.moods.get(person.id), looks: clock });
        const mood = this.moods.get(person.id);
        const walks = act === 'walks';
        const flap = walks ? step : 0;
        added.push({
          kind: 'person',
          ...place,
          flap,
          drawSeed: person.id,
          stays: true,
          fieldLabel:
            act === 'sits'
              ? 'Farmer resting on the dike (simulated)'
              : 'Farmer planting rice (simulated)',
          drawn: dressed(person, act, step, mood, clock),
          ...takesIn(scene, person.id, act),
        });
        if (count === undefined) return;
        sets.set(person.id, count);
        const before = this.sets.get(person.id);
        if (!fresh || before === undefined || count <= before) return;
        if (clock - this.heard < HEARD.apart || sample(person.id, count, Dice.heard) > HEARD.share)
          return;
        this.heard = clock;
        cues.push({ kind: 'seedling', id: person.id, lng: place.lng, lat: place.lat });
      });
    }
    this.sets = sets;
    return { added, touches, cues };
  }

  /** What a farm's people do in the round they are in, and how far into it they are, s. */
  private planAt({ worked, ground, cover }: FieldScene, farm: Farm): [Plan, number] {
    // As long as the farm is the same, so is the map under it (fields/index.ts `look`).
    let plans = this.plans.get(farm);
    if (!plans) this.plans.set(farm, (plans = []));
    const on = (at: Spot) => cover.at(ground.mapIn(farm, at)) !== false;
    const first = (plans[0] ??= planOf(farm, false, on));
    const time = worked(farm);
    const { turn, since, rests = 0 } = shiftOf(farm, 'plant', time);
    const { round } = first;
    const at = turn * TURN + since + rests * WORK.plant.rest * TURN;
    // Every other round, if they end one the other way about than they began it.
    const odd = Math.floor((time - at) / round) & 1;
    return [first.flips && odd ? (plans[1] ??= planOf(farm, true, on)) : first, at];
  }

  /** Who of a farm there is room for: fewer in a small crowd, and from afar. */
  private shown({ wide, tall, crowd }: FieldScene, farm: Farm, { people, posts }: Plan): number[] {
    const n = people.length;
    const size = SIZES.filter((from) => wide >= from).length;
    const spacing = Math.min(...posts.map((post) => post.spacing));
    const [beside, over] = PITCH[size]!;
    const room = farm.down ? beside * wide : over * tall;
    let every = 1;
    while (every < 8 && every * spacing < room * 0.95) every++;
    const most = Math.max(ROW.least, Math.ceil(n * crowd));
    const all = people.map((_, i) => i);
    const ranks = [...all].sort((i, j) => rankOf(i, n) - rankOf(j, n) || i - j).slice(0, most);
    return all.filter((i) => kept(i, n, every) && ranks.includes(i));
  }

  private bundles(
    { wide, ground, bounds }: FieldScene,
    farm: Farm,
    { sheaves, round }: Plan,
    at: number,
    touches: LiveTouch[],
  ) {
    if (wide > SHEAF.far) return;
    const size = Math.min(SIZES.filter((from) => wide >= from).length, PLANTER.sheaf.sizes.length - 1); // prettier-ignore
    for (const { id, at: spot, from, to } of sheaves) {
      // The first of a round are set down before it begins.
      if ((at < from || at >= to) && at - round < from) continue;
      const [lng, lat] = ground.mapIn(farm, spot);
      if (!inside({ bounds }, { lng, lat })) continue;
      touches.push({
        id,
        at: [lng, lat],
        age: 0,
        seconds: Infinity,
        layer: 'ground',
        under: true,
        draw: ({ art }) =>
          art(
            {
              key: `planter/sheaf${size}`,
              art: () => PLANTER.sheaf.sizes[size]![0]!,
              bare: true,
            },
            0,
            0,
            [COLORS.seedlings],
          ),
      });
    }
  }

  /** Whoever is nearest to a click waves back, and then the ones beside them. */
  private wave(
    clock: number,
    wide: number,
    click: Spot,
    shown: readonly number[],
    people: readonly Person[],
    seen: readonly Spot[],
  ) {
    const reach = Math.max(WAVE.near[0], WAVE.near[1] * wide);
    let best = -1;
    seen.forEach((spot, k) => {
      if (
        apart(spot, click) < reach &&
        (best < 0 || apart(spot, click) < apart(seen[best]!, click))
      )
        best = k;
    });
    if (best < 0) return;
    for (const [k, late] of [
      [best, 0],
      [best - 1, WAVE.beside],
      [best + 1, 1.6 * WAVE.beside],
    ] as const) {
      const person = people[shown[k] ?? -1];
      if (!person) continue;
      const mood = this.moods.get(person.id);
      if (mood?.waves !== undefined && clock < mood.waves + WAVE.lasts) continue;
      this.moods.set(person.id, { ...mood, waves: clock + late });
    }
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.moods.clear();
    this.sets.clear();
    this.poked = undefined;
    this.last = this.heard = -Infinity;
  }
}

const LATITUDE_M = 111_320;
/** Whether a place is in the view, or close enough to it to be seen to come in. */
function inside(
  { bounds: [west, south, east, north] }: Pick<FieldScene, 'bounds'>,
  { lng, lat }: { lng: number; lat: number },
): boolean {
  const y = OUTSIDE / LATITUDE_M,
    x = y / Math.cos((lat * Math.PI) / 180);
  return lng > west - x && lng < east + x && lat > south - y && lat < north + y;
}

/** What somebody looks like at what they do, the visitor's doings over it. */
function dressed(
  { colors }: Person,
  act: Doing['act'],
  step: number,
  mood: Mood | undefined,
  clock: number,
): Drawn[] {
  const [shirt, legs, hat] = colors;
  const bare = true;
  const bent = (step: number): Drawn[] => [
    { figure: PLANTER.plants, step, colors: [shirt, COLORS.seedlings, hat], bare },
  ];
  const waved = mood?.waves === undefined ? -1 : clock - mood.waves;
  const waves = waved >= 0 && waved < WAVE.lasts;
  const looks = mood?.looks !== undefined && clock - mood.looks < LOOK.stays;
  const beat = Math.floor(waved * WAVE.beats) & 1;
  if (act === 'plants') {
    if (!waves) return bent(looks && step !== Plants.half ? Plants.looks : step);
    // Up, a wave, and down again.
    if (Math.min(waved, WAVE.lasts - waved) < WALK.bend) return bent(Plants.half);
    act = 'stands';
  }
  if (act === 'stretches' && waves) act = 'stands';
  // The two drawings of an arm in the air, out to whoever is there (figures/people.ts `idle`).
  if (act === 'stands' && waves) step = 8 + beat;
  const drawn: Drawn[] = [{ figure: PLANTER[act], step, colors: [shirt, legs, hat], bare }];
  if (looks || waves) drawn.push({ figure: PLANTER.face, colors: [COLORS.skin], bare });
  if (waves && act !== 'stands')
    drawn.push({ figure: PLANTER.waves, step: beat, colors: [COLORS.skin], bare });
  return drawn;
}
