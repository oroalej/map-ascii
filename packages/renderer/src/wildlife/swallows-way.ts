/**
 * Where the swallows gather at sunset (swallows.ts), the round they fly there, and the shape of their
 * flock. The place and the round follow from the tile alone and the shape from the shared time, so
 * all who look at a flock see it alike. Which of two homes close together has one may depend on the
 * way a visitor came (`homesIn`).
 */
import {
  localMetricProjection,
  metersPerUnit,
  TILE_EXTENT,
  tileToLngLat,
  utilitySeed,
} from '@atlas/shared';
import { Habitat } from '../life/birds';
import { sample } from '../life/exhaust';
import type { LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { ramp } from '../life/sky';
import { between } from '../touch/ink';
import { smooth } from './roost-trees';
import type { LngLat } from './scene';

export const HOME = {
  /** How deep its tile is: a coarser one stands in for those that are still loading, and has none. */
  tile: 16,
  /**
   * How far from the edges of its tile it is, as a share of the tile's side, which is some 600 m: so
   * most of what is around it is in there too.
   */
  inset: 0.12,
  /** Two closer than this, m, have only one flock. */
  apart: 560,
  /**
   * Fields are looked for so far around it, m, and houses, which it keeps away from: over a town the
   * flock would be lost among the roofs. The closer one is the more it counts.
   */
  around: 110,
  /** How many fields a house makes up for; with fewer than so many left there is no home. */
  house: 0.7,
  least: 5,
  /** What open water and a park are worth where a tile has no field, in fields. */
  water: 14,
  park: 6,
} as const;

export const WAY = {
  /** How far the round reaches from its middle, m, east and west, and north and south. */
  reach: [84, 56],
  /** How many straight runs it has, and how long they are, m: along the map, and up and down it. */
  runs: [10, 13],
  along: [48, 100],
  upward: [36, 64],
  shortest: 26,
  /** How far aside from straight along or up the map a run goes, radians: the arrows then fit it. */
  lean: 0.36,
  /** How many of the turns go right back. */
  back: 0.36,
  /** How wide the turns are, m from their middle on average. */
  round: 8.5,
  /** Meters between two of its points. */
  step: 1,
} as const;

export const SHAPE = {
  /** The most birds a flock has. */
  birds: 300,
  /** From its middle to its edge where it is a ball, m, and how many times as long it gets. */
  radius: 36,
  long: [0.95, 1.55],
  /** How far its ends hang back or run ahead of its middle, as a share of its length. */
  bend: 0.42,
  /** How much of its width a neck takes at most. */
  neck: 0.55,
  /** How far the birds drift in it, m, all of a part of it together and each by itself. */
  drift: 5,
  own: 0.5,
  /**
   * How far ahead on the round those at its front are, m for each m from its middle: a turn runs
   * through the flock as fast as they fly over this.
   */
  ahead: 0.4,
} as const;

const TAU = 2 * Math.PI;

/** A round: a point every `WAY.step` m, east and north of its middle, and the way it goes there. */
export type Way = {
  length: number;
  /** x, y, the way as a unit vector, and how hard it turns there: to the left 0-1, to the right 0 to -1. */
  points: Float32Array;
};
const STRIDE = 5;

/** Which way each run goes, radians from east to north, and how far it turns after it. */
function runsOf(seed: number, count: number) {
  const own = (i: number, tag: number) => sample(seed, i, tag);
  let quarter = Math.floor(4 * own(0, 1));
  const ways: number[] = [],
    lengths: number[] = [];
  for (let i = 0; i < count; i++) {
    ways.push((quarter * TAU) / 4 + WAY.lean * (2 * own(i, 2) - 1));
    lengths.push(between(quarter & 1 ? WAY.upward : WAY.along, own(i, 3)));
    quarter += own(i, 4) < WAY.back ? 2 : own(i, 5) < 0.5 ? 1 : 3;
  }
  const turns = ways.map((way, i) => {
    const by = ways[(i + 1) % count]! - way;
    return by - Math.round(by / TAU) * TAU;
  });
  return { ways, lengths, turns };
}

/** Calls `visit` with each point of a turn by so many radians, from its start, m, and the way there. */
function turning(
  way: number,
  by: number,
  visit: (x: number, y: number, way: number, hard: number) => void,
) {
  const long = Math.abs(by) * WAY.round;
  const parts = Math.max(1, Math.round(long / 0.5));
  let [x, y] = [0, 0];
  for (let i = 0; i < parts; i++) {
    // It leans into it and out of it.
    const at = (i + 0.5) / parts;
    const now = way + by * (at - Math.sin(TAU * at) / TAU);
    x += (Math.cos(now) * long) / parts;
    y += (Math.sin(now) * long) / parts;
    visit(x, y, now, (Math.sign(by) * (1 - Math.cos(TAU * at))) / 2);
  }
}

/** How far a round reaches to either side of its middle, and where that is, across and up the map. */
const endsOf = (points: readonly (readonly number[])[]) =>
  [0, 1].map((axis) => {
    let [least, most] = [Infinity, -Infinity];
    for (const point of points) {
      least = Math.min(least, point[axis]!);
      most = Math.max(most, point[axis]!);
    }
    return { middle: (least + most) / 2, over: (most - least) / 2 / WAY.reach[axis]! };
  });
const overOf = (ends: ReturnType<typeof endsOf>) => Math.max(...ends.map(({ over }) => over));

/**
 * A round that ends where it began, or undefined if its runs are too short, or if it surely reaches
 * further than so many times `WAY.reach`.
 */
function roundOf(seed: number, count: number, most: number) {
  const { ways, lengths, turns } = runsOf(seed, count);
  if (turns.some((by) => Math.abs(by) < 0.9)) return undefined;
  // How far it is off at the end, and how that changes with the length of each run.
  let [x, y, xx, xy, yy] = [0, 0, 0, 0, 0];
  const corners = ways.map((way, i) => {
    const [cos, sin] = [Math.cos(way), Math.sin(way)];
    let [dx, dy] = [0, 0];
    turning(way, turns[i]!, (tx, ty) => ([dx, dy] = [tx, ty]));
    x += lengths[i]! * cos + dx;
    y += lengths[i]! * sin + dy;
    xx += cos * cos;
    xy += cos * sin;
    yy += sin * sin;
    return { cos, sin, dx, dy };
  });
  const det = xx * yy - xy * xy;
  if (det < 1) return undefined;
  const [px, py] = [(yy * x - xy * y) / det, (xx * y - xy * x) / det];
  const runs = corners.map(({ cos, sin }, i) => lengths[i]! - px * cos - py * sin);
  if (runs.some((long) => long < WAY.shortest)) return undefined;
  [x, y] = [0, 0];
  const passed = corners.map(({ cos, sin, dx, dy }, i) => {
    x += cos * runs[i]! + dx;
    y += sin * runs[i]! + dy;
    return [x, y];
  });
  if (overOf(endsOf(passed)) >= most) return undefined;
  const raw: number[][] = [];
  corners.forEach(({ cos, sin }, i) => {
    const [x0, y0] = passed[i - 1] ?? [0, 0];
    const long = runs[i]!;
    const parts = Math.round(long / 0.5);
    for (let k = 1; k <= parts; k++)
      raw.push([x0! + (cos * long * k) / parts, y0! + (sin * long * k) / parts, ways[i]!, 0]);
    turning(ways[i]!, turns[i]!, (tx, ty, now, hard) =>
      raw.push([x0! + cos * long + tx, y0! + sin * long + ty, now, hard]),
    );
  });
  return raw;
}

/** The round of a flock. */
export function wayOf(seed: number): Way {
  let best: { raw: number[][]; ends: ReturnType<typeof endsOf>; over: number } | undefined;
  for (let i = 0; i < 160 && !(best && best.over <= 1); i++) {
    const own = seed ^ Math.imul(i + 1, 0x85ebca6b);
    const [few, many] = WAY.runs;
    const count = few + Math.floor((many - few + 1) * sample(own, 0, 6));
    const raw = roundOf(own, count, best?.over ?? Infinity);
    if (!raw) continue;
    const ends = endsOf(raw),
      over = overOf(ends);
    if (!best || over < best.over) best = { raw, ends, over };
  }
  if (!best) throw new Error('No round for a flock');
  const { raw, ends } = best;
  // Evenly spaced points, so that a place along it is one lookup.
  const points: number[] = [];
  let [length, next] = [0, 0];
  raw.forEach((to, i) => {
    const from = raw.at(i - 1)!;
    const long = Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!);
    for (; next < length + long; next += WAY.step) {
      const at = (next - length) / long;
      const [x, y] = ends.map(
        ({ middle }, axis) => from[axis]! + (to[axis]! - from[axis]!) * at - middle,
      );
      points.push(x!, y!, Math.cos(to[2]!), Math.sin(to[2]!), to[3]!);
    }
    length += long;
  });
  return { length: points.length / STRIDE, points: Float32Array.from(points) };
}

