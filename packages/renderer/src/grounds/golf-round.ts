/**
 * A round of golf (SPEC.md §4 "Golf"): how a cart with two players gets from tee to tee, where it stops,
 * and who then hits which ball where. All of it goes by the shared time, so everyone sees the same
 * round, and nothing about it is kept.
 */
import type { Spot } from '../fields/land';
import { sample } from '../life/random';
import type { Course, Hole } from './course';

export const ROUND = {
  /** How fast a cart goes, m/s, and how it gathers speed and brakes, m/s². */
  goes: 4.5,
  gathers: 1.2,
  /** How far from the middle of a fairway it drives, and beside a tee and past the edge of a green, m. */
  aside: 8,
  tee: 7,
  green: 4,
  /** How long it stands: at a tee, by a ball that lies on the way, and at a green, s. */
  stands: { tee: 26, way: 40, green: 50 },
  /** When either of them hits, s after it has stopped. */
  hits: { tee: [9, 16], way: [16, 24], green: [15, 22, 29, 36] },
  /** They get off after so long, walk so fast, m/s, and stay so long after the last ball. */
  off: 0.6,
  walks: 1.4,
  stays: 2,
  /** How far from their ball they stand, m. */
  stance: 0.75,
  /** A ball is in the air for so long and a little more for every meter, s; and on the green for so long. */
  flies: [2.4, 1 / 45],
  rolls: 1.8,
  /** Between two carts there is so much time at least, s, and no more go round than this. */
  apart: 30,
  most: 8,
} as const;
const Dice = { along: 701, across: 702, green: 703, way: 704, near: 705 } as const;

export type StopKind = 'tee' | 'way' | 'green';
export type Stop = {
  hole: number;
  /** Which of the hole's places it is at: 0 is its tee. */
  shot: number;
  kind: StopKind;
  /** How far round the course that is, m, and when it gets there, s, and for how long. */
  at: number;
  comes: number;
  lasts: number;
};
export type Round = {
  course: Course;
  /** The carts' way round, closed, and how far along it each corner is, m. */
  way: readonly Spot[];
  far: Float64Array;
  stops: readonly Stop[];
  /** How long all of it takes, s, and how many carts go round at once. */
  lasts: number;
  carts: number;
};

const minus = (a: Spot, b: Spot): [number, number] => [a[0] - b[0], a[1] - b[1]];
/** So far along `way` from a place and to its right, m, as the map lies. */
export const off = ([x, y]: Spot, [u, v]: Spot, along: number, right = 0): [number, number] => [
  x + u * along - v * right,
  y + v * along + u * right,
];
export function unit([x, y]: Spot): [number, number] {
  const long = Math.hypot(x, y) || 1;
  return [x / long, y / long];
}
const lengthsOf = (line: readonly Spot[]) => {
  const far = new Float64Array(line.length);
  for (let i = 1; i < line.length; i++) far[i] = far[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]); // prettier-ignore
  return far;
};
/** Where one is so far along a line, and which way it goes there. */
export function alongLine(line: readonly Spot[], far: Float64Array, at: number): { at: Spot; way: Spot } {
  let [low, high] = [1, line.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (far[middle]! < at) low = middle + 1;
    else high = middle;
  }
  const [a, b] = [line[low - 1]!, line[low]!];
  const long = far[low]! - far[low - 1]! || 1;
  const t = Math.max(0, Math.min(1, (at - far[low - 1]!) / long));
  return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], way: unit(minus(b, a)) };
} // prettier-ignore

/** How many full shots a hole takes before the putts. */
export const shotsOf = ({ par }: Hole) => Math.max(1, par - 2);
/** How far along its hole a ball lies after so many shots, 0-1. */
const reached = (hole: Hole, shot: number) => Math.min(1, (1.15 * shot) / (shotsOf(hole) + 0.15));

