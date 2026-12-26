/**
 * The streets of the loaded tiles as one network for people on foot (SPEC.md §4 "Crowds"): joined
 * across the borders of tiles and walked either way. Everything is in meters of one flat frame that
 * stays as it is while tiles come and go, so whoever is under way keeps their way.
 */
import { EXTENT, MERCATOR_METERS, tileToLngLat, type TilePoint } from '../../raster/tile-space';
import type { TileId } from '../../tiles';
import { DEFAULT_ROAD_WIDTH_M } from '../config';
import { type LifeGeometry, LifeLine } from '../geometry';
import type { Point } from '../occupancy';

/** Ends of streets no farther apart than this, m, are one corner, also across a border. */
const SAME = 0.8;

/** A corner, or the end of a street. */
export type Corner = Point & { links: Link[] };
/** A street from one corner to another, as it is walked from there. */
export type Link = {
  from: Corner;
  to: Corner;
  /** Points, x and y in turn, and how far along each is. */
  points: Float64Array;
  along: Float64Array;
  length: number;
  width: number;
  /** Which street of the map it is a part of (`LifeGeometry.lineIds`). */
  id: number;
  /** What it lies in: from the least x and y to the most. */
  box: readonly [number, number, number, number];
  /** One of the streets that everyone comes out into. */
  main: boolean;
  /** The same street the other way. */
  back: Link;
};
export type StreetTile = { tile: TileId; geo: LifeGeometry };

/** The flat frame: Mercator, in meters as long as those at the first tile. */
export class Plan {
  private readonly size: number;
  private readonly origin: Point;
  constructor(tile: TileId) {
    const [, lat] = tileToLngLat(tile, { x: EXTENT / 2, y: EXTENT / 2 });
    this.size = MERCATOR_METERS * Math.cos((lat * Math.PI) / 180);
    this.origin = { x: tile.x / 2 ** tile.z, y: tile.y / 2 ** tile.z };
  }
  /** From a tile's own units. */
  from(tile: TileId, { x, y }: TilePoint): Point {
    const all = 2 ** tile.z;
    return {
      x: ((tile.x + x / EXTENT) / all - this.origin.x) * this.size,
      y: ((tile.y + y / EXTENT) / all - this.origin.y) * this.size,
    };
  }
  /** Into them. */
  into(tile: TileId, { x, y }: Point): TilePoint {
    const all = 2 ** tile.z;
    return {
      x: ((x / this.size + this.origin.x) * all - tile.x) * EXTENT,
      y: ((y / this.size + this.origin.y) * all - tile.y) * EXTENT,
    };
  }
  lngLat({ x, y }: Point): [number, number] {
    const at = {
      x: (x / this.size + this.origin.x) * EXTENT,
      y: (y / this.size + this.origin.y) * EXTENT,
    };
    return tileToLngLat({ z: 0, x: 0, y: 0 }, at);
  }
}

/** The parts of a street that lie in its own tile, not in the buffer that its neighbor owns. */
export function* insideParts(points: readonly TilePoint[]): Generator<TilePoint[]> {
  let part: TilePoint[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!,
      b = points[i + 1]!;
    let [t0, t1] = [0, 1];
    for (const [from, by] of [
      [a.x, b.x - a.x],
      [a.y, b.y - a.y],
    ] as const) {
      if (!by) {
        if (from < 0 || from > EXTENT) t1 = -1;
        continue;
      }
      const [s, t] = [-from / by, (EXTENT - from) / by];
      t0 = Math.max(t0, Math.min(s, t));
      t1 = Math.min(t1, Math.max(s, t));
    }
    if (t1 <= t0) {
      if (part.length > 1) yield part;
      part = [];
      continue;
    }
    const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    if (!part.length) part.push(at(t0));
    part.push(at(t1));
    if (t1 < 1) {
      yield part;
      part = [];
    }
  }
  if (part.length > 1) yield part;
}

export class Streets {
  readonly corners: Corner[] = [];
  /** Every street once, one way. */
  readonly links: Link[] = [];
  private readonly squares = new Map<string, Corner[]>();

  constructor(
    readonly plan: Plan,
    tiles: Iterable<StreetTile>,
  ) {
    for (const { tile, geo } of tiles) {
      const { kinds, starts, coords, widths } = geo;
      for (let line = 0; line < kinds.length; line++) {
        if (kinds[line]! > LifeLine.roadMinor) continue;
        const points: TilePoint[] = [];
        for (let v = starts[line]!; v < starts[line + 1]!; v++)
          points.push({ x: coords[v * 2]!, y: coords[v * 2 + 1]! });
        for (const part of insideParts(points))
          this.add(
            part.map((p) => plan.from(tile, p)),
            widths[line] || DEFAULT_ROAD_WIDTH_M,
            kinds[line]! < LifeLine.roadMinor,
            geo.lineIds?.[line] ?? -1,
          );
      }
    }
  }

