/**
 * The open ground round a place, a meter at a time: who could walk there from where without a wall,
 * water or a street in between. Whether a spot is free is costly to find out, so it is looked at from
 * the middle outward, some of it in each step; after that every way across it is quick.
 */
import type { Point } from './occupancy';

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
/** Ways are sorted by half meters, which is near enough. */
const BINS = 2;
/** How far a way keeps from whoever stands about, m, and what it costs to pass closer than that. */
const ELBOW = { room: 1.3, cost: 8 } as const;
/** Half of someone's width, m, with a little to spare. */
const HALF = 0.48;

/** What a cell was found to be; 0 until it is looked at. */
const [FREE, TAKEN] = [1, 2];

/** Whatever is nearest comes first. */
class Bins {
  private readonly bins: number[][] = [];
  private first = 0;
  add(at: number, far: number) {
    const bin = Math.floor(far * BINS);
    (this.bins[bin] ??= []).push(at);
    this.first = Math.min(this.first, bin);
  }
  /** The next one that is still as far as it was when it was added. */
  next(far: (at: number) => number): number | undefined {
    for (; this.first < this.bins.length; this.first++) {
      const bin = this.bins[this.first];
      for (let at = bin?.pop(); at !== undefined; at = bin!.pop())
        if (Math.floor(far(at) * BINS) >= this.first) return at;
    }
  }
}

export class FreeGround {
  /** Cells on each side of the middle one. */
  private readonly half: number;
  private readonly side: number;
  private readonly spots: Uint8Array;
  private readonly ways: Float32Array;
  private readonly edge = new Bins();
  private begun = false;

  /** `free` says of a place whether someone could stand there; those `near` the middle are the first. */
  constructor(
    readonly middle: Point,
    readonly reach: number,
    private readonly near: number,
    private readonly free: (at: Point) => boolean,
  ) {
    this.half = Math.ceil(reach);
    this.side = 2 * this.half + 1;
    this.spots = new Uint8Array(this.side ** 2);
    this.ways = new Float32Array(this.side ** 2).fill(Infinity);
  }

  private at(col: number, row: number): Point {
    return { x: this.middle.x + col - this.half, y: this.middle.y + row - this.half };
  }
  private inside(col: number, row: number) {
    return Math.hypot(col - this.half, row - this.half) <= this.reach;
  }
  private isFree(at: number) {
    return this.spots[at] === FREE;
  }

  /** Looks at so many more places at most; true once all that can be reached is known. */
  grow(looks: number): boolean {
    const { side, spots, ways, half } = this;
    const look = (col: number, row: number) => {
      const at = row * side + col;
      if (!spots[at]) {
        looks--;
        spots[at] = this.free(this.at(col, row)) ? FREE : TAKEN;
      }
      return spots[at] === FREE;
    };
    if (!this.begun) {
      this.begun = true;
      const reach = Math.floor(this.near);
      for (let y = -reach; y <= reach; y++)
        for (let x = -reach; x <= reach; x++) {
          const far = Math.hypot(x, y);
          if (far > this.near || !look(half + x, half + y)) continue;
          const at = (half + y) * side + half + x;
          ways[at] = far;
          this.edge.add(at, far);
        }
    }
    while (looks > 0) {
      const at = this.edge.next((one) => ways[one]!);
      if (at === undefined) return true;
      const [col, row] = [at % side, Math.floor(at / side)];
      for (const [x, y, step] of AROUND) {
        const [c, r] = [col + x, row + y];
        const to = at + y * side + x;
        const far = ways[at]! + step;
        if (!this.inside(c, r) || far >= ways[to]! || !look(c, r)) continue;
        // Nobody squeezes through between two corners.
        if (x && y && !(look(c, row) && look(col, r))) continue;
        ways[to] = far;
        this.edge.add(to, far);
      }
    }
    return false;
  }

