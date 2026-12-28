/**
 * Someone standing about who is shooed off: they walk a couple of meters aside, to free ground off
 * the road, and come back once they have been left alone for a while. Only says where they go:
 * simulate.ts walks them there like anywhere else, past the same checks.
 */
import { traitShare } from './gatherer-motion';
import { dist } from '../math';
import { ADULT_BODY, bodiesOverlap, type Body } from './occupancy';
import { POKED } from './pokes';
import type { Gatherer } from './simulate';

export const ASIDE = {
  /** How far they go, m: the first of these with room. */
  reach: [2.2, 1.6],
  /** How fast, m/s. */
  pace: 1.8,
  /** How long they stay there, s. */
  stay: 10,
} as const;

/**
 * Which ways they try, from the way they face, radians: to a side first, then back, and forward at
 * last. Close to a road only some leave them room to turn.
 */
const WAYS = [4, -4, 5, -5, 6, -6, 7, -7, 8, 3, -3, 2, -2, 1, -1, 0].map((n) => (n * Math.PI) / 8);

/** Whether someone fits where they are put, with a space `minimum` m wide off the road. */
type Fits = (before: Gatherer, minimum: number) => boolean;

/** Whether the way from one place to another, in tile units, is clear of a body, m. */
function goesAround(from: Place, to: Place, perMeter: number, body: Body): boolean {
  const steps = Math.ceil(dist(from, to) / perMeter / 0.2);
  for (let i = 1; i <= steps; i++) {
    const [x, y] = (['x', 'y'] as const).map(
      (k) => (from[k] + ((to[k] - from[k]) * i) / steps) / perMeter,
    ) as [number, number];
    if (bodiesOverlap({ ...ADULT_BODY, x, y, hx: to.hx, hy: to.hy }, body)) return false;
  }
  return true;
}
type Place = Pick<Gatherer, 'x' | 'y' | 'hx' | 'hy'>;

type Shooed = {
  /** Where they stood, and how briskly they walked. */
  x: number;
  y: number;
  drive: number | undefined;
  back: number;
  /** Where they are heading, once that is found. */
  to?: Pick<Gatherer, 'x' | 'y' | 'hx' | 'hy'>;
  asked: boolean;
  /** Whether they come back. */
  returns: boolean;
  /** What stands there that nothing else keeps them out of. */
  around?: Body | undefined;
};

export class StepAside {
  private readonly shooed = new WeakMap<Gatherer, Shooed>();
  /**
   * Has someone step aside, or further aside, from their next step on; for good without `returns`,
   * and `around` whatever else stands there, in their tile, m.
   */
  ask(g: Gatherer, clock: number, returns = true, around?: Body) {
    const { x, y, drive } = this.shooed.get(g) ?? g;
    this.shooed.set(g, { x, y, drive, back: clock + ASIDE.stay, asked: true, returns, around });
  }
  /** Whether they are on their way aside just now, and in a hurry. */
  hurries(g: Gatherer): boolean {
    return !!this.shooed.get(g)?.to;
  }
  /** Points someone where they go next. */
  step(g: Gatherer, clock: number, perMeter: number, fits: Fits) {
    const own = this.shooed.get(g);
    if (!own) return;
    if (own.asked) {
      own.asked = false;
      g.drive = own.drive;
      own.to = this.spot(g, perMeter, fits, own.around);
      if (own.to) {
        // They turn on their heel: there may be no room for it bit by bit.
        [g.hx, g.hy] = [own.to.hx, own.to.hy];
        [g.tx, g.ty] = [own.to.x, own.to.y];
        g.momentFacing = undefined;
        g.drive = (ASIDE.pace * perMeter) / g.speed;
        g.pause = 0;
      } else if (!own.returns) {
        // No room beside them: then to some other place on their grounds.
        this.shooed.delete(g);
        [g.tx, g.ty, g.pause] = [g.x, g.y, 0];
      }
      return;
    }
    const { to } = own;
    if (to && g.tx === to.x && g.ty === to.y && (g.x !== to.x || g.y !== to.y)) return;
    if (to) {
      // There, or something came in the way.
      own.to = undefined;
      g.drive = own.drive;
      [g.tx, g.ty] = [g.x, g.y];
      // Until just after they are sent back.
      g.pause = Math.max(0, own.back - clock) + 1;
      if (!own.returns) this.shooed.delete(g);
    } else if (clock >= own.back) {
      this.shooed.delete(g);
      [g.tx, g.ty] = [own.x, own.y];
      g.pause = 0;
    }
  }
  /** Free ground beside someone, on one hand for some and on the other for others. */
  private spot(g: Gatherer, perMeter: number, fits: Fits, around?: Body): Shooed['to'] {
    const before = { ...g };
    const hand = traitShare(g.rank, 6) < 0.5 ? 1 : -1;
    for (const reach of ASIDE.reach)
      for (const way of WAYS) {
        const c = Math.cos(way * hand),
          s = Math.sin(way * hand);
        g.hx = before.hx * c - before.hy * s;
        g.hy = before.hx * s + before.hy * c;
        const turned = { ...g };
        const turns = fits(turned, 0);
        g.x += g.hx * reach * perMeter;
        g.y += g.hy * reach * perMeter;
        const { x, y, hx, hy } = g;
        const free =
          turns &&
          fits(turned, POKED.roadM) &&
          // Clear of the walls they stand around, too, or they would walk along them forever.
          Math.hypot(x - g.cx, y - g.cy) >= g.inner &&
          (!around || goesAround(before, g, perMeter, around));
        Object.assign(g, before);
        if (free) return { x, y, hx, hy };
      }
    return undefined;
  }
}
