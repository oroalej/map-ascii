import { TRANSIT_BITS } from '@atlas/shared';
import { DEFAULT_ROAD_WIDTH_M, HAILING, usableLines } from './config';
import { inTile, type LifeGeometry, type LifeLine } from './geometry';
import type { WalkPoint } from './navigation';
import { boundsOf } from './occupancy';
import { between, random } from './random';
import type { Mover } from './simulate';
import type { CraftType } from './vehicles';

/**
 * Waving down a ride anywhere along a road, and getting off anywhere (config.ts `HAILING`).
 * `LocalScenes` moves the walkers and vehicles; this keeps the curbs people can do it at, who is
 * near them, and who is aboard. Everything draws from a stream of its own.
 */

/** Craft people wave down; buses keep to their stops. */
export const HAILABLE = TRANSIT_BITS.jeepney | TRANSIT_BITS.tricycle;
/** What kind of ride a vehicle is to those who want one: a pedicab does as well as a tricycle. */
export const hailBits = (vehicle: CraftType): number =>
  TRANSIT_BITS[(vehicle === 'pedicab' ? 'tricycle' : vehicle) as keyof typeof TRANSIT_BITS] ?? 0;

/** A standing place at the curb of a road, for the traffic that keeps to that side of it. */
export type CurbSpot = WalkPoint & {
  /** The way that traffic goes, a unit vector. */
  hx: number;
  hy: number;
  road: number;
  direction: 1 | -1;
  roadWidth: number;
  /** From the road's centre line, m. */
  roadGap: number;
  /** From the road's first vertex, tile units. */
  along: number;
};
/** A place on a walking line, in mapped order: past vertex `v`, `d` tile units along. */
type Footing = WalkPoint & { line: number; v: number; length: number; d: number };
/** A legal curb with a clear way to a walk. */
export type Landing = CurbSpot & {
  footing: Footing;
  /** Metres of straight road to it, from `turned` m past the last bend, and from it to the next. */
  before: number;
  after: number;
  /** Someone who could come here for a ride, how far they have to walk, m, and when that was so. */
  near?: Mover;
  walk: number;
  seen: number;
};
/** A road a vehicle can drive: its code (`line * 2`, plus 1 going backward), and where it gets on. */
export type RoadAhead = {
  code: number;
  /** Where along the road it gets on, tile units, and how far off that is, m. */
  along: number;
  at: number;
  /** The turns it takes to get there (`VehicleRouting.route`). */
  route: readonly number[];
};
export type Ride = {
  /** Who they left with, while that vehicle is still about. */
  carrier?: Mover;
  /** Seconds until they want to get off; negative once they do. */
  left: number;
  /** When a driver may next look for the way to a curb for them, s. */
  look?: number;
};

/** The curbs of a tile where people can get on and off, found once. */
export class Landings {
  /** By `RoadAhead.code`, in the order they are driven past. */
  private readonly roads = new Map<number, Landing[]>();
  /** By the squares people within `HAILING.walk` of them can stand in. */
  private readonly places = new Map<number, Landing[]>();
  /** Segments of the walks (their first vertex, and line) by the squares within reach of them. */
  private readonly bins = new Map<number, [v: number, line: number][]>();
  private readonly bin: number;
  private readonly reach: number;
  /** When anyone was last near one, s. */
  offered = -Infinity;

  constructor(
    private readonly geo: LifeGeometry,
    private readonly perMeter: number,
  ) {
    this.bin = HAILING.footing * perMeter;
    this.reach = HAILING.walk * perMeter;
  }

