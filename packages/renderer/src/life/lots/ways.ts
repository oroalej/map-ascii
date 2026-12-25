/**
 * The ground about a parking lot for those who are on foot there: where walls, bays and big streets
 * leave room to walk, and the way from one place to another, along the edge of an aisle rather than
 * down its middle. Places are in m of the tile.
 */
import { BAY } from '../../raster/lot-bays';
import { DEFAULT_ROAD_WIDTH_M } from '../config';
import { inTile, LifeLine } from '../geometry';
import {
  bodiesOverlap,
  bodyCorners,
  boundsOf,
  segmentBody,
  type Body,
  type Point,
  type Polygon,
} from '../occupancy';
import { VEHICLES } from '../vehicles';
import { Queue } from './queue';
import type { Bay, Lot, TileLife } from './types';

export const WAYS = {
  /** The side of a cell, m, and the most of them: a lot larger than that has nobody on foot. */
  cell: 0.75,
  most: 120_000,
  /** How far about the bays and the door people go, m. */
  about: 8,
  /** What stands there keeps those who pass so far off, m. */
  wall: 0.4,
  /** So much more than its body has a car for itself that stands in the way, m. */
  car: 0.9,
  /** A meter where cars drive counts for so many: they cross it, and walk beside it. */
  lane: 3,
  /** Cars drive no nearer than this to the edge of their street, m. */
  edge: 0.6,
  /** How far from someone's place the ground they start on or walk to may be, m. */
  step: 1.8,
  door: 5,
  /** Nobody follows the edge of a cell that is this near to straight on, m. */
  wobble: 0.7,
  /** Whoever walks past the tails of the cars in a row is `at` m from them, if within `reach`. */
  behind: { at: 0.4, reach: 1.2 },
  /** Behind a row of bays, they get there between two cars of it, no farther off than this, m. */
  through: 12,
} as const;

/** What a cell is. */
export const Ground = { shut: 0, open: 1, lane: 2, bay: 3 } as const;
export type Ground = (typeof Ground)[keyof typeof Ground];

const DIAGONAL = Math.SQRT2;
const AROUND = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, DIAGONAL],
  [1, -1, DIAGONAL],
  [-1, 1, DIAGONAL],
  [-1, -1, DIAGONAL],
] as const;

export class LotGround {
  private readonly x0: number;
  private readonly y0: number;
  readonly cols: number;
  readonly rows: number;
  private readonly cells: Uint8Array;
  /** Which piece of open ground a cell is part of, from 1 on: nobody gets from one to another. */
  private readonly pieces: Uint16Array;
  /** Where cars stand, and a little about it. */
  private readonly bays: Body[] = [];
  /** Between two cars of a row: from the aisle, and to what is before their noses. */
  private readonly gaps: readonly (readonly [from: Point, to: Point])[];

