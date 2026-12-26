/** Hot springs (`Grounds.springs`) in meters, as they are drawn and as people go about in them. */
import type { Springs } from '@atlas/shared';
import type { Ground, Spot } from '../../fields/land';
import { apart } from '../../math';
import { sample } from '../../life/random';
import { around, insideOf } from '../sheet';
import { minus, unit } from '../ways';

export type Pool = {
  ring: readonly Spot[];
  box: ReturnType<typeof around>;
  middle: Spot;
  /** m², and how warm it is: 0 at `COLD` °C and less, 1 at `HOT`. */
  area: number;
  heat: number;
  deep: number;
  steps: Spot;
  /** The way in from there. */
  enters: Spot;
};
const COLD = 26,
  HOT = 39;

/** Who is this close to a corner of a path is at it, m. */
const SAME = 0.4;

export class Bath {
  readonly pools: readonly Pool[];
  readonly spots: (places: readonly (readonly [number, number])[]) => Spot[];
  readonly gate: Spot;
  readonly middle: Spot;
  /** The corners of all paths, and where one gets to from each, and how far that is, m. */
  private readonly corners: Spot[] = [];
  private readonly next: { to: number; far: number }[][] = [];

  constructor(
    readonly laid: Springs,
    ground: Ground,
  ) {
    this.spots = (places) => places.map((at) => ground.meters(at));
    this.pools = laid.pools.map(({ ring: places, heat, deep, steps: at }) => {
      const ring = this.spots(places),
        steps = ground.meters(at);
      const box = around(ring);
      const middle: Spot = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      const area = Math.abs(ring.reduce((sum, [x, y], i) => {
        const [u, v] = ring[(i || ring.length) - 1]!;
        return sum + (u * y - x * v) / 2;
      }, 0)); // prettier-ignore
      const warm = Math.max(0, Math.min(1, (heat - COLD) / (HOT - COLD)));
      return { ring, box, middle, area, heat: warm, deep, steps, enters: unit(minus(middle, steps)) }; // prettier-ignore
    });
    for (const path of laid.paths) {
      let last: number | undefined;
      for (const at of this.spots(path)) {
        const now = this.cornerAt(at);
        if (last !== undefined && last !== now) {
          const far = apart(this.corners[last]!, this.corners[now]!);
          this.next[last]!.push({ to: now, far });
          this.next[now]!.push({ to: last, far });
        }
        last = now;
      }
    }
    this.gate = this.corners[0]!;
    this.middle = [0, 1].map((axis) => this.pools.reduce((sum, { middle }) => sum + middle[axis]!, 0) / this.pools.length) as [number, number]; // prettier-ignore
  }

  private cornerAt(at: Spot): number {
    const known = this.corners.findIndex((one) => apart(one, at) < SAME);
    if (known >= 0) return known;
    this.next.push([]);
    return this.corners.push(at) - 1;
  }

  /** The shortest way along the paths between two places on them, both of them in it; none if there is no way. */
  way(from: Spot, to: Spot): Spot[] {
    const [start, end] = [this.cornerNear(from), this.cornerNear(to)];
    const far = this.corners.map(() => Infinity),
      came = this.corners.map(() => -1);
    far[start] = 0;
    const open = new Set(this.corners.keys());
    while (open.size) {
      let at = -1;
      for (const one of open) if (at < 0 || far[one]! < far[at]!) at = one;
      open.delete(at);
      if (at === end || far[at] === Infinity) break;
      for (const { to: next, far: long } of this.next[at]!)
        if (far[at]! + long < far[next]!) [far[next], came[next]] = [far[at]! + long, at];
    }
    if (far[end] === Infinity) return [];
    const found: Spot[] = [];
    for (let at = end; at >= 0; at = came[at]!) found.unshift(this.corners[at]!);
    return found;
  }
  private cornerNear(at: Spot) {
    let best = 0;
    this.corners.forEach((one, i) => {
      if (apart(one, at) < apart(this.corners[best]!, at)) best = i;
    });
    return best;
  }

  /** The pool that a place is in, if it is in any. */
  poolAt([x, y]: Spot): Pool | undefined {
    return this.pools.find(({ box, ring }) => x > box[0] && x < box[2] && y > box[1] && y < box[3] && insideOf(ring, x, y) > 0); // prettier-ignore
  }
}

/**
 * Somewhere in a pool, at least so far from its rim, m, by the dice of a seed; the farthest of a few from
 * whoever is there already.
 */
export function placeIn(
  { ring, box, middle }: Pool,
  seed: number,
  nth: number,
  rim: number,
  others: readonly Spot[] = [],
): Spot {
  let [best, most] = [middle, -1];
  for (let i = 0; i < 8; i++) {
    const [u, v] = [sample(seed, nth * 16 + i, 811), sample(seed, nth * 16 + i, 812)];
    const at: Spot = [box[0] + (box[2] - box[0]) * u, box[1] + (box[3] - box[1]) * v];
    if (insideOf(ring, at[0], at[1]) < rim) continue;
    const near = others.reduce((least, one) => Math.min(least, apart(one, at)), 50);
    if (near > most) [best, most] = [at, near];
    if (!others.length) break;
  }
  return best;
}
