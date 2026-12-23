import { TRANSIT_BITS } from '@atlas/shared';
import { DEFAULT_ROAD_WIDTH_M, HAILING, usableLines } from './config';
import type { LifeGeometry, LifeLine } from './geometry';
import type { WalkPoint } from './navigation';
import { between, hashString, random } from './random';
import type { Mover } from './simulate';

/**
 * Waving down a ride anywhere along a road, and getting off anywhere (config.ts `HAILING`).
 * `LocalScenes` moves the walkers and vehicles; this keeps who is aboard, where rides come by,
 * and the lookups for a legal curb. Everything draws from a stream of its own.
 */

/** Craft people wave down; buses keep to their stops. */
export const HAILABLE = TRANSIT_BITS.jeepney | TRANSIT_BITS.tricycle;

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
/** A place on a walking line, as a walker's own cursor holds it. */
export type Footing = Pick<Mover, 'x' | 'y' | 'line' | 'from' | 'dir' | 'd'>;
export type Ride = {
  /** Who they left with, while that vehicle is still about. */
  carrier?: Mover;
  /** Seconds until they want to get off; negative once they do. */
  left: number;
};
type Nearest = { line: number; v: number; t: number; x: number; y: number; distance: number };

const ROADS = usableLines.vehicle;
const WALKS = usableLines.person;

/** Finds curbs and sidewalks. Keeps only each line's bounds, made when first asked for. */
export class Curbs {
  private bounds?: Float32Array;

  constructor(
    private readonly geo: LifeGeometry,
    private readonly perMeter: number,
  ) {}

  private lineBounds(): Float32Array {
    if (this.bounds) return this.bounds;
    const { coords, starts, kinds } = this.geo;
    const bounds = new Float32Array(kinds.length * 4);
    for (let line = 0; line < kinds.length; line++) {
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (let v = starts[line]!; v < starts[line + 1]!; v++) {
        x0 = Math.min(x0, coords[v * 2]!);
        y0 = Math.min(y0, coords[v * 2 + 1]!);
        x1 = Math.max(x1, coords[v * 2]!);
        y1 = Math.max(y1, coords[v * 2 + 1]!);
      }
      bounds.set([x0, y0, x1, y1], line * 4);
    }
    return (this.bounds = bounds);
  }

