/**
 * People who go somewhere in a crowd: out of a door, along their way, and in at another. They wait
 * at the curb for a gap in the traffic, and in the rain they run, or stand by a wall until it is
 * over. The rest of the city's people are movers (life/tile); these only know their way
 * and what drives across it, so there can be many of them.
 */
import { between, clamp, dist, type Point } from '../../math';
import { turnTo, type CrowdScene, type Figure } from './afoot';
import { under, type Aside } from './covers';
import type { Crossing, Trail } from './trails';

export const WALKERS = {
  /** They step out into a street once nothing gets to them within so many s of being across. */
  spare: 0.8,
  /** After so long at a curb, s, they make do with less, and hurry over. */
  waits: 14,
  /** They look that often, s. */
  looks: 0.25,
  /** How much faster they are where they cross, and in the rain. */
  across: 1.25,
  dash: 2.1,
  /** Those without an umbrella look for a wall to stand by in as much rain as this. */
  rain: 0.3,
  /**
   * How far ahead a place by a wall may be, m; how many stand at one, and how far apart, m; and how
   * much farther they rather run for a shed or a tree, m. With no place near they look again after so
   * many m.
   */
  shelter: { reach: 70, again: 5, most: 7, apart: 0.62, rather: 25 },
  /** They don't all go on in the same moment once it is over, s. */
  after: [1, 14],
} as const;

export type Trip = Omit<Figure, keyof Point | 'hx' | 'hy' | 'walked'> & {
  trail: Trail;
  /** Where they come out and go in, m along it, and the doors. */
  from: number;
  to: number;
  out: Point;
  in: Point;
  /** m/s, and how far they keep to the outside of the way, m. */
  pace: number;
  aside: number;
  /** What becomes of them there, if they don't go in at a door. */
  then?: (who: Figure & { pace: number }) => void;
};

type Phase = 'out' | 'way' | 'in' | 'aside' | 'stands' | 'back';
export type CrowdWalker = Trip &
  Figure & {
    phase: Phase;
    /** How far along the way, or along the straight bit before or after it, m. */
    at: number;
    /** For how long they have stood at a curb, s; and the crossing they are on. */
    waited: number;
    crossing?: { from: number; to: number } | undefined;
    /** The place by a wall they run to, and until when they stay there once it is dry, s. */
    shelter?: Shelter | undefined;
    stays: number;
    /** With no place near they look for one again so far along the way, m. */
    seeks: number;
    /** The point of the way they were at last (`placeOn`). */
    hint: number;
  };
type Shelter = Point & { at: number };

/** Whatever drives there, in the frame of the streets, m and m/s. */
export type Driven = Point & {
  hx: number;
  hy: number;
  v: number;
  length: number;
  width: number;
};

/** The sheds and trees by a way. */
export type DryBy = (trail: Trail) => readonly Aside[] | undefined;
/** Whether those who wait at a crossing with its middle there may set off (`Turns`). */
export type Lets = (crossing: Crossing, middle: Point) => boolean;
/** Whatever drives near a place. */
export type Traffic = (at: Point) => readonly Driven[];

/** The point so far along a way, for whoever was near there a moment ago. */
export function placeOn(trail: Trail, at: number, hint: number) {
  const { xs, ys, along } = trail;
  let i = clamp(hint, 0, along.length - 2);
  while (i < along.length - 2 && along[i + 1]! <= at) i++;
  while (i > 0 && along[i]! > at) i--;
  const run = along[i + 1]! - along[i]! || 1,
    t = clamp((at - along[i]!) / run);
  const [dx, dy] = [xs[i + 1]! - xs[i]!, ys[i + 1]! - ys[i]!],
    size = Math.hypot(dx, dy) || 1;
  return { x: xs[i]! + dx * t, y: ys[i]! + dy * t, hx: dx / size, hy: dy / size, hint: i };
}

