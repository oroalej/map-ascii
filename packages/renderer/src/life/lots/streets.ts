/** Who is where on the streets about a parking lot, and who has to stop for a car that turns there. */
import { EXTENT } from '../../raster/tile-space';
import { kinematicsOf } from '../config';
import { stopBefore, type MotionLimit } from '../motion';
import { bodiesOverlap, type Body, type Point } from '../occupancy';
import type { Gatherer, Mover, TileLife, WorldGroundGuard } from '../simulate';
import { VEHICLES, type CraftType } from '../vehicles';
import { bodyOf, type Way } from './lot-state';
import type { Maneuver } from './maneuver';
import type { LotPeople } from './people';
import { poseOn, type Track } from './turns';
import type { Bay, LotCar, LotWorld, Pose } from './types';

/** Metres and seconds. */
const LOOK = {
  /** Between two places of a car on its track that are looked at. */
  step: 0.5,
  /** Room to others, for who is about to turn, and for who is at it already. */
  room: 0.3,
  touch: 0.1,
  /** How long a driver takes to brake. */
  reacts: 0.8,
  /** How far before a turning car the others stop, and how soon they start to brake for it. */
  short: 0.6,
  brakes: 0.8,
  sees: 0.3,
  /** Whoever is slower than this stands, m/s. */
  stands: 0.3,
  /** From how far beyond the end of their own street they look out for one. */
  round: 22,
  /** A street that is left between a turning car and a corner is too short to stop on, m. */
  corner: 8,
  /** Two cars that turn at the same time are nowhere closer than this, looked at this often. */
  apart: 0.4,
  coarse: 1,
} as const;

/**
 * A stretch of a street that one car has to itself for a moment, m along it; `start` to `end` is what
 * of it whoever is not on that street yet stays off.
 */
type Hold = { line: number; from: number; to: number; start: number; end: number };
const reach = VEHICLES.car.length / 2 + 0.2;

export class LotStreets {
  /** Cars that are turning into a bay or out of it. */
  readonly turning = new Set<Maneuver>();
  /** What says whether ground is free, while a step lasts. */
  guard: WorldGroundGuard | undefined;
  private readonly holds = new Map<object, Hold>();
  private readonly scratch: Body[] = [];
  private readonly pose: Pose = { x: 0, y: 0, hx: 0, hy: 0 };
  constructor(
    private readonly life: TileLife,
    private readonly world: LotWorld,
    private readonly people: LotPeople,
  ) {}

  /** Metres along its street, from the start of the line, whichever way it goes. */
  along(m: Mover): number {
    const { life } = this;
    const on = life.travelled(m);
    return m.dir === 1 ? on : life.lineLength(m.line) / life.perMeter - on;
  }

  /** Traffic stops short of this stretch of a street until it is let on again. */
  keepOff(who: object, line: number, a: number, b: number) {
    const { life } = this,
      length = life.lineLength(line) / life.perMeter;
    const from = Math.min(a, b) - reach,
      to = Math.max(a, b) + reach;
    // Near a corner they stop before it: on the bend they would stand in its way.
    const start = from < LOOK.corner ? 0 : from,
      end = to > length - LOOK.corner ? length : to;
    this.holds.set(who, { line, from, to, start, end });
  }
  /** What a car takes up of the street as it turns, from its bay to where it leaves its lane. */
  stretch({ places }: Track, bay: Bay): [from: number, to: number] {
    const { life } = this;
    const on = life.pointAt(bay.line, bay.along);
    const ahead = (places[0]! - bay.x) * on.hx + (places[1]! - bay.y) * on.hy;
    return [bay.along / life.perMeter, (bay.along + ahead) / life.perMeter];
  }
  letOff(who: object) {
    this.holds.delete(who);
  }
  get quiet() {
    return !this.holds.size;
  }