  *prepare(
    clear: (a: WalkPoint, b: WalkPoint) => boolean,
    legal: (spot: CurbSpot) => boolean,
  ): Generator<void, void, void> {
    const { coords, starts, kinds } = this.geo;
    for (let line = 0; line < kinds.length; line++) {
      if (!usableLines.person.includes(kinds[line]! as LifeLine)) continue;
      yield;
      for (let v = starts[line]!; v < starts[line + 1]! - 1; v++) {
        const [x0, y0, x1, y1] = boundsOf([this.point(v), this.point(v + 1)]);
        this.spread(this.bins, { x: x0, y: y0 }, { x: x1, y: y1 }, this.bin, [v, line]);
      }
    }
    if (!this.bins.size) return;
    const step = HAILING.step * this.perMeter;
    for (let line = 0; line < kinds.length; line++) {
      const roadWidth = this.geo.widths[line] || DEFAULT_ROAD_WIDTH_M;
      if (!usableLines.vehicle.includes(kinds[line]! as LifeLine) || roadWidth < HAILING.minWidth)
        continue;
      const roadGap = roadWidth / 2 + HAILING.curb,
        bends = this.bends(line);
      for (const direction of [1, -1] as const) {
        if (this.geo.oneway?.[line] && this.geo.oneway[line] !== direction) continue;
        const found: Landing[] = [];
        let before = 0,
          next = step / 2;
        for (let v = starts[line]!; v < starts[line + 1]! - 1; v++) {
          yield;
          const dx = coords[v * 2 + 2]! - coords[v * 2]!,
            dy = coords[v * 2 + 3]! - coords[v * 2 + 1]!,
            length = Math.hypot(dx, dy);
          for (; next < before + length; next += step) {
            const straight = (way: number) =>
              Math.min(...bends.map((at) => (at - next) * way).filter((d) => d >= 0)) /
              this.perMeter;
            const t = (next - before) / length;
            const hx = (dx / length) * direction,
              hy = (dy / length) * direction;
            const spot: CurbSpot = {
              x: coords[v * 2]! + dx * t - hy * roadGap * this.perMeter,
              y: coords[v * 2 + 1]! + dy * t + hx * roadGap * this.perMeter,
              hx,
              hy,
              road: line,
              direction,
              roadWidth,
              roadGap,
              along: next,
            };
            const footing = inTile(spot) && this.footing(spot, clear);
            if (!footing || !inTile(footing) || !legal(spot)) continue;
            found.push({
              ...spot,
              footing,
              before: straight(-direction) - HAILING.turned,
              after: straight(direction),
              walk: 0,
              seen: -Infinity,
            });
          }
          before += length;
        }
        if (!found.length) continue;
        if (direction === -1) found.reverse();
        this.roads.set(line * 2 + (direction === 1 ? 0 : 1), found);
        for (const landing of found)
          this.spread(this.places, landing, landing, this.reach, landing);
      }
    }
    this.bins.clear();
  }
  /** How far along a road its bends are, and its ends, tile units. */
  private bends(line: number): number[] {
    const { starts } = this.geo,
      bends = [0];
    let along = 0,
      last: { x: number; y: number; length: number } | undefined;
    for (let v = starts[line]!; v < starts[line + 1]! - 1; v++) {
      const a = this.point(v),
        b = this.point(v + 1);
      const x = b.x - a.x,
        y = b.y - a.y,
        length = Math.hypot(x, y);
      if (last && last.x * x + last.y * y < HAILING.straight * last.length * length)
        bends.push(along);
      along += length;
      last = { x, y, length };
    }
    return [...bends, along];
  }
  /** Files a thing under every square within `reach` of its bounds, squares of that size. */
  private spread<T>(bins: Map<number, T[]>, a: WalkPoint, b: WalkPoint, reach: number, thing: T) {
    const at = (tileUnits: number) => Math.floor(tileUnits / reach) + 512;
    for (let x = at(a.x) - 1; x <= at(b.x) + 1; x++)
      for (let y = at(a.y) - 1; y <= at(b.y) + 1; y++) {
        const list = bins.get(x * 65536 + y);
        if (list) list.push(thing);
        else bins.set(x * 65536 + y, [thing]);
      }
  }
  private filed<T>(bins: Map<number, T[]>, p: WalkPoint, reach: number): readonly T[] | undefined {
    return bins.get((Math.floor(p.x / reach) + 512) * 65536 + Math.floor(p.y / reach) + 512);
  }
  private point(v: number): WalkPoint {
    return { x: this.geo.coords[v * 2]!, y: this.geo.coords[v * 2 + 1]! };
  }

  /** The nearest place on a walk with a clear way there. */
  private footing(p: WalkPoint, clear: (a: WalkPoint, b: WalkPoint) => boolean) {
    const reach: (Footing & { way: number })[] = [];
    for (const [v, line] of this.filed(this.bins, p, this.bin) ?? []) {
      const a = this.point(v),
        b = this.point(v + 1),
        length = Math.hypot(b.x - a.x, b.y - a.y);
      if (!length) continue;
      const along = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length;
      const d = Math.max(0, Math.min(length, along));
      const x = a.x + ((b.x - a.x) * d) / length,
        y = a.y + ((b.y - a.y) * d) / length,
        way = Math.hypot(x - p.x, y - p.y);
      if (way <= this.bin) reach.push({ x, y, line, v, length, d, way });
    }
    return reach.sort((a, b) => a.way - b.way).find((f) => clear(p, f));
  }

  /** The curbs beside a road, in the order they are driven past (`RoadAhead.code`). */
  along(code: number): readonly Landing[] | undefined {
    return this.roads.get(code);
  }