  /** The closest point on a line of `kinds` within `reach` tile units; a road's from its edge. */
  private nearest(p: WalkPoint, reach: number, kinds: readonly LifeLine[], road = false) {
    const { coords, starts, widths } = this.geo;
    const bounds = this.lineBounds();
    let found: Nearest | undefined;
    for (let line = 0; line < this.geo.kinds.length; line++) {
      if (!kinds.includes(this.geo.kinds[line]! as LifeLine)) continue;
      const half = road ? ((widths[line] || DEFAULT_ROAD_WIDTH_M) / 2) * this.perMeter : 0;
      const most = reach + half;
      if (
        p.x < bounds[line * 4]! - most ||
        p.y < bounds[line * 4 + 1]! - most ||
        p.x > bounds[line * 4 + 2]! + most ||
        p.y > bounds[line * 4 + 3]! + most
      )
        continue;
      for (let v = starts[line]!; v < starts[line + 1]! - 1; v++) {
        const ax = coords[v * 2]!,
          ay = coords[v * 2 + 1]!,
          dx = coords[v * 2 + 2]! - ax,
          dy = coords[v * 2 + 3]! - ay,
          length = dx * dx + dy * dy;
        if (!length) continue;
        const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / length));
        const x = ax + dx * t,
          y = ay + dy * t,
          distance = Math.hypot(p.x - x, p.y - y) - half;
        if (distance <= reach && (!found || distance < found.distance))
          found = { line, v, t, x, y, distance };
      }
    }
    return found;
  }

  private segment(v: number) {
    const { coords } = this.geo;
    const dx = coords[v * 2 + 2]! - coords[v * 2]!,
      dy = coords[v * 2 + 3]! - coords[v * 2 + 1]!;
    return { dx, dy, length: Math.hypot(dx, dy) };
  }

  /** The distance of a vertex along its line, tile units. */
  private along(line: number, vertex: number): number {
    let along = 0;
    for (let v = this.geo.starts[line]!; v < vertex; v++) along += this.segment(v).length;
    return along;
  }

  /** The curb `clearance` m off a road's edge, `along` it, on the side its `direction` keeps to. */
  private curb(
    line: number,
    direction: 1 | -1,
    along: number,
    clearance: number,
  ): CurbSpot | undefined {
    if (along < 0) return;
    let left = along;
    const roadWidth = this.geo.widths[line] || DEFAULT_ROAD_WIDTH_M;
    const roadGap = roadWidth / 2 + clearance;
    for (let v = this.geo.starts[line]!; v < this.geo.starts[line + 1]! - 1; v++) {
      const { dx, dy, length } = this.segment(v);
      if (!length || left > length) {
        left -= length;
        continue;
      }
      const hx = (dx / length) * direction,
        hy = (dy / length) * direction;
      return {
        x: this.geo.coords[v * 2]! + (dx / length) * left - hy * roadGap * this.perMeter,
        y: this.geo.coords[v * 2 + 1]! + (dy / length) * left + hx * roadGap * this.perMeter,
        hx,
        hy,
        road: line,
        direction,
        roadWidth,
        roadGap,
        along,
      };
    }
  }

  /** The curb a walker could step to from beside a road, `lead` m on the way they walk. */
  beside(m: Mover, clearance: number, lead: number): CurbSpot | undefined {
    const road = this.nearest(m, HAILING.reach * this.perMeter, ROADS, true);
    if (!road || (this.geo.widths[road.line] || DEFAULT_ROAD_WIDTH_M) < HAILING.minWidth) return;
    const { dx, dy, length } = this.segment(road.v);
    const direction = dx * (m.y - road.y) - dy * (m.x - road.x) >= 0 ? 1 : -1;
    const oneway = this.geo.oneway?.[road.line];
    if (oneway && oneway !== direction) return;
    const on = ((m.hx * dx + m.hy * dy) / length) * lead * this.perMeter;
    return this.curb(
      road.line,
      direction,
      this.along(road.line, road.v) + road.t * length + on,
      clearance,
    );
  }

  /** The curb `metres` on along the road a vehicle drives. */
  ahead(m: Mover, metres: number, clearance: number): CurbSpot | undefined {
    if ((this.geo.widths[m.line] || DEFAULT_ROAD_WIDTH_M) < HAILING.minWidth) return;
    return this.curb(
      m.line,
      m.dir,
      this.along(m.line, m.from) + m.dir * (m.d + metres * this.perMeter),
      clearance,
    );
  }

  /** The nearest place on a walking line to `p`, facing whichever way `u` (0–1) picks. */
  footing(p: WalkPoint, u: number): Footing | undefined {
    const walk = this.nearest(p, HAILING.footing * this.perMeter, WALKS);
    if (!walk) return;
    const { length } = this.segment(walk.v);
    const dir = u < 0.5 ? 1 : -1;
    return {
      x: walk.x,
      y: walk.y,
      line: walk.line,
      from: dir === 1 ? walk.v : walk.v + 1,
      dir,
      d: (dir === 1 ? walk.t : 1 - walk.t) * length,
    };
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
    const v = m.dir === 1 ? m.from : m.from - 1;
    const { dx, dy, length } = this.segment(v);
    const ax = this.geo.coords[v * 2]!,
      ay = this.geo.coords[v * 2 + 1]!;
    const t = ((p.x - ax) * dx + (p.y - ay) * dy) / length ** 2;
    return t >= 0 && t <= 1 ? { x: ax + dx * t, y: ay + dy * t } : undefined;
  }
}

/** Whether a vehicle has no seat left: a trait it keeps, like its paint. */
export const isFull = (m: Mover): boolean => (m.rank * 7919.317) % 1 < HAILING.full;

/** Who waits, who rides and with whom. Bounded by `HAILING.waiting`, `riders` and `stops`. */
export class Hailing {
  readonly riders = new Map<Mover, Ride>();
  readonly rng: () => number;
  /** When a ride last came by each directed road (`line * 2`, plus 1 going forward), s. */
  private readonly routes = new Map<number, number>();
  /** When a vehicle last pulled over here, s. */
  private readonly stops = new WeakMap<Mover, number>();
  private clock = 0;

  constructor(seed: number) {
    this.rng = random(seed ^ 0x71c2a9e3);
  }

  tick(dt: number): void {
    this.clock += dt;
    for (const ride of this.riders.values()) ride.left -= dt;
  }

  /** Whether someone out walking wants a ride just now; not everyone's mind changes at once. */
  wants(m: Mover): boolean {
    if (this.rng() >= HAILING.chance) return false;
    const window = Math.floor(this.clock / HAILING.window + m.rank);
    return random(hashString(`ride/${m.rank}/${window}`))() < HAILING.share;
  }

  /** People learn which roads rides come along by seeing them pass. */
  passes(m: Mover): void {
    this.routes.set(m.line * 2 + (m.dir === 1 ? 1 : 0), this.clock);
  }
  served(spot: CurbSpot): boolean {
    const at = this.routes.get(spot.road * 2 + (spot.direction === 1 ? 1 : 0));
    return at !== undefined && this.clock - at < HAILING.route;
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
  /** One party at a time keeps a small vehicle from filling up with everyone it meets. */
  carries(m: Mover): boolean {
    for (const ride of this.riders.values()) if (ride.carrier === m) return true;
    return false;
  }
  /**
   * Who gets off a vehicle next: whoever got on it, or else someone whose own ride has left the
   * area, so that as many people come back as went.
   */
  due(m: Mover): Mover | undefined {
    let other: Mover | undefined;
    for (const [rider, ride] of this.riders) {
      if (ride.left > 0) {
        if (ride.carrier === m) return;
        continue;
      }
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