  private cornerAt({ x, y }: Point): Corner {
    const [col, row] = [Math.floor(x / SAME), Math.floor(y / SAME)];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const one of this.squares.get(`${col + i}/${row + j}`) ?? [])
          if (Math.hypot(one.x - x, one.y - y) <= SAME) return one;
    const corner: Corner = { x, y, links: [] };
    const key = `${col}/${row}`,
      square = this.squares.get(key);
    if (square) square.push(corner);
    else this.squares.set(key, [corner]);
    this.corners.push(corner);
    return corner;
  }

  private add(line: readonly Point[], width: number, main: boolean, id: number) {
    const from = this.cornerAt(line[0]!),
      to = this.cornerAt(line.at(-1)!);
    const side = (path: readonly Point[], ends: Pick<Link, 'from' | 'to'>) => {
      const points = new Float64Array(path.length * 2),
        along = new Float64Array(path.length);
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      path.forEach((p, i) => {
        points[i * 2] = p.x;
        points[i * 2 + 1] = p.y;
        if (p.x < x0) x0 = p.x;
        if (p.x > x1) x1 = p.x;
        if (p.y < y0) y0 = p.y;
        if (p.y > y1) y1 = p.y;
        if (i) along[i] = along[i - 1]! + Math.hypot(p.x - path[i - 1]!.x, p.y - path[i - 1]!.y);
      });
      const box = [x0, y0, x1, y1] as const;
      return { ...ends, points, along, length: along.at(-1)!, width, main, id, box } as Link;
    };
    const there = side(line, { from, to }),
      again = side([...line].reverse(), { from: to, to: from });
    if (there.length < 0.01) return;
    there.back = again;
    again.back = there;
    from.links.push(there);
    to.links.push(again);
    this.links.push(there);
  }

  /** The nearest place on a street, no farther than `reach` m. */
  nearest(p: Point, reach: number, suits?: (link: Link) => boolean): Place | undefined {
    let best: Place | undefined,
      least = reach;
    for (const link of this.links) {
      const { points, along, box } = link;
      if (p.x < box[0] - least || p.y < box[1] - least) continue;
      if (p.x > box[2] + least || p.y > box[3] + least) continue;
      if (suits && !suits(link)) continue;
      for (let i = 0; i + 1 < along.length; i++) {
        const [ax, ay] = [points[i * 2]!, points[i * 2 + 1]!],
          [dx, dy] = [points[i * 2 + 2]! - ax, points[i * 2 + 3]! - ay],
          size = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / size)),
          off = Math.hypot(p.x - ax - dx * t, p.y - ay - dy * t);
        if (off < least) {
          least = off;
          best = { link, at: along[i]! + t * Math.sqrt(size) };
        }
      }
    }
    return best;
  }
}

/** Somewhere on a street, m along it. */
export type Place = { link: Link; at: number };
/** How to get from a corner to a place: the street to take first, and how far it is in all, m. */
export type Step = { by: Link; left: number };
/** The way to one place from every corner within reach. */
export type WayTo = { place: Place; steps: ReadonlyMap<Corner, Step> };

/**
 * The shortest ways to a place from all corners around it. People take a main road before a side
 * street of the same length: `side` is what a meter of a side street counts next to one of those.
 */
export function waysTo(place: Place, reach: number, side = 1.25): WayTo {
  const steps = new Map<Corner, Step>();
  const open: { corner: Corner; cost: number; step: Step }[] = [];
  const push = (corner: Corner, cost: number, step: Step) => {
    if (cost > reach || steps.has(corner)) return;
    // The dearest first, so that the next one is at the end.
    let [lo, hi] = [0, open.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (open[mid]!.cost > cost) lo = mid + 1;
      else hi = mid;
    }
    open.splice(lo, 0, { corner, cost, step });
  };
  const counts = ({ main }: Link) => (main ? 1 : side);
  const { link, at } = place;
  push(link.from, at * counts(link), { by: link, left: at });
  push(link.to, (link.length - at) * counts(link), { by: link.back, left: link.length - at });
  for (let next = open.pop(); next; next = open.pop()) {
    const { corner, cost, step } = next;
    if (steps.has(corner)) continue;
    steps.set(corner, step);
    for (const { back, to, length } of corner.links)
      push(to, cost + length * counts(back), { by: back, left: step.left + length });
  }
  return { place, steps };
}

/** The point so far along a street, and the way it goes there. */
export function pointOn({ points, along }: Link, at: number): Point & { hx: number; hy: number } {
  let i = 0;
  while (i < along.length - 2 && along[i + 1]! <= at) i++;
  const [ax, ay] = [points[i * 2]!, points[i * 2 + 1]!],
    [dx, dy] = [points[i * 2 + 2]! - ax, points[i * 2 + 3]! - ay],
    run = Math.hypot(dx, dy) || 1,
    t = Math.max(0, Math.min(run, at - along[i]!));
  return { x: ax + (dx * t) / run, y: ay + (dy * t) / run, hx: dx / run, hy: dy / run };
}