/** Each corner cut off twice, so that nobody turns on the spot. */
function rounded(line: readonly Spot[]): Spot[] {
  let now = [...line];
  for (let pass = 0; pass < 2; pass++)
    now = now.flatMap((a, i): Spot[] => {
      const b = now[i + 1];
      if (!b) return [a];
      const cut = (t: number): Spot => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      return i ? [cut(0.25), cut(0.75)] : [a, cut(0.75)];
    });
  return now;
}

/** How long a cart takes over so many m, s, and how far it is after some of that. */
export function driveTime(long: number): number {
  const { goes, gathers } = ROUND;
  const full = (goes * goes) / gathers;
  return long < full ? 2 * Math.sqrt(long / gathers) : long / goes + goes / gathers;
}
export function driven(long: number, time: number): number {
  const { goes, gathers } = ROUND;
  const all = driveTime(long);
  const t = Math.max(0, Math.min(all, time));
  const half = Math.min(t, all - t);
  const top = Math.min(goes, Math.sqrt(long * gathers));
  const begins = top / gathers;
  const got = half < begins ? (gathers * half * half) / 2 : (top * begins) / 2 + top * (half - begins); // prettier-ignore
  return t <= all / 2 ? got : long - got;
}

export function roundOf(course: Course): Round {
  const places: { spot: Spot; stop?: Pick<Stop, 'hole' | 'shot' | 'kind'> }[] = [];
  const { holes } = course;
  holes.forEach((hole, h) => {
    const { line, green } = hole;
    const [cx, cy, long, wide] = green;
    const next = holes[(h + 1) % holes.length]!.line[0]!;
    const last = unit(minus(line.at(-1)!, line.at(-2)!));
    // On the side on which it goes on to the next tee, so that no cart crosses the green.
    const [nx, ny] = minus(next, [cx, cy]);
    const side = last[0] * ny - last[1] * nx < 0 ? -1 : 1;
    const far = lengthsOf(line);
    const all = far.at(-1)!;
    const beside = (at: number, aside: number) => {
      const found = alongLine(line, far, at);
      return off(found.at, found.way, 0, side * aside);
    };
    places.push({ spot: beside(0, ROUND.tee), stop: { hole: h, shot: 0, kind: 'tee' } });
    const shots = shotsOf(hole);
    const stops = Array.from({ length: shots - 1 }, (_, i) => reached(hole, i + 1) * all);
    const reach = Math.max(long, wide) + ROUND.green;
    const marks = [...far.slice(1, -1), ...stops, 30].filter((at) => at < all - 1.6 * reach).sort((a, b) => a - b); // prettier-ignore
    for (const at of marks) {
      const shot = stops.indexOf(at) + 1;
      places.push({ spot: beside(at, ROUND.aside), ...(shot && { stop: { hole: h, shot, kind: 'way' as const } }) }); // prettier-ignore
    }
    places.push({ spot: off([cx, cy], last, 0, side * reach), stop: { hole: h, shot: shots, kind: 'green' } }); // prettier-ignore
  });
  const way = rounded([...places.map(({ spot }) => spot), places[0]!.spot]);
  const far = lengthsOf(way);
  const stops: Stop[] = [];
  let [corner, clock, before] = [0, 0, 0];
  for (const { spot, stop } of places) {
    if (!stop) continue;
    // Where the rounded way comes nearest to it, on from the last one.
    let [best, least] = [corner, Infinity];
    for (let i = corner; i < way.length; i++) {
      const away = Math.hypot(way[i]![0] - spot[0], way[i]![1] - spot[1]);
      if (away < least) [best, least] = [i, away];
      if (away > least + 40) break;
    }
    corner = best;
    const at = far[best]!;
    if (stops.length) clock += driveTime(at - before);
    before = at;
    const lasts = ROUND.stands[stop.kind];
    stops.push({ ...stop, at, comes: clock, lasts });
    clock += lasts;
  }
  const lasts = clock + driveTime(far.at(-1)! - before);
  // Nobody has to wait for those ahead of them.
  const longest = Math.max(...holes.map((_, h) => {
    const own = stops.filter(({ hole }) => hole === h);
    return own.at(-1)!.comes + own.at(-1)!.lasts - own[0]!.comes;
  })); // prettier-ignore
  const carts = Math.max(1, Math.min(ROUND.most, Math.floor(lasts / (longest + ROUND.apart))));
  return { course, way, far, stops, lasts, carts };
}

