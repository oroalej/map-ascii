/**
 * How drivers take the speed humps of a tile (hump-sites.ts): each slows down before one, rolls over
 * it at its own pace, axle after axle, and speeds up again behind it, so a queue does so one by one.
 */
import { ROAD_DESIGN } from '../raster/road-records';
import { kinematicsOf } from './config';
import { isUrgent } from './emergency';
import { HUMP_STRIDE } from './hump-sites';
import { approach } from './motion';
import type { Asked } from './overtaking-moods';
import { sample } from './random';
import type { Mover, TileLife } from './simulate';
import { VEHICLES, type CraftType } from './vehicles';

export const HUMP_DRIVE = {
  /** How fast they go over, m/s: whoever sits low or carries much takes the most care. */
  pace: {
    bicycle: [2.6, 3.8],
    motorcycle: [2.8, 4.4],
    tricycle: [1.8, 2.8],
    pedicab: [1.2, 1.9],
    jeepney: [1.7, 2.7],
    bus: [1.4, 2.1],
    truck: [1.4, 2.2],
    default: [2, 3.4],
  } as Partial<Record<CraftType | 'default', readonly [number, number]>>,
  /** So many hardly brake for one, and go over so much faster. */
  rough: { share: 0.07, faster: 1.9 },
  /** Whoever has a siren on, m/s. */
  urgent: 5,
  /** They brake for one with this share of what they comfortably could: they see it from afar. */
  brake: 0.6,
  /** From a vehicle's middle to its axles, of its length. */
  axle: 0.32,
  /** Whoever passes another is back so far before one, m, where they begin to brake for it. */
  before: 18,
  /** They look so far into the next street for one, m. */
  ahead: 30,
  /** How often whoever goes over too fast shows that it shook them. */
  shaken: 0.7,
  /** How many of the others say that there is one, and how far before it, m. */
  tells: { share: 0.08, from: 9 },
} as const;

const TAG = 761;
const HALF = ROAD_DESIGN.hump / 2;

export class Humps {
  /** How far along each line they are from its first point, m, in order. */
  private readonly lines = new Map<number, number[]>();
  /** The one each driver came to last, and what they show of it. */
  private readonly met = new WeakMap<Mover, number>();
  private asked: Asked[] = [];
  constructor(private readonly life: TileLife) {
    const { humps = [] } = life.geo,
      pm = life.perMeter;
    for (let i = 0; i < humps.length; i += HUMP_STRIDE) {
      const line = humps[i + 5]!,
        along = humps[i + 6]! / pm;
      const known = this.lines.get(line);
      if (known) known.push(along);
      else this.lines.set(line, [along]);
    }
    for (const list of this.lines.values()) list.sort((a, b) => a - b);
  }

  /** How far a line's humps are from where someone enters it, m. */
  private *on(line: number, dir: 1 | -1): Iterable<number> {
    const list = this.lines.get(line);
    if (!list) return;
    const length = this.life.lineLength(line) / this.life.perMeter;
    for (const along of list) yield dir === 1 ? along : length - along;
  }

  /** How fast a driver goes over one, m/s. */
  over(m: Mover): number {
    if (isUrgent(m)) return HUMP_DRIVE.urgent;
    const { pace, rough } = HUMP_DRIVE;
    const [low, high] = pace[m.vehicle!] ?? pace.default!;
    // By its rank, which it keeps from tile to tile.
    const own = (salt: number) => {
      const value = m.rank * salt + 0.5;
      return value - Math.floor(value);
    };
    return (
      (low + (high - low) * own(TAG * 5.317)) * (own(TAG * 8.713) < rough.share ? rough.faster : 1)
    );
  }
  /** Whether it goes over so fast that whoever is in it feels it. */
  rough(m: Mover): boolean {
    const [, high] = HUMP_DRIVE.pace[m.vehicle!] ?? HUMP_DRIVE.pace.default!;
    return !isUrgent(m) && this.over(m) > high;
  }

  /** How fast a driver goes with the humps ahead, tile units a second: at most `pace`. */
  target(m: Mover, pace: number): number {
    if (!this.lines.size || m.kind !== 'vehicle' || !m.vehicle || m.train) return pace;
    const { life } = this,
      pm = life.perMeter;
    const code = m.routing?.plan?.exit ?? m.next,
      next = code !== undefined && code >= 0 && this.lines.has(code >> 1) ? code : undefined;
    if (!this.lines.has(m.line) && next === undefined) return pace;
    const at = life.travelled(m),
      axle = VEHICLES[m.vehicle].length * HUMP_DRIVE.axle;
    let target = pace,
      over: number | undefined;
    const meet = (room: number) => {
      // Behind it once the rear wheels are down.
      if (room < -axle - HALF * 0.6) return;
      over ??= this.over(m) * pm;
      const gap = Math.max(0, room - axle - HALF * 0.8) * pm;
      const brake = kinematicsOf(m.vehicle).brake * HUMP_DRIVE.brake * pm;
      target = Math.min(target, approach(gap, over, brake));
    };
    for (const along of this.on(m.line, m.dir)) {
      meet(along - at);
      this.meets(m, along, along - at, axle);
    }
    if (next !== undefined) {
      const left = life.lineLength(m.line) / pm - at;
      if (left < HUMP_DRIVE.ahead)
        for (const along of this.on(next >> 1, next & 1 ? -1 : 1)) meet(left + along);
    }
    return target;
  }

  /** Someone is so far from one, m: they are shaken as its front wheels come down, or saw it before. */
  private meets(m: Mover, along: number, room: number, axle: number) {
    const { shaken, tells } = HUMP_DRIVE;
    if (room <= -axle || room >= axle + tells.from || this.met.get(m) === along) return;
    const rough = this.rough(m);
    if (rough !== room < axle) return;
    this.met.set(m, along);
    const own = sample(Math.floor(m.rank * 2 ** 32), Math.round(along), TAG);
    if (own < (rough ? shaken : tells.share) && !isUrgent(m))
      this.asked.push({ owner: m, mood: rough ? 'bumped' : 'slowly', after: 0.2 });
  }
  /** What to show of the last step. */
  drain(): readonly Asked[] {
    const { asked } = this;
    if (asked.length) this.asked = [];
    return asked;
  }

  /** How much road there is for a pass before the next one, m: none on it. */
  room(m: Mover): number {
    const at = this.life.travelled(m),
      half = VEHICLES[m.vehicle!].length / 2;
    let room = Infinity;
    for (const along of this.on(m.line, m.dir))
      if (along - at > -half - HALF)
        room = Math.min(room, Math.max(0, along - at - HALF - HUMP_DRIVE.before));
    return room;
  }

  /** How high the front and the rear wheels are on one now, 0-1; nothing if none are. */
  under(m: Mover): readonly [number, number] | undefined {
    if (m.kind !== 'vehicle' || !m.vehicle || m.offRoad || !this.lines.has(m.line)) return;
    const at = this.life.travelled(m),
      axle = VEHICLES[m.vehicle].length * HUMP_DRIVE.axle;
    for (const along of this.on(m.line, m.dir)) {
      const [front, rear] = [height(at + axle - along), height(at - axle - along)];
      if (front || rear) return [front, rear];
    }
    return;
  }
}

/** A hump's height so far from its middle, m, of its full one. */
const height = (off: number) =>
  Math.abs(off) >= HALF ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * off) / HALF);