  private cellOf({ x, y }: Point): number | undefined {
    const col = Math.round(x - this.middle.x) + this.half,
      row = Math.round(y - this.middle.y) + this.half;
    return col >= 0 && row >= 0 && col < this.side && row < this.side
      ? row * this.side + col
      : undefined;
  }
  /** How far it is to walk from the middle to a place, m; endless if nobody gets there. */
  way(to: Point): number {
    const at = this.cellOf(to);
    return at === undefined ? Infinity : this.ways[at]!;
  }

  /** The nearest free cell to someone who may stand between two. */
  private footing(p: Point): number | undefined {
    const middle = this.cellOf(p);
    if (middle === undefined) return;
    let best: number | undefined,
      least = Infinity;
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++) {
        const at = middle + y * this.side + x;
        if (!this.isFree(at) || this.ways[at] === Infinity) continue;
        const { x: ax, y: ay } = this.at(at % this.side, Math.floor(at / this.side));
        const far = Math.hypot(ax - p.x, ay - p.y);
        if (far < least) [best, least] = [at, far];
      }
    return best;
  }

  /** Whether the straight way is free all along, and leads past none of the `others`. */
  private straight(a: Point, b: Point, others: readonly Point[]): boolean {
    const far = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.ceil(far / 0.35);
    for (let i = 0; i <= steps; i++) {
      const t = steps ? i / steps : 0;
      const x = a.x + (b.x - a.x) * t,
        y = a.y + (b.y - a.y) * t;
      for (const dx of [-HALF, HALF])
        for (const dy of [-HALF, HALF]) {
          const at = this.cellOf({ x: x + dx, y: y + dy });
          if (at === undefined || !this.isFree(at)) return false;
        }
      if (others.some((o) => Math.hypot(o.x - x, o.y - y) < ELBOW.room)) return false;
    }
    return true;
  }

  /**
   * A way from one place to another as the corners to walk to, round the `others` where there is
   * room; undefined if there is none.
   */
  route(from: Point, to: Point, others: readonly Point[] = []): Point[] | undefined {
    const { side } = this;
    const start = this.footing(from),
      end = this.footing(to);
    if (start === undefined || end === undefined) return;
    const [endCol, endRow] = [end % side, Math.floor(end / side)];
    const left = (at: number) => {
      const x = Math.abs((at % side) - endCol),
        y = Math.abs(Math.floor(at / side) - endRow);
      return Math.max(x, y) + (DIAGONAL - 1) * Math.min(x, y);
    };
    const ways = new Map([[start, 0]]),
      came = new Map<number, number>();
    const edge = new Bins();
    const total = (at: number) => ways.get(at)! + left(at);
    edge.add(start, total(start));
    for (let at = edge.next(total); at !== undefined && at !== end; at = edge.next(total)) {
      for (const [x, y, step] of AROUND) {
        const to = at + y * side + x;
        if (!this.isFree(to)) continue;
        if (x && y && !(this.isFree(at + x) && this.isFree(at + y * side))) continue;
        const { x: ax, y: ay } = this.at(to % side, Math.floor(to / side));
        const crowded = others.some((o) => Math.hypot(o.x - ax, o.y - ay) < ELBOW.room);
        const far = ways.get(at)! + step + (crowded ? ELBOW.cost : 0);
        if (far >= (ways.get(to) ?? Infinity)) continue;
        ways.set(to, far);
        came.set(to, at);
        edge.add(to, total(to));
      }
    }
    if (end !== start && !came.has(end)) return;
    const cells: Point[] = [];
    for (let at: number | undefined = end; at !== undefined; at = came.get(at))
      cells.push(this.at(at % side, Math.floor(at / side)));
    cells.reverse();
    // Straight on for as far as they see their way.
    const path = [from];
    for (let i = 0; i < cells.length; i++)
      if (i + 1 === cells.length || !this.straight(path.at(-1)!, cells[i + 1]!, others))
        path.push(cells[i]!);
    // The last cell only stands for the place itself.
    path[path.length - 1] = { x: to.x, y: to.y };
    return path;
  }
}