  constructor(life: TileLife, lot: Lot) {
    const { geo, perMeter } = life;
    const metric = ({ x, y }: Point): Point => ({ x: x / perMeter, y: y / perMeter });
    const [x0, y0, x1, y1] = boundsOf([...lot.bays, ...(lot.door ? [lot.door] : [])].map(metric));
    const { cell, about, most } = WAYS;
    this.x0 = x0 - about;
    this.y0 = y0 - about;
    const cols = Math.ceil((x1 - x0 + 2 * about) / cell),
      rows = Math.ceil((y1 - y0 + 2 * about) / cell);
    const fits = cols * rows <= most;
    this.cols = fits ? cols : 0;
    this.rows = fits ? rows : 0;
    this.cells = new Uint8Array(this.cols * this.rows).fill(Ground.open);
    this.pieces = new Uint16Array(this.cells.length);
    this.gaps = gapsOf(lot, perMeter);
    if (!fits || !cols || !rows) return;

    const vertex = (coords: ArrayLike<number>, v: number): Point => ({
      x: coords[v * 2]! / perMeter,
      y: coords[v * 2 + 1]! / perMeter,
    });
    const line = (
      coords: ArrayLike<number>,
      first: number,
      end: number,
      reach: number,
      as: Ground,
    ) => {
      for (let v = first; v + 1 < end; v++)
        this.trace(vertex(coords, v), vertex(coords, v + 1), reach, as);
    };
    const { kinds, starts, coords, widths } = geo;
    // Where people walk and where they never do, the later over the earlier.
    for (const shut of [false, true])
      for (let l = 0; l < kinds.length; l++) {
        const kind = kinds[l]!;
        if (kind === LifeLine.path || kind === LifeLine.plaza) continue;
        if (shut === (kind === LifeLine.roadMinor)) continue;
        const half = (widths[l] || DEFAULT_ROAD_WIDTH_M) / 2;
        const reach = shut ? half + WAYS.wall : half - WAYS.edge;
        line(coords, starts[l]!, starts[l + 1]!, reach, shut ? Ground.shut : Ground.lane);
      }
    const { width, length } = VEHICLES.car;
    // The next lot's too: some share an aisle.
    const lots = [lot, ...(life.lots?.plan?.lots ?? []).filter((other) => other !== lot)];
    for (const bay of lots.flatMap(({ bays, still = [] }) => [...bays, ...still])) {
      if (!this.covers(metric(bay))) continue;
      const body = { ...bay, ...metric(bay), width: width + 0.6, length: length + 0.3 };
      this.bays.push({ ...body, width: width + 0.3 });
      this.fill([bodyCorners(body)], Ground.bay);
    }
    for (const { x, y, hx, hy, vehicle, lot: ours, slot } of life.parked) {
      if (ours || slot === 'lot') continue;
      const { length: long, width: wide } = VEHICLES[vehicle];
      const body = { ...metric({ x, y }), hx, hy, length: long + 0.6, width: wide + 0.6 };
      this.fill([bodyCorners(body)], Ground.shut);
    }
    for (const { kind, rings } of geo.areas ?? []) {
      if (kind !== 'blocked' || !this.meets(rings, perMeter)) continue;
      const polygon = rings.map((ring) => ring.map(metric));
      this.fill(polygon, Ground.shut);
      for (const ring of polygon)
        ring.forEach((p, i) => this.trace(p, ring[(i + 1) % ring.length]!, WAYS.wall, Ground.shut));
    }
    for (let o = 0; o + 1 < geo.obstacleStarts.length; o++)
      line(
        geo.obstacles,
        geo.obstacleStarts[o]!,
        geo.obstacleStarts[o + 1]!,
        WAYS.wall,
        Ground.shut,
      );
    // What stands and drives beyond the seam only the next tile knows: nobody goes there.
    for (let at = 0; at < this.cells.length; at++) {
      const { x, y } = this.middleOf(at);
      if (!inTile({ x: x * perMeter, y: y * perMeter })) this.cells[at] = Ground.shut;
    }
    this.tell();
  }

  /** The bounds of all of it, in units of the tile. */
  bounds(perMeter: number) {
    const { x0, y0, cols, rows } = this;
    const [x1, y1] = [x0 + cols * WAYS.cell, y0 + rows * WAYS.cell];
    return [x0 * perMeter, y0 * perMeter, x1 * perMeter, y1 * perMeter] as const;
  }

  /** Whether any of a polygon, in units of the tile, is about the lot. */
  private meets([outer]: Polygon, perMeter: number) {
    if (!outer?.length) return false;
    const [x0, y0, x1, y1] = boundsOf(outer);
    const [left, top, right, bottom] = this.bounds(perMeter);
    return x1 >= left && y1 >= top && x0 <= right && y0 <= bottom;
  }

