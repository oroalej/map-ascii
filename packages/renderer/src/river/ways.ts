/**
 * The ways that the rivers' water takes (river/current.ts): the middle line each is mapped by, laid out
 * in even steps with the bank's distance on either side, and the posts of the bridges that stand in it.
 * Of the tiles alone, so all of it is the same at every zoom. Each tile has what lies in its own square,
 * and is worked out once: again only when the rivers rise or fall, or a tile beside it comes or goes.
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { LifeLine, type LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { EXTENT, lngLatToTile, tileToLngLat } from '../raster/tile-space';
import type { LngLatBounds } from '../life/procession';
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
  /** What is so close to its edge is on it, m. */
  edge: 1.5,
  /** Two ways whose ends are this close are one that a tile's edge has cut, m. */
  joins: 3,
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
/** `start` is added to every `along`, so that it goes on where the way before it ends. */
export type Way = { seed: number; start: number; steps: readonly Step[] };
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
/** Where a road or the rails go over a river that is wide enough for posts. */
export type Bridge = Pick<Post, 'at' | 'east' | 'south' | 'deck' | 'share'> & {
  /** A number of its own, the same whichever tiles have come. */
  seed: number;
  /** A step of one meter along it, east and north, and how far along it the water ends, m. */
  along: Meters;
  from: number;
  to: number;
  /** How many posts it stands on, all as far from each other as the first and the last from the banks. */
  posts: number;
};
type Share = (at: LngLat) => number;