/** A place on a round: m east and north of its middle, the way it goes there, and how hard it turns (`Way`). */
export type Spot = { x: number; y: number; east: number; north: number; turns: number };
/** Where a round is so many m along it. */
export function spotOn({ points, length }: Way, along: number, out: Spot) {
  const at = along - Math.floor(along / length) * length;
  const from = Math.floor(at) % length,
    share = at - Math.floor(at);
  const [i, k] = [from * STRIDE, ((from + 1) % length) * STRIDE];
  out.x = points[i]! + (points[k]! - points[i]!) * share;
  out.y = points[i + 1]! + (points[k + 1]! - points[i + 1]!) * share;
  out.east = points[i + 2]!;
  out.north = points[i + 3]!;
  out.turns = points[i + 4]!;
}

/** Each bird's place in the flock, x and y in a circle of 1 round its middle. */
let places: Float32Array | undefined;
/**
 * The first so many of them are spread out as evenly as all of them are, so that fewer birds make
 * the same flock. There are thick and thin parts, and toward its edge it frays.
 */
export function placesOf(): Float32Array {
  if (places) return places;
  const all = new Float32Array(SHAPE.birds * 2);
  const thick = (x: number, y: number, out: number) => {
    const lumps =
      0.5 + 0.28 * Math.sin(4.3 * x + 2.1 * y + 1) + 0.22 * Math.sin(5.9 * y - 3.4 * x + 2.6);
    return (1 - out ** 1.6) * (0.25 + lumps) + 0.045;
  };
  for (let i = 0, tries = 0; i < SHAPE.birds; i++) {
    let far = -1;
    for (let k = 0; k < 14; k++, tries++) {
      const [angle, out] = [TAU * sample(tries, 0, 7), Math.sqrt(sample(tries, 1, 7))];
      const x = Math.cos(angle) * out,
        y = Math.sin(angle) * out;
      // How far it is from the nearest of the others, squared.
      const much = thick(x, y, out);
      let near = 16 * much;
      for (let j = 0; j < 2 * i && near > far; j += 2) {
        const dx = all[j]! - x,
          dy = all[j + 1]! - y;
        near = Math.min(near, (dx * dx + dy * dy) * much);
      }
      if (near <= far) continue;
      far = near;
      all[2 * i] = x;
      all[2 * i + 1] = y;
    }
  }
  return (places = all);
}