  // `fill` and `trace` have twins in life/kite-ground.ts.
  /** Each cell with its middle in a polygon is this. */
  private fill(rings: Polygon, as: Ground) {
    const { x0, y0, cols, rows, cells } = this;
    const { cell } = WAYS;
    const [, top, , bottom] = boundsOf(rings[0]!);
    const cuts: number[] = [];
    const last = Math.min(rows - 1, Math.floor((bottom - y0) / cell));
    for (let row = Math.max(0, Math.floor((top - y0) / cell)); row <= last; row++) {
      const y = y0 + (row + 0.5) * cell;
      cuts.length = 0;
      for (const ring of rings)
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const a = ring[i]!,
            b = ring[j]!;
          if (a.y > y !== b.y > y) cuts.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
        }
      cuts.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cuts.length; k += 2) {
        const from = Math.max(0, Math.ceil((cuts[k]! - x0) / cell - 0.5));
        for (let col = from; col < cols && x0 + (col + 0.5) * cell < cuts[k + 1]!; col++)
          cells[row * cols + col] = as;
      }
    }
  }

  /** Each cell with its middle within `reach` of a straight line is this. */
  private trace(a: Point, b: Point, reach: number, as: Ground) {
    if (reach <= 0) return;
    const { x0, y0, cols, rows, cells } = this;
    const { cell } = WAYS;
    const dx = b.x - a.x,
      dy = b.y - a.y,
      square = dx * dx + dy * dy || 1;
    const from = (p: number, q: number, start: number) =>
      Math.max(0, Math.floor((Math.min(p, q) - reach - start) / cell));
    const to = (p: number, q: number, start: number, count: number) =>
      Math.min(count - 1, Math.floor((Math.max(p, q) + reach - start) / cell));
    const right = to(a.x, b.x, x0, cols),
      down = to(a.y, b.y, y0, rows);
    for (let row = from(a.y, b.y, y0); row <= down; row++)
      for (let col = from(a.x, b.x, x0); col <= right; col++) {
        const px = x0 + (col + 0.5) * cell - a.x,
          py = y0 + (row + 0.5) * cell - a.y;
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / square));
        if (Math.hypot(px - dx * t, py - dy * t) <= reach) cells[row * cols + col] = as;
      }
  }

  private walks(at: number) {
    return this.cells[at] === Ground.open || this.cells[at] === Ground.lane;
  }

  /** Tells the pieces of ground apart that nobody gets between. */
  private tell() {
    const { cols, rows, pieces } = this;
    let piece = 0;
    const next: number[] = [];
    for (let start = 0; start < pieces.length; start++) {
      if (pieces[start] || !this.walks(start)) continue;
      piece++;
      pieces[start] = piece;
      next.push(start);
      while (next.length) {
        const at = next.pop()!,
          col = at % cols,
          row = Math.floor(at / cols);
        for (let i = 0; i < 4; i++) {
          const [x, y] = AROUND[i]!;
          const to = at + y * cols + x;
          if (col + x < 0 || col + x >= cols || row + y < 0 || row + y >= rows) continue;
          if (pieces[to] || !this.walks(to)) continue;
          pieces[to] = piece;
          next.push(to);
        }
      }
      if (piece === 0xffff) return;
    }
  }

  private cellOf({ x, y }: Point): number | undefined {
    const col = Math.floor((x - this.x0) / WAYS.cell),
      row = Math.floor((y - this.y0) / WAYS.cell);
    return col >= 0 && row >= 0 && col < this.cols && row < this.rows
      ? row * this.cols + col
      : undefined;
  }
  private middleOf(at: number): Point {
    return {
      x: this.x0 + ((at % this.cols) + 0.5) * WAYS.cell,
      y: this.y0 + (Math.floor(at / this.cols) + 0.5) * WAYS.cell,
    };
  }

  /** Whether a place is about the lot at all. */
  covers(p: Point): boolean {
    return this.cellOf(p) !== undefined;
  }

  /** What is at a place; nobody knows what is beyond the lot. */
  at(p: Point): Ground {
    const at = this.cellOf(p);
    return at === undefined ? Ground.shut : (this.cells[at] as Ground);
  }

  /**
   * The nearest ground to a place within `reach`, m, in one piece with `piece` if that is given, and
   * straight on from there with none of the bays `off` between.
   */
  private footing(
    p: Point,
    reach: number,
    piece?: number,
    off?: readonly Body[],
  ): number | undefined {
    const { cols, rows } = this;
    const { cell } = WAYS;
    const from = (v: number, start: number) => Math.max(0, Math.floor((v - reach - start) / cell));
    const to = (v: number, start: number, count: number) =>
      Math.min(count - 1, Math.floor((v + reach - start) / cell));
    let best: number | undefined,
      least = reach;
    for (let row = from(p.y, this.y0); row <= to(p.y, this.y0, rows); row++)
      for (let col = from(p.x, this.x0); col <= to(p.x, this.x0, cols); col++) {
        const at = row * cols + col;
        if (!this.walks(at) || (piece !== undefined && this.pieces[at] !== piece)) continue;
        const { x, y } = this.middleOf(at);
        const far = Math.hypot(x - p.x, y - p.y);
        if (far > least || (off && crosses(p, { x, y }, off))) continue;
        [best, least] = [at, far];
      }
    return best;
  }

  /**
   * A way from one place to another as the corners to walk to, both included; undefined if there is
   * none. Only its first and last steps may be on ground that is not open. Goes round `cars` that
   * stand in the way, and not between those in the bays then.
   */
  route(from: Point, to: Point, cars: readonly Body[] = []): Point[] | undefined {
    if (!cars.length) return this.find(from, to, WAYS.step);
    const { cells, bays } = this;
    const [before, count] = [cells.slice(), bays.length];
    for (const car of cars) {
      const body = { ...car, length: car.length + WAYS.car, width: car.width + WAYS.car };
      this.fill([bodyCorners(body)], Ground.shut);
      bays.push(body);
    }
    const way = this.find(from, to, WAYS.car + WAYS.step, bays.slice(0, count));
    cells.set(before);
    bays.length = count;
    return way;
  }

  /** With the bays to keep `off` they don't go between two of those either. */
  private find(from: Point, to: Point, reach: number, off?: readonly Body[]): Point[] | undefined {
    const start = this.footing(from, reach, undefined, off);
    if (start === undefined) return;
    const end = this.footing(to, WAYS.door, this.pieces[start]);
    if (end !== undefined) return this.search(from, start, to, end);
    if (off) return;
    // Behind a row of bays: between two of its cars, wherever that is nearest.
    let least: number = WAYS.through,
      gap: LotGround['gaps'][number] | undefined;
    for (const one of this.gaps) {
      const far = Math.hypot(one[1].x - to.x, one[1].y - to.y);
      if (far >= least || !this.footing(one[0], WAYS.step, this.pieces[start])) continue;
      [least, gap] = [far, one];
    }
    const before = gap && this.find(from, gap[0], reach);
    return before && [...before, gap![1], { x: to.x, y: to.y }];
  }

  private search(from: Point, start: number, to: Point, end: number): Point[] | undefined {
    const { cols, rows, cells } = this;
    const endCol = end % cols,
      endRow = Math.floor(end / cols);
    const left = (at: number) => {
      const x = Math.abs((at % cols) - endCol),
        y = Math.abs(Math.floor(at / cols) - endRow);
      return Math.max(x, y) + (DIAGONAL - 1) * Math.min(x, y);
    };
    const cost = (at: number) => (cells[at] === Ground.lane ? WAYS.lane : 1);
    const ways = new Map([[start, 0]]),
      came = new Map<number, number>(),
      done = new Set<number>();
    const queue = new Queue();
    queue.add(start, left(start));
    while (queue.size) {
      const at = queue.next();
      if (at === end) break;
      if (done.has(at)) continue;
      done.add(at);
      const col = at % cols,
        row = Math.floor(at / cols),
        way = ways.get(at)!,
        here = cost(at);
      for (const [x, y, step] of AROUND) {
        if (col + x < 0 || col + x >= cols || row + y < 0 || row + y >= rows) continue;
        const next = at + y * cols + x;
        if (!this.walks(next)) continue;
        // Nobody squeezes through between two corners.
        if (x && y && !(this.walks(at + x) && this.walks(at + y * cols))) continue;
        const far = way + (step * (here + cost(next))) / 2;
        if (far >= (ways.get(next) ?? Infinity)) continue;
        ways.set(next, far);
        came.set(next, at);
        queue.add(next, far + left(next));
      }
    }
    if (end !== start && !came.has(end)) return;
    const found: number[] = [];
    for (let at: number | undefined = end; at !== undefined; at = came.get(at)) found.push(at);
    found.reverse();
    // Straight on for as far as that is no worse than the way round.
    const path: Point[] = [{ x: from.x, y: from.y }];
    let here = found[0]!;
    path.push(this.middleOf(here));
    for (let i = 1; i < found.length; i++) {
      const next = found[i + 1];
      if (next !== undefined) {
        const straight = this.costOf(this.middleOf(here), this.middleOf(next));
        if (straight <= ways.get(next)! - ways.get(here)! + 0.3) continue;
      }
      here = found[i]!;
      path.push(this.middleOf(here));
    }
    path.push({ x: to.x, y: to.y });
    // The first cell and the last are only near where they are and where they go.
    for (const at of [1, path.length - 2]) {
      const [a, b, c] = path.slice(at - 1, at + 2);
      if (!a || !b || !c || path.length < 4) continue;
      const straight = this.costOf(a, c);
      if (straight < Infinity && straight <= this.costOf(a, b) + this.costOf(b, c) + 0.3)
        path.splice(at, 1);
    }
    const way = [path[0]!, ...this.smooth(path, 0, path.length - 1)];
    return way.map((p, i) => (i && i < way.length - 1 ? this.beside(p) : p));
  }

  /** The same place, or where people walk past the bay it is right behind: as far off for each. */
  private beside(p: Point): Point {
    let to = p,
      least: number = BAY.width / 2 + 0.1;
    for (const { x, y, hx, hy } of this.bays) {
      const [dx, dy] = [p.x - x, p.y - y];
      const aside = Math.abs(dy * hx - dx * hy);
      const behind = -(dx * hx + dy * hy) - VEHICLES.car.length / 2;
      if (aside >= least || behind < 0 || behind > WAYS.behind.reach) continue;
      const on = behind - WAYS.behind.at;
      [to, least] = [{ x: p.x + hx * on, y: p.y + hy * on }, aside];
    }
    return to;
  }

  /** The corners after `first` up to `last`, without those that only go round the edge of a cell. */
  private smooth(path: readonly Point[], first: number, last: number): Point[] {
    const a = path[first]!,
      b = path[last]!;
    if (last - first < 2) return [b];
    const far = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let most = 0,
      corner = first + 1;
    for (let i = first + 1; i < last; i++) {
      const { x, y } = path[i]!;
      const off = Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) / far;
      if (off > most) [most, corner] = [off, i];
    }
    if (most < WAYS.wobble && this.costOf(a, b) < Infinity) return [b];
    return [...this.smooth(path, first, corner), ...this.smooth(path, corner, last)];
  }

  /** What a straight way costs, in cells, or endless where it is shut. */
  private costOf(a: Point, b: Point): number {
    const far = Math.hypot(b.x - a.x, b.y - a.y);
    if (crosses(a, b, this.bays)) return Infinity;
    const steps = Math.max(1, Math.ceil(far / (0.4 * WAYS.cell)));
    let sum = 0;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const at = this.cellOf({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      if (at === undefined || !this.walks(at)) return Infinity;
      sum += this.cells[at] === Ground.lane ? WAYS.lane : 1;
    }
    return (sum * far) / steps / WAYS.cell;
  }
}

