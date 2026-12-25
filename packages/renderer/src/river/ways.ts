/**
 * The ways that the rivers' water takes (river/current.ts): the middle line each is mapped by, laid out
 * in even steps with the bank's distance on either side, and the posts of the bridges that stand in it.
 * Of the tiles alone, so all of it is the same at every zoom and only worked out as a tile comes.
 */
import { localMetricProjection } from '@atlas/shared';
import { LifeLine } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { tileToLngLat } from '../raster/tile-space';
import type { LngLat } from '../wildlife/scene';
import type { Shore } from '../wildlife/shore';

export const WAYS = {
  /** How far it is from one point of a way to the next, m. */
  step: 9,
  /** How far off a bank is looked for, m, and how much wider than beside it a river may be at once. */
  far: 70,
  widens: 1.6,
  /** A river narrower than this has no streaks, m: it is a brook. */
  least: 5,
} as const;
/** The posts of a bridge: one every so many m, in water that is at least so wide, m. */
export const POSTS = { apart: 11, least: 9, near: 14 } as const;
/** How far a bridge reaches on either side of its line, m, about, by what goes over it. */
const DECKS = new Map<number, number>([
  [LifeLine.roadMajor, 6],
  [LifeLine.roadMid, 5],
  [LifeLine.roadMinor, 3.5],
  [LifeLine.path, 1.5],
  [LifeLine.rail, 2.5],
]);

/** A point of a way: which way it goes down the river, a step of one meter east and south. */
export type Step = {
  at: LngLat;
  east: number;
  south: number;
  /** How far down its line it is, m, and how far the banks are to its left and right, m. */
  along: number;
  left: number;
  right: number;
  /** How much of the tide gets there, 0-1 (tide.ts). */
  share: number;
};
export type Way = { seed: number; steps: readonly Step[] };
/** A post in the river: how the water runs there, and how far the bridge reaches over it, m. */
export type Post = {
  at: LngLat;
  east: number;
  south: number;
  deck: number;
  share: number;
  seed: number;
  /** How far the water that it curls has gone since the post was first in the view, m. */
  went: number;
};
type Share = (at: LngLat) => number;

type Meters = readonly [east: number, south: number];
/** A line without its corners: each is cut off, twice. */
function smooth(line: readonly Meters[]): readonly Meters[] {
  let points = line;
  for (let turn = 0; turn < 2 && points.length > 2; turn++) {
    const cut: Meters[] = [points[0]!];
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i]!, points[i + 1]!];
      const at = (t: number): Meters => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (i) cut.push(at(0.25));
      if (i + 2 < points.length) cut.push(at(0.75));
    }
    cut.push(points.at(-1)!);
    points = cut;
  }
  return points;
}
/** Points along it, about so far from one to the next, and both of its ends. */
function evenly(line: readonly Meters[], step: number): Meters[] {
  const long = line.reduce(
    (sum, [x, y], i) => sum + (i ? Math.hypot(x - line[i - 1]![0], y - line[i - 1]![1]) : 0),
    0,
  );
  const pieces = Math.max(1, Math.round(long / step));
  const out: Meters[] = [];
  let [i, gone] = [1, 0];
  for (let k = 0; k <= pieces; k++) {
    const want = (long * k) / pieces;
    for (; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!];
      const piece = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (want > gone + piece && i + 1 < line.length) {
        gone += piece;
        continue;
      }
      const t = piece ? Math.min(1, (want - gone) / piece) : 0;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      break;
    }
  }
  return out;
}

const pointsOf = ({ tile, life: { coords, starts } }: LifeTile, line: number): LngLat[] =>
  Array.from({ length: starts[line + 1]! - starts[line]! }, (_, i) => {
    const at = 2 * (starts[line]! + i);
    return tileToLngLat(tile, { x: coords[at]!, y: coords[at + 1]! });
  });