/** The shape of a flock at a time: what `placeIn` needs of it for each bird. */
export type Shape = {
  /** How long and how wide it is, m from its middle, and which way it lies. */
  long: number;
  wide: number;
  cos: number;
  sin: number;
  /** How far its ends are to one side, m. */
  bend: number;
  /** Where its neck is, and how much of its width it takes. */
  neckAt: number;
  neck: number;
  /** Who turns first: m ahead on the round for each m east and north. */
  aheadEast: number;
  aheadNorth: number;
  time: number;
  phase: number;
};
export function shapeAt(seed: number, time: number, out: Shape) {
  const own = (tag: number) => TAU * sample(seed, 0, tag);
  const wave = (period: number, tag: number) => Math.sin((TAU * time) / period + own(tag));
  const lies = own(21) + time / 45 + 0.55 * wave(83, 22);
  const long = between(SHAPE.long, 0.5 + 0.34 * wave(41, 23) + 0.16 * wave(23, 24));
  const first = own(25) - time / 37 + 0.8 * wave(71, 26);
  out.long = SHAPE.radius * long;
  out.wide = SHAPE.radius / long;
  out.cos = Math.cos(lies);
  out.sin = Math.sin(lies);
  out.bend = SHAPE.bend * out.long * wave(37, 30);
  out.neckAt = 0.25 * wave(37, 27);
  out.neck = SHAPE.neck * smooth(ramp(wave(43, 28), 0.1, 0.8));
  out.aheadEast = SHAPE.ahead * Math.cos(first);
  out.aheadNorth = SHAPE.ahead * Math.sin(first);
  out.time = time;
  out.phase = own(29);
}
/** Where someone with a place in the circle is in the flock, m east and north of its middle. */
export function placeIn(shape: Shape, x: number, y: number, out: { x: number; y: number }) {
  const { time, phase, neckAt, neck } = shape;
  const off = (x - neckAt) / 0.28;
  const thin = neck ? 1 - neck * Math.exp(-off * off) : 1;
  const u = shape.long * x,
    v = shape.wide * y * thin + shape.bend * (x * x - 0.3);
  const east = u * shape.cos - v * shape.sin,
    north = u * shape.sin + v * shape.cos;
  // Its parts drift against each other, slowly, and it frays and gathers.
  const a = phase + 0.31 * time,
    b = phase * 1.7 - 0.23 * time;
  const { drift } = SHAPE;
  out.x =
    east + drift * (0.62 * Math.sin(north / 11 + a) + 0.38 * Math.sin((north - east) / 7 + b));
  out.y =
    north + drift * (0.62 * Math.sin(east / 12 - b) + 0.38 * Math.sin((east + north) / 8 - a));
}

