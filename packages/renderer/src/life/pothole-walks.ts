/**
 * Whoever happens to be beside a pothole full of water (SPEC.md §4 "Potholes"). Most streets have no
 * mapped walk along them, so nobody would ever be there: now and then a neighbor comes out of a
 * house, stands at the curb by it to wait for a ride, or goes along the street past it and back.
 * How they get about is up to outings.ts, and what the water does to them to soaked.ts.
 */
import type { Point } from './occupancy';
import type { Call, OutingState, Outings } from './outings';
import type { Hole } from './potholes';
import { HOLE_LANES, minds } from './pothole-lanes';
import type { LngLatBounds } from './procession';
import { hashString, sample } from './random';
import type { TileLife } from './simulate';
import { tileToLngLat } from '../raster/tile-space';

export const PASSERS = {
  /** From this zoom on, where people show and can be told apart. */
  near: 18,
  /** So many at a time, and so long from one to the next, s. */
  most: 5,
  every: [2, 5],
  /** The hours they are about in, minutes past midnight. */
  hours: [5.5 * 60, 21.5 * 60],
  /** A hole at least so full, 0-1; and how long nobody else is sent there, s. */
  full: 0.4,
  again: 40,
  /** How far from the edge of the street they stand or walk, m. */
  beside: 0.8,
  /** How many of them wait at the curb, 0-1, and how long, s; the others go past, so many m each way. */
  waits: 0.6,
  stands: [50, 110],
  strolls: [7, 15],
  /** How long those stay at the end of their way, s, and how fast people go, m/s. */
  rests: [3, 9],
  pace: [1, 1.4],
  /** From how far off somebody who drives there counts, m: they need time to come out, too. */
  comes: [15, 220],
  /** A house so far from there is near enough, m. */
  reach: 32,
} as const;

const TAGS = { every: 901, waits: 902, long: 903, far: 904, pace: 905, which: 906 } as const;
const between = ([least, most]: readonly [number, number], share: number) =>
  least + (most - least) * share;

export type PasserWorld = {
  readonly outings: Pick<Outings, 'send' | 'recall' | 'callOut'>;
  owns(life: TileLife, at: Point): boolean;
};
type Passer = { hole: string; how: OutingState };
type Asked = { life: TileLife; hole: Hole; call: Call };

export class PotholeWalks {
  private passers: Passer[] = [];
  private asked: Asked | undefined;
  private wait = 0;
  private serial = 0;
  private time = 0;
  /** Until when nobody comes to a hole: for good where nobody lives by it. */
  private readonly rests = new Map<string, number>();

  constructor(private readonly world: PasserWorld) {}

  step(
    dt: number,
    minutes: number | undefined,
    bounds: LngLatBounds,
    held: Iterable<readonly [TileLife, readonly Hole[]]>,
  ) {
    this.time += dt;
    this.passers = this.passers.filter(({ how }) => how.state !== 'over' && how.state !== 'lost');
    if (this.asked) return this.answer(this.asked);
    const [from, to] = PASSERS.hours;
    if ((this.wait -= dt) > 0 || minutes === undefined || minutes < from || minutes > to) return;
    const seed = ++this.serial;
    this.wait = between(PASSERS.every, sample(seed, 0, TAGS.every));
    if (this.passers.length >= PASSERS.most) return;
    const next = this.pick(bounds, held, seed);
    if (!next) return;
    const [life, hole] = next;
    this.asked = {
      ...{ life, hole },
      call: this.world.outings.callOut(life, beside(life, hole, 0), PASSERS.reach),
    };
  }

  /**
   * The hole that somebody comes to next: one in view, and above all one that somebody is about to
   * drive through.
   */
  private pick(
    [west, south, east, north]: LngLatBounds,
    held: Iterable<readonly [TileLife, readonly Hole[]]>,
    seed: number,
  ) {
    let best: readonly [TileLife, Hole] | undefined,
      most = 0;
    for (const [life, holes] of held)
      for (const hole of holes) {
        if (hole.shut || hole.level < PASSERS.full || !this.world.owns(life, hole)) continue;
        if ((this.rests.get(hole.id) ?? 0) > this.time) continue;
        if (this.passers.some((one) => one.hole === hole.id)) continue;
        const [lng, lat] = tileToLngLat(life.tile, hole);
        if (lng < west || lng > east || lat < south || lat > north) continue;
        const worth = (0.1 + comers(life, hole)) * (0.2 + sample(hole.seed, seed, TAGS.which));
        if (worth > most) [best, most] = [[life, hole], worth];
      }
    return best;
  }

  /** Somebody comes out, once it is known who could. */
  private answer({ life, hole, call }: Asked) {
    const { doors, at } = call;
    if (!doors) return;
    this.asked = undefined;
    this.rests.set(hole.id, doors.length ? this.time + PASSERS.again : Infinity);
    const serial = ++this.serial;
    const own = (tag: number) => sample(hole.seed, serial, tag);
    // Not always the same house.
    const from = doors[Math.floor(own(TAGS.which) * Math.min(4, doors.length))];
    if (!from) return;
    const pace = between(PASSERS.pace, own(TAGS.pace));
    const far = between(PASSERS.strolls, own(TAGS.far));
    const ends = [-far, far]
      .map((along) => beside(life, hole, along))
      .sort((a, b) => dist(a, from) - dist(b, from));
    const strolls = own(TAGS.waits) >= PASSERS.waits && ends.every((end) => call.leadsTo?.(end));
    const { perMeter } = life;
    const street = { x: hole.x / perMeter, y: hole.y / perMeter };
    const how = this.world.outings.send({
      ...{ life, from, pace, who: 'neighbor', looks: [{}] },
      idles: true,
      seed: hashString(`${hole.id}/passer/${serial}`) >>> 0,
      stops: strolls
        ? [
            { to: ends[0]!, pace, stay: 0 },
            { to: ends[1]!, pace, stay: between(PASSERS.rests, own(TAGS.long)) },
          ]
        : [{ to: at, facing: street, pace, stay: between(PASSERS.stands, own(TAGS.long)) }],
    });
    if (how.state !== 'lost') this.passers.push({ hole: hole.id, how });
  }

  clear() {
    for (const { how } of this.passers) this.world.outings.recall(how);
    this.passers = [];
    this.asked = undefined;
    this.rests.clear();
    this.wait = 0;
  }
}

/** How many are on their way to a hole and don't mind it, so that they will drive right through. */
function comers({ movers, perMeter }: TileLife, hole: Hole): number {
  const [near, far] = PASSERS.comes;
  let many = 0;
  for (const m of movers) {
    if (!m.vehicle || m.line !== hole.line || m.dir !== hole.side) continue;
    if (hole.depth >= HOLE_LANES.minds && minds(m)) continue;
    const left = ((hole.x - m.x) * hole.hx + (hole.y - m.y) * hole.hy) / perMeter;
    if (left > near && left < far) many++;
  }
  return many;
}
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** A place at the curb on the hole's side of the street, so many m further along it; m in the tile. */
function beside({ perMeter }: TileLife, hole: Hole, along: number): Point {
  const { x, y, hx, hy, across, section } = hole;
  const out = section.width / 2 - (across[0] + across[1]) / 2 + PASSERS.beside;
  return { x: x / perMeter + hx * along - hy * out, y: y / perMeter + hy * along + hx * out };
}