export type Meters = readonly [east: number, south: number];
/** A line without its corners: each is cut off, twice. */
export function smooth(line: readonly Meters[]): readonly Meters[] {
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
export function evenly(line: readonly Meters[], step: number): Meters[] {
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

/** A line of the map, in even steps down it, without its corners; `banks` says how far each is from there. */
export function stepsAlong(
  mapped: readonly LngLat[],
  step: number,
  banks: (at: LngLat, way: Meters) => Pick<Step, 'left' | 'right' | 'share'>,
): Step[] {
  const metric = localMetricProjection([...mapped[0]!]);
  const points = evenly(
    smooth(
      mapped.map((at): Meters => {
        const [x, y] = metric.to([...at]);
        return [x, -y];
      }),
    ),
    step,
  );
  let along = 0;
  return points.map(([x, y], i): Step => {
    const [a, b] = [points[Math.max(0, i - 1)]!, points[Math.min(points.length - 1, i + 1)]!];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [east, south] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    if (i) along += Math.hypot(x - points[i - 1]![0], y - points[i - 1]![1]);
    const at = metric.from([x, -y]);
    return { at, east, south, along, ...banks(at, [east, south]) };
  });
}

const pointsOf = ({ tile, life: { coords, starts } }: LifeTile, line: number): LngLat[] =>
  Array.from({ length: starts[line + 1]! - starts[line]! }, (_, i) => {
    const at = 2 * (starts[line]! + i);
    return tileToLngLat(tile, { x: coords[at]!, y: coords[at + 1]! });
  });

/** Those that lie in the tile's own square, which its lines go beyond: cut off right at its edge. */
export function ownOf({ tile }: LifeTile, steps: readonly Step[]): Step[][] {
  const pieces: Step[][] = [];
  const outside = ({ at }: Step): number => {
    const { x, y } = lngLatToTile(tile, ...at);
    return Math.max(-x, -y, x - EXTENT, y - EXTENT);
  };
  let piece: Step[] | undefined;
  steps.forEach((step, i) => {
    const off = outside(step),
      before = steps[i - 1];
    const was = before ? outside(before) : off;
    if (before && was > 0 !== off > 0) {
      const t = was / (was - off);
      const at = (a: number, b: number) => a + (b - a) * t;
      const edge: Step = {
        at: [at(before.at[0], step.at[0]), at(before.at[1], step.at[1])],
        east: at(before.east, step.east),
        south: at(before.south, step.south),
        along: at(before.along, step.along),
        left: at(before.left, step.left),
        right: at(before.right, step.right),
        share: at(before.share, step.share),
      };
      if (off > 0) piece?.push(edge);
      else pieces.push((piece = [edge]));
    }
    if (off > 0) piece = undefined;
    else if (piece) piece.push(step);
    else pieces.push((piece = [step]));
  });
  return pieces;
}
/** What so many steps span: west, south, east and north. */
export function spanOf(steps: readonly Step[]): LngLatBounds {
  const [lngs, lats] = [steps.map(({ at }) => at[0]), steps.map(({ at }) => at[1])];
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}
export const meet = (a: LngLatBounds, b: LngLatBounds, by: number) =>
  a[0] < b[2] + by && b[0] < a[2] + by && a[1] < b[3] + by && b[1] < a[3] + by;
/** More than any creek reaches from its line, in degrees. */
export const MARGIN = 0.0004;
/** The same number for a river's piece whichever tiles have come. */
export const seedOf = ([lng, lat]: LngLat) => 1 + (Math.abs(Math.round(lng * 1e5) * 31 + Math.round(lat * 1e5)) % 997); // prettier-ignore

/**
 * Every river of a tile that is wide enough, down its line; the banks are where `shore` has them.
 * It can be stopped after each of them.
 */
function* waysOf(tile: LifeTile, shore: Shore, share: Share): Generator<void, Way[]> {
  const { kinds } = tile.life;
  const ways: Way[] = [];
  for (let line = 0; line < kinds.length; line++) {
    if (kinds[line] !== LifeLine.river) continue;
    const mapped = pointsOf(tile, line);
    if (mapped.length < 2) continue;
    const steps = stepsAlong(mapped, WAYS.step, (at, [east, south]) => {
      // To its right, in steps of one meter east and north.
      const [left, right] = shore.reach(at, [-south, -east], WAYS.far) ?? [0, 0];
      return { left: -left, right, share: share(at) };
    });
    // Where another river comes in, or beside a pond, the bank is as far as it is before and after.
    for (const side of ['left', 'right'] as const) {
      const wide = steps.map((step) => step[side]);
      steps.forEach((step, i) => {
        const near = wide.slice(Math.max(0, i - 3), i + 4).sort((a, b) => a - b);
        step[side] = Math.min(step[side], WAYS.widens * near[near.length >> 1]!);
      });
    }
    for (const own of ownOf(tile, steps)) {
      let from = 0;
      for (let i = 0; i <= own.length; i++) {
        const step = own[i];
        if (step && step.left + step.right >= WAYS.least) continue;
        if (i - from > 1)
          ways.push({ seed: seedOf(own[from]!.at), start: 0, steps: own.slice(from, i) });
        from = i + 1;
      }
    }
    yield;
  }
  return ways;
}

/** How many steps of a river are looked at together for a bridge over them. */
const REACH = 16;
type TileBox = readonly [left: number, top: number, right: number, bottom: number];
const boxAround = (places: readonly { x: number; y: number }[]): TileBox => {
  const [xs, ys] = [places.map(({ x }) => x), places.map(({ y }) => y)];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
/** The bridges over a tile's rivers. It can be stopped after each of them. */
function* bridgesOf(tile: LifeTile, ways: readonly Way[], shore: Shore): Generator<void, Bridge[]> {
  if (!ways.length) return [];
  const { kinds, coords, starts } = tile.life;
  // Most streets of a tile are nowhere near its rivers, and each of the rest near few of their steps.
  const reaches = ways.flatMap(({ steps }) => {
    const places = steps.map(({ at }) => lngLatToTile(tile.tile, ...at));
    return Array.from({ length: Math.ceil((steps.length - 1) / REACH) }, (_, reach) => {
      const from = reach * REACH;
      return { steps, from, box: boxAround(places.slice(from, from + REACH + 1)) };
    });
  });
  const near = (i: number, [left, top, right, bottom]: TileBox) => {
    const [ax, ay, bx, by] = [coords[2 * i]!, coords[2 * i + 1]!, coords[2 * i + 2]!, coords[2 * i + 3]!]; // prettier-ignore
    return Math.max(ax, bx) >= left && Math.min(ax, bx) <= right && Math.max(ay, by) >= top && Math.min(ay, by) <= bottom; // prettier-ignore
  };
  const whole = boxAround(reaches.flatMap(({ box: [left, top, right, bottom] }) => [{ x: left, y: top }, { x: right, y: bottom }])); // prettier-ignore
  const crossings: { at: LngLat; along: Meters; step: Step; deck: number }[] = [];
  for (let line = 0; line < kinds.length; line++) {
    const deck = DECKS.get(kinds[line]!);
    if (!deck) continue;
    let road: LngLat[] | undefined;
    for (let i = 0; starts[line]! + i + 1 < starts[line + 1]!; i++) {
      if (!near(starts[line]! + i, whole)) continue;
      for (const { steps, from, box } of reaches) {
        if (!near(starts[line]! + i, box)) continue;
        road ??= pointsOf(tile, line);
        for (let k = from; k < from + REACH && k + 1 < steps.length; k++) {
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
      }
    }
    if (road) yield;
  }
  const bridges: Bridge[] = [];
  for (const { at, along, step, deck } of crossings) {
    const { east, south, share } = step;
    // One that goes along the river rather than over it stands on no posts in it.
    if (Math.abs(along[0] * east - along[1] * south) > 0.8) continue;
    yield;
    const [from, to] = shore.reach(at, along, WAYS.far) ?? [0, 0];
    const wide = to - from;
    if (wide < POSTS.least) continue;
    const posts = Math.max(1, Math.round(wide / POSTS.apart) - 1);
    bridges.push({ at, along, from, to, east, south, deck, share, posts, seed: ownNumber(at) });
  }
  return bridges;
}
const ownNumber = ([lng, lat]: LngLat) => (Math.imul(Math.round(lng * 1e5), 73_856_093) ^ Math.imul(Math.round(lat * 1e5), 19_349_663)) >>> 0; // prettier-ignore
/** Where the posts of these bridges stand. */
export const postsOf = (bridges: readonly Bridge[]): Post[] =>
  bridges.flatMap(({ at, along, from, to, posts, east, south, deck, share }, bridge) => {
    const metric = localMetricProjection([...at]);
    return Array.from({ length: posts }, (_, i): Post => {
      const off = from + ((to - from) * (i + 1)) / (posts + 1);
      const place = metric.from([along[0] * off, along[1] * off]);
      const seed = bridge * 7 + i;
      return { at: place, east, south, deck, share, seed, went: 5 * (seed % 5) };
    });
  });
/** What a way is within, banks and all: west, south, east and north. */
function boxOf({ steps }: Way) {
  const [lngs, lats] = [steps.map(({ at }) => at[0]), steps.map(({ at }) => at[1])];
  const past = Math.max(...steps.map(({ left, right }) => Math.max(left, right))) + WAYS.step;
  const north = past / METERS_PER_DEGREE;
  const east = north / Math.cos((lats[0]! * Math.PI) / 180);
  return [Math.min(...lngs) - east, Math.min(...lats) - north, Math.max(...lngs) + east, Math.max(...lats) + north] as const; // prettier-ignore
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

/** Tiles that share an edge or a corner, of any zoom: a bank in one may be the other's river's. */
function beside({ tile: a }: LifeTile, { tile: b }: LifeTile): boolean {
  const [one, other] = [2 ** -a.z, 2 ** -b.z];
  const touch = (i: number, k: number) => i * one <= (k + 1) * other && k * other <= (i + 1) * one;
  return touch(a.x, b.x) && touch(a.y, b.y);
}
/** What a tile has, and what that was worked out from: its neighbors, and how high the rivers stood. */
type Laid = {
  tile: LifeTile;
  by: readonly LifeGeometry[];
  river: number;
  ways: Way[];
  bridges: Bridge[];
  posts: Post[];
};

/** All of them, of the tiles there are; whoever shows them asks for a few more tiles with each `lay`. */
export class Ways {
  ways: readonly Way[] = [];
  posts: readonly Post[] = [];
  bridges: readonly Bridge[] = [];
  private laid = new Map<LifeGeometry, Laid>();
  private todo: Omit<Laid, 'ways' | 'bridges' | 'posts'>[] = [];
  /** The tile that is being laid, where the time was up in the middle of it. */
  private under: Generator<void, void> | undefined;

  constructor(private readonly share: Share) {}

  /** The tiles or the banks are others (`Shore.update`): what is not the same any more has to be laid. */
  update(tiles: readonly LifeTile[], river = 0) {
    const old = this.laid;
    this.laid = new Map();
    this.todo = [];
    this.under = undefined;
    for (const tile of tiles) {
      const by = tiles.filter((other) => beside(tile, other)).map(({ life }) => life);
      const had = old.get(tile.life);
      if (had) this.laid.set(tile.life, had);
      if (had?.river === river && had.by.length === by.length && had.by.every((life) => by.includes(life))) continue; // prettier-ignore
      this.todo.push({ tile, by, river });
    }
    this.gather();
  }

  /** Whether all of them are laid. */
  get done(): boolean {
    return !this.todo.length && !this.under;
  }

  /** Lays what is left, for so many ms at the most but always some: true once there is nothing more to do. */
  lay(shore: Shore, most = Infinity): boolean {
    if (this.done) return true;
    const until = performance.now() + most;
    let news = false;
    do {
      this.under ??= this.layOne(this.todo.shift()!, shore);
      if (!this.under.next().done) continue;
      this.under = undefined;
      news = true;
    } while (!this.done && performance.now() < until);
    if (news) this.gather();
    return this.done;
  }
  private *layOne(
    { tile, ...from }: Omit<Laid, 'ways' | 'bridges' | 'posts'>,
    shore: Shore,
  ): Generator<void, void> {
    const ways = yield* waysOf(tile, shore, this.share);
    const bridges = yield* bridgesOf(tile, ways, shore);
    const posts = postsOf(bridges);
    const had = this.laid.get(tile.life);
    // A post that was there already keeps its curls.
    const known = new Map(had?.posts.map((post) => [post.at.join(), post.went]));
    for (const post of posts) post.went = known.get(post.at.join()) ?? post.went;
    this.laid.delete(tile.life);
    const others = [...this.laid.values()].flatMap((other) => other.ways);
    for (const way of ways) joined(way, had?.ways ?? [], others);
    this.laid.set(tile.life, { tile, ...from, ways, bridges, posts });
  }

  /** Whether a place is on one of the rivers, or right at its edge. */
  holds([lng, lat]: LngLat): boolean {
    const [north, east] = [METERS_PER_DEGREE, METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180)];
    this.boxes ??= this.ways.map(boxOf);
    return this.ways.some(({ steps }, way) => {
      const [left, bottom, right, top] = this.boxes![way]!;
      if (lng < left || lng > right || lat < bottom || lat > top) return false;
      return steps.some((step) => {
        const [x, y] = [(lng - step.at[0]) * east, (step.at[1] - lat) * north];
        // Between two steps, and between the banks.
        if (Math.abs(x * step.east + y * step.south) > WAYS.step) return false;
        const off = y * step.east - x * step.south;
        return off > -step.left - WAYS.edge && off < step.right + WAYS.edge;
      });
    });
  }
  /** Round each way, for `holds`: once it is asked. */
  private boxes: (readonly [number, number, number, number])[] | undefined;

  private gather() {
    const all = [...this.laid.values()];
    this.boxes = undefined;
    this.ways = all.flatMap(({ ways }) => ways);
    this.posts = all.flatMap(({ posts }) => posts);
    this.bridges = all.flatMap(({ bridges }) => bridges);
  }
}
/** Has the streaks of a way go on over a tile's edge: as they were there, or from the way it joins. */
export function joined(way: Way, before: readonly Way[], others: readonly Way[]) {
  const [first, last] = [way.steps[0]!, way.steps.at(-1)!];
  const { to } = localMetricProjection([...first.at]);
  const meets = (a: LngLat, b: LngLat) => {
    const [[ax, ay], [bx, by]] = [to([...a]), to([...b])];
    return Math.hypot(ax - bx, ay - by) < WAYS.joins;
  };
  const goesOn = (from: Way, there: number, here: number) => {
    way.seed = from.seed;
    way.start = from.start + there - here;
  };
  for (const old of before)
    if (meets(old.steps[0]!.at, first.at)) return goesOn(old, old.steps[0]!.along, first.along);
  for (const other of others) {
    const [start, end] = [other.steps[0]!, other.steps.at(-1)!];
    if (meets(end.at, first.at)) return goesOn(other, end.along, first.along);
    if (meets(start.at, last.at)) return goesOn(other, start.along, last.along);
  }
}