export type Home = {
  seed: number;
  /** 0-1: of two that are close together, the one with the lower has the flock. */
  rank: number;
  at: LngLat;
  way: Way;
};

function findHome({ tile, life }: LifeTile): Omit<Home, 'way'> | undefined {
  const { roosts, roostHabitats, obstacles, obstacleStarts, obstacleClosed } = life;
  if (!roostHabitats.length) return undefined;
  const seed = utilitySeed(`flock:${tile.z}/${tile.x}/${tile.y}`);
  const [least, most] = [HOME.inset * TILE_EXTENT, (1 - HOME.inset) * TILE_EXTENT];
  const around = HOME.around / metersPerUnit(tile);
  const fields: number[] = [];
  roostHabitats.forEach((habitat, i) => habitat === Habitat.field && fields.push(i));
  /** A corner of each house. */
  const houses: number[] = [];
  obstacleClosed.forEach((closed, i) => closed && houses.push(obstacleStarts[i]!));
  /** How many of those points there are around a place, less the further off they are. */
  const count = (points: Float32Array, which: readonly number[], x: number, y: number) => {
    let sum = 0;
    for (const i of which) {
      const dx = points[i * 2]! - x,
        dy = points[i * 2 + 1]! - y;
      sum += Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / around);
    }
    return sum;
  };
  let best: { x: number; y: number } | undefined,
    top: number = HOME.least;
  const consider = (i: number, own: number) => {
    const [x, y] = [roosts[i * 2]!, roosts[i * 2 + 1]!];
    if (x < least || y < least || x > most || y > most) return;
    const worth = own + count(roosts, fields, x, y) - HOME.house * count(obstacles, houses, x, y);
    if (worth > top) [best, top] = [{ x, y }, worth];
  };
  // A field with hundreds of parts needs no look at each.
  const every = Math.ceil(fields.length / 48);
  for (let i = Math.floor(every * sample(seed, 0, 1)); i < fields.length; i += every)
    consider(fields[i]!, 0);
  // One whose fields are all between houses is town, whatever else there is.
  if (!fields.length)
    roostHabitats.forEach((habitat, i) => {
      if (habitat === Habitat.water) consider(i, HOME.water);
      else if (habitat === Habitat.park) consider(i, HOME.park);
    });
  // The more fields it has round it the sooner it is the one of two.
  return best && { seed, rank: sample(seed, 0, 2) / top, at: tileToLngLat(tile, best) };
}

const found = new WeakMap<LifeGeometry, { home: Omit<Home, 'way'> | undefined }>();
const ways = new Map<number, Way>();
/** How many new tiles are looked through in a frame. */
const LOOKS = 2;

/**
 * The homes whose flock may show in the bounds, `reach` m around them; or undefined in a frame with
 * tiles that had not been looked through, which may have a better one nearby. One that has a flock
 * in the air by now goes before any other, so nobody has to leave because the map moves on.
 */
export function homesIn(
  tiles: readonly LifeTile[],
  [west, south, east, north]: readonly [number, number, number, number],
  reach: number,
  has: (seed: number) => boolean = () => false,
): readonly Home[] | undefined {
  const all: Omit<Home, 'way'>[] = [];
  let left = LOOKS;
  for (const tile of tiles) {
    if (tile.tile.z < HOME.tile) continue;
    let known = found.get(tile.life);
    if (!known) {
      if (!left--) return undefined;
      found.set(tile.life, (known = { home: findHome(tile) }));
    }
    if (known.home) all.push(known.home);
  }
  if (left < LOOKS) return undefined;
  if (!all.length) return [];
  all.sort((a, b) => +has(b.seed) - +has(a.seed) || a.rank - b.rank);
  const { to } = localMetricProjection(all[0]!.at);
  const [x0, y0] = to([west, south]),
    [x1, y1] = to([east, north]);
  const taken: number[][] = [];
  const homes: Home[] = [];
  for (const home of all) {
    const [x, y] = to(home.at);
    if (taken.some((one) => Math.hypot(one[0]! - x, one[1]! - y) < HOME.apart)) continue;
    taken.push([x, y]);
    if (x + reach < x0 || x - reach > x1 || y + reach < y0 || y - reach > y1) continue;
    let way = ways.get(home.seed);
    if (!way) ways.set(home.seed, (way = wayOf(home.seed)));
    homes.push({ ...home, way });
  }
  return homes;
}