  /** Someone out walking is near enough to these curbs to be called over by a ride. */
  offer(m: Mover, now: number, clear: (a: WalkPoint, b: WalkPoint) => boolean): void {
    for (const landing of this.filed(this.places, m, this.reach) ?? []) {
      const dx = landing.x - m.x,
        dy = landing.y - m.y;
      const walk = Math.hypot(dx, dy) / this.perMeter;
      // Nobody walks far back the way they came.
      if (walk > (dx * m.hx + dy * m.hy < 0 ? HAILING.back : HAILING.walk)) continue;
      if (landing.near !== m && now - landing.seen < HAILING.fresh && landing.walk < walk) continue;
      // Along their own walk until they are beside it, or else straight across.
      if (landing.footing.line !== m.line && !clear(m, landing)) continue;
      landing.near = m;
      landing.walk = walk;
      this.offered = landing.seen = now;
    }
  }

  /** Whether a vehicle has only just come round a corner or bend, its body still swinging. */
  turning(m: Mover): boolean {
    const { coords, starts } = this.geo;
    // The end of the road it came from, which can meet this one anywhere along it.
    const corner =
      m.came === undefined
        ? -1
        : m.came & 1
          ? starts[(m.came >> 1) + 1]! - 1
          : starts[m.came >> 1]!;
    let left = HAILING.turned * this.perMeter - m.d;
    for (let v = m.from; left > 0; v -= m.dir) {
      const x = coords[v * 2]!,
        y = coords[v * 2 + 1]!;
      if (
        corner >= 0 &&
        Math.hypot(coords[corner * 2]! - x, coords[corner * 2 + 1]! - y) < this.perMeter
      )
        return true;
      const before = v - m.dir;
      if (before < starts[m.line]! || before >= starts[m.line + 1]!) return false;
      const dx = x - coords[before * 2]!,
        dy = y - coords[before * 2 + 1]!,
        length = Math.hypot(dx, dy);
      if (m.hx * dx + m.hy * dy < HAILING.straight * length) return true;
      left -= length;
    }
    return false;
  }

  /** Where a walker's own segment comes closest to `p`, if beside it rather than past an end. */
  abeam(m: Mover, p: WalkPoint): WalkPoint | undefined {
    const a = this.point(m.dir === 1 ? m.from : m.from - 1),
      b = this.point(m.dir === 1 ? m.from + 1 : m.from);
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
    return t >= 0 && t <= 1 ? { x: a.x + dx * t, y: a.y + dy * t } : undefined;
  }
}

/** Whether a vehicle has no seat left: a trait it keeps, like its paint. */
export const isFull = (m: Mover): boolean => (m.rank * 7919.317) % 1 < HAILING.full;

/** Who waits, who rides and with whom. Bounded by `HAILING.waiting`, `riders` and `stops`. */
export class Hailing {
  readonly riders = new Map<Mover, Ride>();
  readonly rng: () => number;
  /** When a vehicle last pulled over here, s. */
  private readonly stops = new WeakMap<Mover, number>();
  clock = 0;
  /** When the next party may set off for a curb, s. */
  private next = 0;

  constructor(seed: number) {
    this.rng = random(seed ^ 0x71c2a9e3);
  }

  tick(dt: number): void {
    this.clock += dt;
    for (const ride of this.riders.values()) ride.left -= dt;
  }

  /** Whether another party may set off yet: a busy corner isn't all people leaving it at once. */
  get due(): boolean {
    return this.clock >= this.next;
  }
  set(): void {
    this.next = this.clock + between(this.rng, HAILING.every);
  }

  /** Whether a vehicle has driven on for a while since it last pulled over. */
  rested(m: Mover): boolean {
    return this.clock - (this.stops.get(m) ?? -Infinity) >= HAILING.rest;
  }
  stopped(m: Mover): void {
    this.stops.set(m, this.clock);
  }

  board(m: Mover, carrier: Mover | undefined): void {
    this.riders.set(m, { carrier, left: between(this.rng, HAILING.ride) });
  }
  /** Whether a vehicle can take another party, of those it met on its way. */
  room(m: Mover): boolean {
    let seats: number = HAILING.seats[m.vehicle === 'jeepney' ? 'jeepney' : 'tricycle'];
    if (isFull(m)) return false;
    for (const ride of this.riders.values()) if (ride.carrier === m) seats--;
    return seats > 0;
  }
  /**
   * Who gets off a vehicle next: whoever got on it, or else someone whose own ride has left the
   * area, so that as many people come back as went.
   */
  leaving(m: Mover): Mover | undefined {
    let other: Mover | undefined;
    for (const [rider, ride] of this.riders) {
      if (ride.left > 0) continue;
      if (ride.carrier === m) return rider;
      if (!ride.carrier || ride.left < -HAILING.overdue) other ??= rider;
    }
    return other;
  }
  /** A vehicle that leaves the tile, or a person who does, ends their part of a ride. */
  release(m: Mover): void {
    this.riders.delete(m);
    for (const ride of this.riders.values()) if (ride.carrier === m) ride.carrier = undefined;
  }
}