/** Where a cart is, and at which of its stops, or since which. */
export type CartNow = {
  /** Which time round it is: the dice are others then. */
  seed: number;
  at: Spot;
  way: Spot;
  stop: Stop;
  /** How long ago it came there, s; and whether it still stands there. */
  since: number;
  stands: boolean;
};
export function cartAt(round: Round, seed: number, cart: number, time: number): CartNow {
  const { stops, lasts, carts, way, far } = round;
  const gone = time + (cart / carts) * lasts;
  const lap = Math.floor(gone / lasts);
  const into = gone - lap * lasts;
  let i = stops.length - 1;
  while (i > 0 && stops[i]!.comes > into) i--;
  const stop = stops[i]!;
  const since = into - stop.comes;
  const to = stops[i + 1]?.at ?? far.at(-1)!;
  const at = stop.at + (since > stop.lasts ? driven(to - stop.at, since - stop.lasts) : 0);
  // What it heads for lies about its own length ahead.
  const [back, ahead] = [alongLine(way, far, at - 0.9).at, alongLine(way, far, at + 0.9).at];
  return {
    seed: seed + cart * 977 + (lap % 4096) * 131,
    at: alongLine(way, far, at).at,
    way: unit(minus(ahead, back)),
    stop,
    since,
    stands: since < stop.lasts,
  };
}

/** Where a player's ball lies after so many shots of a hole. */
export function ballAt({ course }: Round, seed: number, player: number, h: number, shot: number): Spot {
  const hole = course.holes[h]!;
  const { line, green } = hole;
  const own = seed + h * 37 + player * 7;
  const dice = (tag: number) => sample(own, shot, tag);
  if (shot >= shotsOf(hole)) {
    const [x, y, long, wide, turn] = green;
    const round = dice(Dice.way) * 2 * Math.PI;
    const r = 0.3 + 0.4 * dice(Dice.green);
    const [u, v] = [Math.cos(round) * long * r, Math.sin(round) * wide * r];
    return [x + u * Math.cos(turn) - v * Math.sin(turn), y + u * Math.sin(turn) + v * Math.cos(turn)]; // prettier-ignore
  }
  const far = lengthsOf(line);
  const { at, way } = alongLine(line, far, reached(hole, shot) * far.at(-1)!);
  // Each has a peg of their own on the tee.
  if (!shot) return off(at, way, 0, player ? -0.8 : 0.8);
  return off(at, way, 9 * (dice(Dice.along) - 0.5), 0.66 * course.wide * (dice(Dice.across) - 0.5));
} // prettier-ignore

