/** Where the river of a procession is: along the middle of its water, and across it to its banks. */
import { localMetricProjection, type FluvialRoute } from '@atlas/shared';
import type { Stage } from '../../scenes/stage';
import type { LngLat } from '../types';

/** Banks, m to either side, where a route has none measured (life/procession.ts). */
const BANK = 8;

/** The middle of the water, the way the procession goes there, and how far either bank is, m. */
export type Water = { x: number; y: number; angle: number; half: number };

type Part = { ax: number; ay: number; dx: number; dy: number; long: number; halfA: number; halfB: number }; // prettier-ignore

/** One river, on the stage as it is now. */
export class Course {
  /** m. */
  readonly length: number;
  /** For each point of the route: how far along, where the middle of the water is, and how wide. */
  private readonly along: number[] = [];
  private readonly middles: readonly (readonly [number, number])[];
  private readonly east: Float64Array;
  private readonly north: Float64Array;
  private readonly halves: readonly number[];
  private readonly frame: ReturnType<typeof localMetricProjection>;
  /** The same on the stage. */
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  /** The first and the last part of it on the stage, m along. */
  private spans: (readonly [number, number])[] = [];

  constructor({ route, banks }: Pick<FluvialRoute, 'route' | 'banks'>) {
    this.frame = localMetricProjection(route[0]!);
    const points = route.map(this.frame.to);
    const sides = (i: number) => (banks?.length === route.length ? banks[i]! : [BANK, BANK]);
    this.middles = points.map(([x, y], i) => {
      const [a, b] = [points[Math.max(0, i - 1)]!, points[Math.min(points.length - 1, i + 1)]!];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [left, right] = sides(i);
      const off = (right! - left!) / 2 / long;
      // To the right of the way it goes, with y to the north.
      return [x + (b[1] - a[1]) * off, y - (b[0] - a[0]) * off];
    });
    this.east = Float64Array.from(this.middles, ([x]) => x);
    this.north = Float64Array.from(this.middles, ([, y]) => y);
    this.halves = points.map((_, i) => (sides(i)[0]! + sides(i)[1]!) / 2);
    let gone = 0;
    this.middles.forEach(([x, y], i) => {
      const [px, py] = this.middles[i - 1] ?? [x, y];
      this.along.push((gone += Math.hypot(x - px, y - py)));
    });
    this.length = gone;
    this.xs = new Float64Array(points.length);
    this.ys = new Float64Array(points.length);
  }

  /** Lays it on the stage; `reach` m beyond its edge still count as on it. */
  open(stage: Stage, reach: number) {
    // So near by, the map is as good as flat: two sides are enough to place everything.
    const [x0, y0] = stage.spot(this.frame.from([0, 0]));
    const [ex, ey] = stage.spot(this.frame.from([1000, 0]));
    const [nx, ny] = stage.spot(this.frame.from([0, 1000]));
    this.middles.forEach(([east, north], i) => {
      this.xs[i] = x0 + ((ex - x0) * east + (nx - x0) * north) / 1000;
      this.ys[i] = y0 + ((ey - y0) * east + (ny - y0) * north) / 1000;
    });
    this.spans = [];
    let from: number | undefined;
    for (let i = 1; i < this.along.length; i++) {
      const pad = reach + this.halves[i]!;
      const [ax, bx, ay, by] = [this.xs[i - 1]!, this.xs[i]!, this.ys[i - 1]!, this.ys[i]!];
      const seen = Math.max(ax, bx) > -pad && Math.min(ax, bx) < stage.width + pad && Math.max(ay, by) > -pad && Math.min(ay, by) < stage.height + pad; // prettier-ignore
      if (seen) from ??= this.along[i - 1]!;
      if (from !== undefined && (!seen || i === this.along.length - 1)) {
        this.spans.push([from, this.along[seen ? i : i - 1]!]);
        from = undefined;
      }
    }
  }