  /** Has whoever comes along stop short of a car that turns; one that is there already drives on. */
  limit(m: Mover, dt: number, brake: number, out: MotionLimit) {
    const { life } = this,
      { perMeter } = life;
    const nose = VEHICLES[m.vehicle!].length / 2;
    const at = this.along(m);
    const plan = m.routing?.plan;
    const rest = m.dir === 1 ? life.lineLength(m.line) / perMeter - at : at;
    const next = rest < LOOK.round && plan?.line === m.line && plan.dir === m.dir && plan.target;
    for (const { line, from, to, start, end } of this.holds.values()) {
      let gap = Infinity;
      if (line === m.line) gap = (m.dir === 1 ? from - at : at - to) - nose;
      if (next && line === next.line) {
        const entry = next.along / perMeter;
        const [on, over] =
          next.dir === 1 ? [start - entry, to - entry] : [entry - end, entry - from];
        if (over > 0) gap = Math.min(gap < 0 ? Infinity : gap, rest + Math.max(0, on) - nose);
      }
      if (gap < 0 || gap === Infinity) continue;
      const room = Math.max(0, gap - LOOK.short) * perMeter;
      out.target = Math.min(out.target, stopBefore(room, 0, brake * LOOK.brakes));
      out.cap = Math.min(out.cap, (gap * perMeter) / dt);
    }
  }

  /** Whether one drives into this stretch before it could stop. */
  private runsInto([a, b]: readonly [number, number], m: Mover): boolean {
    const v = (m.v ?? m.speed) / this.life.perMeter;
    if (v < LOOK.stands || m.offRoad || this.life.scenes.hidden(m)) return false;
    const { length } = VEHICLES[m.vehicle!];
    const at = this.along(m);
    const gap = (m.dir === 1 ? Math.min(a, b) - at : at - Math.max(a, b)) - reach - length / 2;
    const { brake } = kinematicsOf(m.vehicle);
    const stops = (v * v) / (2 * LOOK.brakes * brake) + v * LOOK.sees;
    return gap < stops && gap > -length - 2 * reach - Math.abs(b - a);
  }

  /** Vehicles behind one on its street, within so many metres. */
  behind(m: Mover, within: number): number {
    const at = this.along(m);
    let count = 0;
    for (const other of this.life.movers) {
      if (other.line !== m.line || other.dir !== m.dir || !other.vehicle || other === m) continue;
      const back = (at - this.along(other)) * m.dir;
      if (back > 0 && back < within) count++;
    }
    return count;
  }

  /**
   * Everyone within `reach` m of a place, as bodies in metres of the tile; who drives, as long as they
   * need to stop if they are to be given `time`.
   */
  private about(
    at: Point,
    reach: number,
    time: boolean,
    skip: (m: Mover | Gatherer, life: TileLife) => boolean,
  ): Body[] {
    const out: Body[] = [];
    const { life } = this,
      { tile, perMeter } = life;
    for (const other of this.world.tiles()) {
      if (other.tile.z !== tile.z) continue;
      const dx = (other.tile.x - tile.x) * EXTENT,
        dy = (other.tile.y - tile.y) * EXTENT;
      const x = at.x * perMeter - dx,
        y = at.y * perMeter - dy,
        r = reach * perMeter;
      if (x < -r || y < -r || x > EXTENT + r || y > EXTENT + r) continue;
      const add = (m: Mover | Gatherer) => {
        if (Math.abs(m.x - x) > r || Math.abs(m.y - y) > r || skip(m, other)) return;
        if ('kind' in m && other.scenes.hidden(m)) return;
        for (const body of other.groundBodies(m, 0, this.scratch)) {
          const found = { ...body, x: body.x + dx / perMeter, y: body.y + dy / perMeter };
          if (time && 'kind' in m && m.vehicle && !m.offRoad) {
            const v = (m.v ?? m.speed) / perMeter;
            const more = (v * v) / (2 * kinematicsOf(m.vehicle).brake) + v * LOOK.reacts;
            found.x += (found.hx * more) / 2;
            found.y += (found.hy * more) / 2;
            found.length += more;
          }
          out.push(found);
        }
      };
      for (const m of other.movers) add(m);
      for (const g of other.gatherers) add(g);
    }
    return out;
  }

