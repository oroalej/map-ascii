/**
 * Cars that come out of a garage beside a street (life/crash-pair.ts): from under the roof of a house
 * near it, over the sidewalk, and round into their lane. Until they are in that they aren't in the
 * traffic yet, so they wait at the gate until the street is clear, and look out for people themselves.
 */
import type { Car } from './crash-actors';
import type { CrashStreet, Stand, StreetPlace } from './crash-street';
import { LookOut } from './in-the-way';
import type { PedestrianView } from './pedestrians';
import { sample } from './random';
import type { Mover } from './simulate';
import { VEHICLES, type CraftType } from './vehicles';

export const GATES = {
  /**
   * Where they are along the street, m from the place: the best, from the farthest to the nearest, for
   * the first of them and for the other one; and how far apart they are at least.
   */
  lead: { best: -13, from: -26, to: -8 },
  rear: { best: -32, from: -56, to: -25 },
  between: 13,
  /** How far from the edge of the street a house may stand, m, and how far apart the places are that are tried. */
  setback: [1, 24],
  step: 1.5,
  /** How far under the roof one stands, m, from the wall to its middle, and what it keeps clear on either side. */
  inside: 3,
  beside: 1.25,
  /** How long its curve takes along the street, m, and how fast it comes: over the sidewalk, and in its lane. */
  round: 8,
  slow: 3.4,
  fast: 5.6,
  picksUp: 1.6,
  /** Whoever comes along this near behind it, m, is let by first, and this near on the other side. */
  clear: 26,
  across: 14,
  /** But it doesn't wait for longer than so, s. */
  patience: 9,
} as const;

export type Gate = {
  /** Where along the street, m from its middle, and on which side of it: 1 the one they drive on. */
  along: number;
  side: 1 | -1;
  /** From the middle of the street to where it stands, m. */
  off: number;
};

/** The nearest garage to the best place along a street, on either side of it. */
export function gateNear(
  street: CrashStreet,
  half: number,
  { best, from, to }: { best: number; from: number; to: number },
  roofed: (spot: { along: number; right: number }) => boolean,
  /** Whether one could come into its lane so far along. */
  joins: (along: number) => boolean,
): Gate | undefined {
  const { setback, step, inside, beside } = GATES;
  for (let by = 0; by <= Math.max(best - from, to - best); by += step)
    for (const along of by ? [best - by, best + by] : [best]) {
      if (along < from || along > to || !joins(along + GATES.round)) continue;
      for (const side of [1, -1] as const) {
        const under = (off: number, aside: number) =>
          roofed({ along: along + aside, right: side * off });
        for (let d: number = setback[0]; d <= setback[1]; d += 0.75) {
          const wall = half + d;
          if (![-beside, 0, beside].some((aside) => under(wall, aside))) continue;
          // The whole of it fits in, and it is no corner that it would look out of.
          if (
            [-beside, beside].every(
              (aside) => under(wall + 1, aside) && under(wall + inside + 2, aside),
            )
          )
            return { along, side, off: wall + inside };
          break;
        }
      }
    }
  return;
}

/** A car that nobody has seen yet. */
export function newCar(
  { life, line, dir }: Pick<StreetPlace, 'life' | 'line' | 'dir'>,
  seed: number,
): Mover & { vehicle: CraftType } {
  const { paints } = VEHICLES.car;
  return {
    ...{
      kind: 'vehicle',
      vehicle: 'car',
      line,
      dir,
      from: 0,
      d: 0,
      speed: 6 * life.perMeter,
      v: 0,
    },
    paint: paints[Math.floor(sample(seed, 0, 1) * paints.length)]!,
    ...{ lane: 0.5, pause: 0, rank: 0, x: 0, y: 0, hx: 1, hy: 0, routing: { seed, turns: 0 } },
  };
}

/** One on its way out of a garage and into its lane. */
export class Emerging {
  /** How far it is along its way, m, and how fast, m/s. */
  private gone = 0;
  speed = 0;
  private waited = 0;
  private readonly points: { along: number; right: number; at: number }[] = [];
  constructor(
    readonly car: Car,
    private readonly gate: Gate,
    lane: number,
    /** How fast it wants to be in the end, m/s. */
    private readonly most: number = GATES.fast,
  ) {
    const { along, side, off } = gate,
      from = { along, right: side * off },
      to = { along: along + GATES.round, right: lane },
      // Straight out of the gate, and straight on in its lane.
      corner = { along, right: lane + side * 0.5 };
    let at = 0;
    for (let i = 0; i <= 40; i++) {
      const u = i / 40,
        [a, b, c] = [(1 - u) ** 2, 2 * u * (1 - u), u * u];
      const p = {
        along: a * from.along + b * corner.along + c * to.along,
        right: a * from.right + b * corner.right + c * to.right,
      };
      const last = this.points.at(-1);
      if (last) at += Math.hypot(p.along - last.along, p.right - last.right);
      this.points.push({ ...p, at });
    }
    this.car.stand = this.stand();
  }
  /** Where its lane begins for it, m along the street. */
  get lane() {
    return this.gate.along + GATES.round;
  }
  /** How far it has yet to go, m. */
  get left() {
    return this.points.at(-1)!.at - this.gone;
  }
  /** Where it stands, or once it has gone on for `more` m. */
  private stand(more = 0): Stand {
    const { points } = this,
      gone = this.gone + more,
      over = Math.max(0, gone - points.at(-1)!.at),
      i = over
        ? points.length - 1
        : Math.max(
            1,
            points.findIndex(({ at }) => at >= gone),
          ),
      [a, b] = [points[i - 1]!, points[i]!],
      u = Math.min(1, (gone - a.at) / (b.at - a.at || 1));
    // It faces the way it goes, a little ahead of itself.
    const n = points[Math.min(points.length - 1, i + 2)]!,
      m = points[Math.max(0, i - 3)]!;
    return {
      along: a.along + (b.along - a.along) * u + over,
      right: a.right + (b.right - a.right) * u,
      turn: Math.atan2(n.right - m.right, n.along - m.along),
    };
  }
  /** Somebody stands before it. */
  get waits() {
    return this.looks.waits;
  }
  private readonly looks = new LookOut();
  /** How far it can go on, m, at a speed, until somebody is before it. */
  private room(dt: number, street: CrashStreet, people: PedestrianView, speed: number): number {
    const { long, wide } = this.car;
    const bumper = (by: number) => street.bumper(this.stand(by), long);
    return this.looks.room(dt, street.place.life, people, bumper, {
      long,
      wide,
      speed,
      left: Infinity,
    });
  }
  /**
   * Goes on for `dt` s, unless somebody drives by and it isn't out yet, or somebody on foot is before
   * it; whether it is in its lane.
   */
  step(dt: number, clear: () => boolean, street: CrashStreet, people: PedestrianView): boolean {
    const long = this.points.at(-1)!.at;
    if (!this.gone && !clear() && (this.waited += dt) < GATES.patience) return false;
    const most = this.gone < long * 0.6 ? GATES.slow : this.most;
    this.speed = Math.min(
      most,
      this.speed + GATES.picksUp * dt * (this.gone > long * 0.5 ? 2 : 1.4),
    );
    const room = this.room(dt, street, people, this.speed);
    this.speed = Math.min(this.speed, LookOut.pace(room));
    this.gone = Math.min(long, this.gone + Math.min(room, this.speed * dt));
    this.car.stand = this.stand();
    return this.gone >= long - 1e-6;
  }
}