/** Whether a straight way leads over any of them. */
function crosses(a: Point, b: Point, bays: readonly Body[]): boolean {
  const line = segmentBody(a, b);
  return bays.some((bay) => {
    const reach = line.length / 2 + bay.length;
    if (Math.abs(bay.x - line.x) > reach || Math.abs(bay.y - line.y) > reach) return false;
    return bodiesOverlap(line, bay, 0);
  });
}

/** The bay a car stands in, or is at. */
export function bayOf(lot: Lot, car: Point): Bay | undefined {
  let best: Bay | undefined,
    least = Infinity;
  for (const bay of lot.bays) {
    const far = Math.hypot(bay.x - car.x, bay.y - car.y);
    if (far < least) [best, least] = [bay, far];
  }
  return best;
}

/** Where someone gets through between two bays side by side, in m. */
function gapsOf({ bays }: Lot, perMeter: number): [Point, Point][] {
  const { length, width } = VEHICLES.car;
  const beyond = (length / 2 + 0.5) * perMeter;
  const gaps: [Point, Point][] = [];
  for (const [i, a] of bays.entries())
    for (const b of bays.slice(i + 1)) {
      const { hx, hy } = a;
      const x = b.x - a.x,
        y = b.y - a.y;
      const apart = Math.abs(x * hy - y * hx) / perMeter;
      const shifted = Math.abs(x * hx + y * hy) / perMeter;
      if (apart > 2 * width || apart < width + 0.6 || shifted > 0.5) continue;
      if (hx * b.hx + hy * b.hy < 0.99) continue;
      const at = (on: number): Point => ({
        x: (a.x + x / 2 + hx * on) / perMeter,
        y: (a.y + y / 2 + hy * on) / perMeter,
      });
      gaps.push([at(-beyond), at(beyond)]);
    }
  return gaps;
}