  /** The stretches of it on the stage, m along. */
  get seen(): readonly (readonly [from: number, to: number])[] {
    return this.spans;
  }

  /** Each straight part of it on the stage: from where, which way, how long, and to how far aside. */
  eachPart(tell: (part: Part) => void) {
    for (const [from, to] of this.spans)
      for (
        let i = this.segment(from + 1e-3);
        i < this.along.length && this.along[i - 1]! < to;
        i++
      ) {
        const [ax, ay] = [this.xs[i - 1]!, this.ys[i - 1]!];
        const [dx, dy] = [this.xs[i]! - ax, this.ys[i]! - ay];
        const long = Math.hypot(dx, dy) || 1;
        tell({ ax, ay, dx: dx / long, dy: dy / long, long, halfA: this.halves[i - 1]!, halfB: this.halves[i]! }); // prettier-ignore
      }
  }

  private segment(s: number) {
    let [lo, hi] = [1, this.along.length - 1];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.along[mid]! < s) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** The water `s` m along; before its start and past its end it goes straight on. */
  at(s: number): Water {
    const i = this.segment(s);
    const [ax, ay, bx, by] = [this.xs[i - 1]!, this.ys[i - 1]!, this.xs[i]!, this.ys[i]!];
    const long = this.along[i]! - this.along[i - 1]! || 1;
    const share = (s - this.along[i - 1]!) / long;
    const wide = Math.min(1, Math.max(0, share));
    return {
      x: ax + (bx - ax) * share,
      y: ay + (by - ay) * share,
      angle: Math.atan2(by - ay, bx - ax),
      half: this.halves[i - 1]! + (this.halves[i]! - this.halves[i - 1]!) * wide,
    };
  }

  /** The place `off` m to the right of the middle of the water, `s` m along. */
  place(s: number, off: number): [number, number] {
    const { x, y, angle } = this.at(s);
    return [x - Math.sin(angle) * off, y + Math.cos(angle) * off];
  }

  /** How far along a place is, and how far to the right of the middle of the water, m. */
  find(at: LngLat): readonly [s: number, off: number] {
    const [x, y] = this.frame.to(at);
    const { east, north } = this;
    let best = Infinity;
    let [s, aside] = [0, Infinity];
    // For every boat of a fleet in every frame: so nothing is made on the way.
    for (let i = 1; i < east.length; i++) {
      const ax = east[i - 1]!;
      const ay = north[i - 1]!;
      const dx = east[i]! - ax;
      const dy = north[i]! - ay;
      const square = dx * dx + dy * dy || 1;
      const share = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / square));
      const ox = x - ax - dx * share;
      const oy = y - ay - dy * share;
      const far = ox * ox + oy * oy;
      if (far >= best) continue;
      best = far;
      const long = Math.sqrt(square);
      s = this.along[i - 1]! + share * long;
      aside = (dy * ox - dx * oy) / long;
    }
    return [s, aside];
  }
  /** Whether that is on the water, or at most `more` m beside it. */
  holds([s, off]: readonly [number, number], more = 0) {
    const i = this.segment(s);
    return Math.abs(off) <= this.halves[i]! + more;
  }
  /** How far either bank is from the middle of the water there, m. */
  halfAt(s: number) {
    return this.halves[this.segment(s)]!;
  }
  /** The place on the map `s` m along, `off` m to the right of the middle of the water. */
  lngLat(s: number, off = 0): LngLat {
    const i = this.segment(s);
    const share = (s - this.along[i - 1]!) / (this.along[i]! - this.along[i - 1]! || 1);
    const [[ax, ay], [bx, by]] = [this.middles[i - 1]!, this.middles[i]!];
    const aside = off / (Math.hypot(bx - ax, by - ay) || 1);
    return this.frame.from([
      ax + (bx - ax) * share + (by - ay) * aside,
      ay + (by - ay) * share - (bx - ax) * aside,
    ]);
  }
}