/** One ball that is hit: when, s after the cart has stopped, and from where to where. */
export type Hit = {
  player: 0 | 1;
  at: number;
  from: Spot;
  to: Spot;
  /** How long it is on its way, s, and how high it goes, m: a putt stays down. */
  flies: number;
  high: number;
  /** How well it went: into the cup, or how far from the middle of the fairway, 0-1. */
  holed: boolean;
  wild: number;
};
export function hitsAt(round: Round, seed: number, { hole: h, shot, kind }: Stop): Hit[] {
  const hole = round.course.holes[h]!;
  const times = ROUND.hits[kind];
  const cup: Spot = [hole.green[0], hole.green[1]];
  return times.map((at, i): Hit => {
    const player = (i % 2) as 0 | 1;
    const lies = ballAt(round, seed, player, h, shot);
    if (kind === 'green') {
      // The first putt stops short of the cup, and the second one is in.
      const dice = sample(seed + h, player, Dice.near);
      const [dx, dy] = unit(minus(lies, cup));
      const short: Spot = [cup[0] + dx * (0.5 + 0.7 * dice), cup[1] + dy * (0.5 + 0.7 * dice)];
      const second = i > 1;
      return { player, at, from: second ? short : lies, to: second ? cup : short, flies: second ? 0.7 : ROUND.rolls, high: 0, holed: second, wild: 0 }; // prettier-ignore
    }
    const to = ballAt(round, seed, player, h, shot + 1);
    const long = Math.hypot(to[0] - lies[0], to[1] - lies[1]);
    const lands = shot + 1 < shotsOf(hole);
    const wild = lands ? 2 * Math.abs(sample(seed + h * 37 + player * 7, shot + 1, Dice.across) - 0.5) : 0; // prettier-ignore
    return { player, at, from: lies, to, flies: ROUND.flies[0] + long * ROUND.flies[1], high: long * 0.17, holed: false, wild }; // prettier-ignore
  });
}

/** Which way one looks at a ball that goes that way: it lies before them, and where it goes is to their left. */
export const facing = ({ from, to }: Pick<Hit, 'from' | 'to'>): Spot => {
  const [u, v] = unit(minus(to, from));
  return [-v, u];
};

/** What a player is up to, s after the cart has stopped, or nothing while they sit in it. */
export type PlayerNow = {
  at: Spot;
  /** Which way they look. */
  way: Spot;
  /** How far they have walked, m, while they do. */
  walked?: number;
  /** The ball that they are about to hit, or have hit. */
  hit?: Hit;
};
export function playerAt(
  player: 0 | 1,
  { at: cart, way, since, stop, stands }: CartNow,
  hits: readonly Hit[],
): PlayerNow | undefined {
  if (!stands || since < ROUND.off) return undefined;
  const own = hits.filter((hit) => hit.player === player);
  const side = player ? 1 : -1;
  const door = off(cart, way, 0.1, side * 0.95);
  const over = hits.at(-1)!.at + ROUND.stays;
  // From the cart to each of their balls, and back.
  const places = [door, ...own.map((hit) => off(hit.from, facing(hit), -ROUND.stance)), door];
  let leaves: number = ROUND.off;
  for (let i = 1; i < places.length; i++) {
    const [a, b] = [places[i - 1]!, places[i]!];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Back in time for the cart to go on.
    const back = i === places.length - 1;
    const pace = back ? Math.max(ROUND.walks, long / (stop.lasts - over - 0.4)) : ROUND.walks;
    const comes = leaves + long / pace;
    if (since < comes) {
      const t = (since - leaves) / (comes - leaves);
      return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], way: unit(minus(b, a)), walked: long * t }; // prettier-ignore
    }
    if (back) return undefined;
    const hit = own[i - 1]!;
    // They look after it, and at the other one's.
    leaves = i === own.length ? over : hit.at + hit.flies;
    if (since < leaves) return { at: b, way: facing(hit), hit };
  }
  return undefined;
}

/** Where a ball is so many s after it was hit, m, and how high: it runs on a little where it comes down. */
export function flying({ from, to, flies, high }: Hit, age: number): { at: Spot; up: number } {
  const t = Math.max(0, Math.min(1, age / flies));
  const lands = high ? 0.8 : 0;
  const [air, rest] = [0.94, 0.06];
  const p = !high ? 1 - (1 - t) ** 2 : t < lands ? (t / lands) * air : air + rest * (1 - (1 - (t - lands) / (1 - lands)) ** 2); // prettier-ignore
  const f = Math.min(1, t / (lands || 1));
  return {
    at: [from[0] + (to[0] - from[0]) * p, from[1] + (to[1] - from[1]) * p],
    up: 4 * high * f * (1 - f),
  };
}