/** Every river of a tile that is wide enough, down its line; the banks are where `shore` has them. */
export function waysOf(tile: LifeTile, shore: Shore, share: Share): Way[] {
  const { kinds } = tile.life;
  const ways: Way[] = [];
  kinds.forEach((kind, line) => {
    if (kind !== LifeLine.river) return;
    const mapped = pointsOf(tile, line);
    if (mapped.length < 2) return;
    const metric = localMetricProjection([...mapped[0]!]);
    const points = evenly(
      smooth(
        mapped.map((at): Meters => {
          const [x, y] = metric.to([...at]);
          return [x, -y];
        }),
      ),
      WAYS.step,
    );
    let along = 0;
    const steps = points.map(([x, y], i): Step => {
      const [a, b] = [points[Math.max(0, i - 1)]!, points[Math.min(points.length - 1, i + 1)]!];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [east, south] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      if (i) along += Math.hypot(x - points[i - 1]![0], y - points[i - 1]![1]);
      const at = metric.from([x, -y]);
      // To its right, in steps of one meter east and north.
      const [left, right] = shore.reach(at, [-south, -east], WAYS.far) ?? [0, 0];
      return { at, east, south, along, left: -left, right, share: share(at) };
    });
    // Where another river comes in, or beside a pond, the bank is as far as it is before and after.
    for (const side of ['left', 'right'] as const) {
      const wide = steps.map((step) => step[side]);
      steps.forEach((step, i) => {
        const near = wide.slice(Math.max(0, i - 3), i + 4).sort((a, b) => a - b);
        step[side] = Math.min(step[side], WAYS.widens * near[near.length >> 1]!);
      });
    }
    let from = 0;
    const seed = line + 1;
    for (let i = 0; i <= steps.length; i++) {
      const step = steps[i];
      if (step && step.left + step.right >= WAYS.least) continue;
      if (i - from > 1) ways.push({ seed, steps: steps.slice(from, i) });
      from = i + 1;
    }
  });
  return ways;
}

/** Where the posts of a tile's bridges stand in its rivers. */
export function postsOf(tile: LifeTile, ways: readonly Way[], shore: Shore): Post[] {
  const { kinds } = tile.life;
  const crossings: { at: LngLat; along: Meters; step: Step; deck: number }[] = [];
  kinds.forEach((kind, line) => {
    const deck = DECKS.get(kind);
    if (!deck) return;
    const road = pointsOf(tile, line);
    for (let i = 0; i + 1 < road.length; i++)
      for (const { steps } of ways)
        for (let k = 0; k + 1 < steps.length; k++) {
          const at = crossed(road[i]!, road[i + 1]!, steps[k]!.at, steps[k + 1]!.at);
          if (!at) continue;
          const { to } = localMetricProjection([...at]);
          // A road that is mapped in two halves has the posts of one bridge.
          if (crossings.some((other) => Math.hypot(...(to([...other.at]))) < POSTS.near)) continue; // prettier-ignore
          const [ax, ay] = to([...road[i]!]),
            [bx, by] = to([...road[i + 1]!]);
          const long = Math.hypot(bx - ax, by - ay) || 1;
          crossings.push({
            at,
            along: [(bx - ax) / long, (by - ay) / long],
            step: steps[k]!,
            deck,
          });
        }
  });
  return crossings.flatMap(({ at, along, step: { east, south, share }, deck }, bridge) => {
    // One that goes along the river rather than over it stands on no posts in it.
    if (Math.abs(along[0] * east - along[1] * south) > 0.8) return [];
    const [from, to] = shore.reach(at, along, WAYS.far) ?? [0, 0];
    const wide = to - from;
    if (wide < POSTS.least) return [];
    const count = Math.max(1, Math.round(wide / POSTS.apart) - 1);
    const metric = localMetricProjection([...at]);
    return Array.from({ length: count }, (_, i): Post => {
      const off = from + (wide * (i + 1)) / (count + 1);
      const place = metric.from([along[0] * off, along[1] * off]);
      const seed = bridge * 7 + i;
      return { at: place, east, south, deck, share, seed, went: 5 * (seed % 5) };
    });
  });
}
/** Where two pieces cross, if they do. */
function crossed(a: LngLat, b: LngLat, c: LngLat, d: LngLat): LngLat | undefined {
  const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const over = ux * vy - uy * vx;
  if (!over) return undefined;
  const [wx, wy] = [c[0] - a[0], c[1] - a[1]];
  const t = (wx * vy - wy * vx) / over,
    u = (wx * uy - wy * ux) / over;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? [a[0] + ux * t, a[1] + uy * t] : undefined;
}

/** All of them, of the tiles there are, whenever those or the banks are others (`Shore.update`). */
export class Ways {
  ways: readonly Way[] = [];
  posts: readonly Post[] = [];

  constructor(private readonly share: Share) {}

  update(tiles: readonly LifeTile[], shore: Shore) {
    const all = tiles.map((tile) => {
      const ways = waysOf(tile, shore, this.share);
      return { ways, posts: postsOf(tile, ways, shore) };
    });
    this.ways = all.flatMap(({ ways }) => ways);
    // A post that was there already keeps its curls.
    const known = new Map(this.posts.map((post) => [post.at.join(), post.went]));
    this.posts = all.flatMap(({ posts }) => posts);
    for (const post of this.posts) post.went = known.get(post.at.join()) ?? post.went;
  }
}