  /** Whether nobody is in the way of a car on its track, or will be before it is through. */
  clear(who: Mover | LotCar, track: Track, back: boolean, out: boolean, bay: Bay, way: Way) {
    const { life } = this,
      { perMeter } = life;
    if (this.turning.size) {
      const own = groundOf(track, back, out, who.vehicle!, perMeter);
      for (const other of this.turning)
        if (own.some((body) => other.ground.some((on) => bodiesOverlap(body, on, LOOK.apart))))
          return false;
    }
    const from = 'kind' in who ? this.along(who) : 0;
    // Those who follow a car that turns in nose first stop behind it.
    const follows = (m: Mover) =>
      !out && !back && m.dir === way.dir && (this.along(m) - from) * way.dir < 0;
    const stretch = this.stretch(track, bay);
    for (const m of life.movers)
      if (m !== who && m.vehicle && m.line === bay.line && !follows(m) && this.runsInto(stretch, m))
        return false;
    const middle = poseOn(track, track.length / 2, back, this.pose);
    const at = { x: middle.x / perMeter, y: middle.y / perMeter };
    const others = this.about(at, 34, true, (m) => {
      return m === who || ('kind' in m && m.line === bay.line && follows(m));
    });
    if (!others.length) return true;
    for (let on = 0; on <= track.length; on += LOOK.step) {
      const body = bodyOf(poseOn(track, on, back, this.pose), who.vehicle!, perMeter);
      if (others.some((other) => bodiesOverlap(body, other, LOOK.room))) return false;
    }
    return true;
  }

  /** Whether anybody is on a stretch of its track right now that isn't at its bumper already. */
  meets(
    m: Mover,
    track: Track,
    back: boolean,
    from: number,
    to: number,
    touch: number = LOOK.touch,
  ): boolean {
    const { life, people } = this,
      { perMeter } = life;
    const now = poseOn(track, from, back, this.pose);
    const body = bodyOf(now, m.vehicle!, perMeter);
    const others = this.about(body, 9, false, (other) => other === m).filter(
      (other) => !bodiesOverlap(body, other, touch),
    );
    const way = Math.max(0, Math.min(track.length, to)) - from;
    const steps = Math.ceil(Math.abs(way) / LOOK.step);
    for (let i = 1; i <= steps; i++) {
      const pose = poseOn(track, from + (way * i) / steps, back, this.pose);
      if (people.inTheWay(life, pose, m.vehicle!)) return true;
      const next = bodyOf(pose, m.vehicle!, perMeter);
      if (others.some((other) => bodiesOverlap(next, other, touch))) return true;
    }
    return false;
  }

  /** Whether the ground is free where a car wants to stand. */
  stands(m: Mover, pose: Pose): boolean {
    const trial: Mover = { ...m, offRoad: pose };
    return !this.guard || this.guard(this.life, trial, trial, undefined, false, m);
  }
}

/** The ground a car needs from one end of its track to the other. */
export function groundOf(
  track: Track,
  back: boolean,
  out: boolean,
  vehicle: CraftType,
  perMeter: number,
): readonly Body[] {
  const steps = Math.ceil(track.length / LOOK.coarse);
  const ground = Array.from({ length: steps + 1 }, (_, i) => {
    const pose = poseOn(track, (i / steps) * track.length, back, { x: 0, y: 0, hx: 0, hy: 0 });
    return bodyOf(pose, vehicle, perMeter);
  });
  // One that leaves drives on from there.
  const [lane] = ground;
  if (out)
    ground.push({
      ...lane!,
      x: lane!.x + lane!.hx * lane!.length,
      y: lane!.y + lane!.hy * lane!.length,
    });
  return ground;
}