/** Whether nothing would get to a place in the street within so many s, for so wide a way over it. */
export function streetClear(
  traffic: readonly Driven[],
  at: Point,
  half: number,
  seconds: number,
): boolean {
  return !traffic.some(({ x, y, hx, hy, v, length, width }) => {
    const [dx, dy] = [at.x - x, at.y - y];
    const ahead = dx * hx + dy * hy,
      beside = Math.abs(dx * hy - dy * hx);
    if (v < 0.4) return Math.abs(ahead) < length / 2 + 0.7 && beside < width / 2 + 0.7;
    return (
      beside < half + width / 2 + 0.4 &&
      ahead > -(length / 2 + 0.5) &&
      ahead < length / 2 + half + v * seconds + 0.5
    );
  });
}

export class CrowdWalkers {
  readonly all: CrowdWalker[] = [];

  /** `at`: how far on they are already, m along their way. */
  send(trip: Trip, at?: number): CrowdWalker {
    const { out, trail, from } = trip;
    const walker: CrowdWalker = {
      ...trip,
      phase: at === undefined ? 'out' : 'way',
      at: at ?? 0,
      ...{ x: out.x, y: out.y, hx: 1, hy: 0, walked: 0, waited: 0, stays: 0, seeks: 0, hint: 0 },
    };
    const there = placeOn(trail, at ?? from, 0);
    if (at !== undefined) Object.assign(walker, there);
    else {
      // A door right on their way has no direction to set off in.
      const far = dist(out, there);
      if (far) [walker.hx, walker.hy] = [(there.x - out.x) / far, (there.y - out.y) / far];
    }
    this.all.push(walker);
    return walker;
  }
  /** How many are out for that. */
  count(scenes: ReadonlySet<CrowdScene>): number {
    let count = 0;
    for (const { scene } of this.all) if (scenes.has(scene)) count++;
    return count;
  }
  keep(still: (one: CrowdWalker) => boolean) {
    let kept = 0;
    for (const one of this.all) if (still(one)) this.all[kept++] = one;
    this.all.length = kept;
  }
  clear() {
    this.all.length = 0;
  }

  step(dt: number, rain: number, traffic: Traffic, lets: Lets, dry: DryBy = () => []) {
    const wet = rain >= WALKERS.rain;
    this.keep((one) => this.move(one, dt, wet, traffic, lets, dry));
  }

  /** False once they have gone in. */
  private move(
    one: CrowdWalker,
    dt: number,
    wet: boolean,
    traffic: Traffic,
    lets: Lets,
    dry: DryBy,
  ): boolean {
    const soaked = wet && soaks(one);
    const pace = one.pace * (soaked ? WALKERS.dash : 1);
    if (one.phase === 'stands') {
      if (wet) one.stays = between(WALKERS.after, (one.seed % 997) / 997);
      else if ((one.stays -= dt) <= 0) one.phase = 'back';
      return true;
    }
    if (one.phase !== 'way') return this.straight(one, pace * dt, dt);
    if (!soaked) one.seeks = 0;
    else if (!one.shelter && one.at >= one.seeks) {
      const covers = dry(one.trail);
      if (covers) {
        one.shelter = this.shelterFor(one, covers);
        one.seeks = one.at + WALKERS.shelter.again;
      }
    }
    let step = pace * dt;
    const end = one.shelter?.at ?? one.to;
    const { crossing } = one;
    if (crossing && one.at >= crossing.to) one.crossing = undefined;
    else if (crossing) step *= WALKERS.across;
    if (!one.crossing) {
      // Each has a place of their own at the curb, so that they stand there as a group.
      const next = one.trail.crossings.find(({ to }) => to > one.at + 0.1);
      const curb = next && next.from - ((one.seed >>> 4) % 8) * 0.22;
      if (next && curb! < end && one.at + step >= curb!) {
        one.at = Math.max(one.at, curb!);
        const looked = Math.floor(one.waited / WALKERS.looks);
        if (one.waited && Math.floor((one.waited += dt) / WALKERS.looks) === looked) return true;
        const half = (next.to - next.from) / 2,
          middle = placeOn(one.trail, next.from + half, one.hint);
        const tired = one.waited > WALKERS.waits;
        const seconds = (tired ? 0.55 : 1) * ((2 * half) / (pace * WALKERS.across) + WALKERS.spare);
        if (lets(next, middle) && streetClear(traffic(middle), middle, half, seconds)) {
          one.crossing = next;
          one.waited = 0;
        } else {
          one.waited ||= dt;
          return true;
        }
      }
    }
    one.at = Math.min(end, one.at + step);
    one.walked += step;
    const { x, y, hx, hy, hint } = placeOn(one.trail, one.at, one.hint);
    one.hint = hint;
    // Side by side only once they are well out of the door.
    const free = clamp(Math.min(one.at - one.from, one.to - one.at) / 4) * one.aside;
    turnTo(one, hx, hy, dt);
    one.x = x - hy * free;
    one.y = y + hx * free;
    if (one.at >= end) {
      one.phase = one.shelter ? 'aside' : 'in';
      one.at = 0;
    }
    return true;
  }

  /** The bit from a door to the way, or from the way to a door. */
  private straight(one: CrowdWalker, step: number, dt: number): boolean {
    const { phase, shelter, trail } = one;
    const to =
      phase === 'in'
        ? one.in
        : phase === 'aside'
          ? shelter!
          : placeOn(trail, phase === 'back' ? shelter!.at : one.from, one.hint);
    const [dx, dy] = [to.x - one.x, to.y - one.y],
      left = Math.hypot(dx, dy);
    if (left > 0.05) turnTo(one, dx / left, dy / left, dt);
    const by = Math.min(left, step);
    if (left > 0) {
      one.x += (dx / left) * by;
      one.y += (dy / left) * by;
    }
    one.walked += by;
    if (left > step) return true;
    if (phase === 'in') {
      one.then?.(one);
      return false;
    }
    if (phase === 'aside') {
      one.phase = 'stands';
      // They look out at the street.
      const out = placeOn(trail, shelter!.at, one.hint),
        far = dist(out, one) || 1;
      one.hx = (out.x - one.x) / far;
      one.hy = (out.y - one.y) / far;
      return true;
    }
    one.at = phase === 'back' ? shelter!.at : one.from;
    if (phase === 'back') one.shelter = undefined;
    one.phase = 'way';
    return true;
  }

  /**
   * The next place on their way with room under it: a shed, a big tree, or a door, where they stand
   * along the wall on both sides.
   */
  private shelterFor(one: CrowdWalker, covers: readonly Aside[]): Shelter | undefined {
    const { reach, most, apart, rather } = WALKERS.shelter,
      last = Math.min(one.at + reach, one.to),
      ahead = ({ at }: { at: number }) => at > one.at + 1 && at <= last;
    const free = (p: Point) =>
      !this.all.some(({ shelter }) => shelter && dist(shelter, p) < apart * 0.9);
    /** The first of its places that nobody has taken. */
    const placeAt = (at: number, many: number, place: (i: number) => Point) => {
      for (let i = 0; i < many; i++) {
        const p = place(i);
        if (free(p)) return { x: p.x, y: p.y, at };
      }
      return;
    };
    const first = <T extends { at: number }>(
      all: readonly T[],
      to: (it: T) => Shelter | undefined,
    ) => {
      for (const it of all) {
        const place = ahead(it) && to(it);
        if (place) return place;
      }
      return;
    };
    const cover = first(covers, (it) => placeAt(it.at, it.most, (i) => under(it, i)));
    const door = first(one.trail.doors, ({ x, y, at }) => {
      const { hx, hy } = placeOn(one.trail, at, one.hint);
      return placeAt(at, most, (i) => {
        const by = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * apart;
        return { x: x + hx * by, y: y + hy * by };
      });
    });
    return cover && (!door || cover.at < door.at + rather) ? cover : door;
  }
}
/** Whether the rain has them run. */
export const soaks = ({ umbrella }: CrowdWalker) => !umbrella;
/** Whether they stand, at a curb or by a wall. */
export const stands = ({ phase, waited }: CrowdWalker) => phase === 'stands' || waited > 0;
