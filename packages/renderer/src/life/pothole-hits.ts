/**
 * Wheels that go through a pothole (potholes.ts): a full one splashes whoever walks beside it
 * (soaked.ts), and a dry one shakes the driver. Whoever goes slowly only ripples it, and whoever
 * steers round it has no wheel in it.
 */
import { TILE_EXTENT as EXTENT } from '@atlas/shared';
import { frameBetween } from './frames';
import type { Point } from './occupancy';
import { PotholeMoods } from './pothole-moods';
import type { Hole, HoleHit } from './potholes';
import type { Gatherer, Mover, Stall, TileLife } from './simulate';
import type { Soaked } from './soaked';
import { VEHICLES, type CraftType } from './vehicles';

export const HITS = {
  /** From this fast on the water flies, and the driver feels it, m/s. */
  from: 4,
  /** A hole at least so full splashes, 0-1. Out of any other only stones fly. */
  wet: 0.3,
  /** How far the water goes beyond the hole's edge to each side, m: so far, and more for each m/s, up to a limit. */
  reach: { least: 1.2, perSpeed: 0.15, most: 3 },
  /** How much of that is left where the hole is only just full enough. */
  shallow: 0.6,
  /** How much of what is in it a wheel throws out, at the lowest speed and from `fast` m/s on. */
  throws: [0.05, 0.14],
  fast: 10,
  /** The same hole is hit again only after this long, s, so that each splash can be seen. */
  again: 0.5,
  /** Where the wheels are: of the length, from the middle to the front axle; of the width, to each side. */
  axle: 0.3,
  track: 0.42,
  /** How much a wheel reaches beyond its middle, m. */
  tire: 0.08,
} as const;

/** Those whose wheels run elsewhere: in one track, or as a motorcycle with a sidecar on its right. */
const TRACKS: Partial<Record<CraftType, readonly number[]>> = {
  motorcycle: [0],
  tricycle: [-0.2, HITS.track],
};
const BOTH = [-HITS.track, HITS.track] as const;
/** A thin wheel throws less far. */
const THROWS: Partial<Record<CraftType, number>> = { motorcycle: 0.7, tricycle: 0.8 };
/** They go too slowly, or on nothing that splashes. */
const LIGHT: ReadonlySet<CraftType> = new Set([
  'bicycle',
  'pedicab',
  'cart',
  'carabao',
  'hand-tractor',
]);

/** Half a side of the squares that holes are looked up in, and how far one can be from who hits it, m. */
const SQUARE = 24;
/** Half the longest vehicle, its lane's way from the middle of the street, and a step. */
const NEAR = 12;
/** Further along the street than a hole and two steps of the fastest, m. */
const STEP = 5;

/** What it needs of the world (life/simulate.ts `LifeWorld`). */
export type HitWorld = {
  /** Its own clock, s, which `hurry` goes by, and that of the bubbles. */
  clock(): number;
  emojiClock(): number;
  tiles(): Iterable<TileLife>;
  /** Whether they are there to be seen, and nobody has a hand on them. */
  free(life: TileLife, owner: Mover | Gatherer | Stall): boolean;
  /** Has somebody who is out for a while stand for a moment, and then go home (`Outings.startle`). */
  startle(person: Gatherer, seconds: number, leaves: boolean): void;
  /** Whom a splash has got, for as long as it shows. */
  readonly soaked: Soaked;
};

type Squares = ReadonlyMap<number, readonly Hole[]>;
type Near = readonly [TileLife, readonly Hole[]];
type Was = { life: TileLife; x: number; y: number; hx: number; hy: number; clock: number };

const keyAt = (col: number, row: number) => col * 4096 + row;

export class PotholeHits {
  private readonly squares = new WeakMap<readonly Hole[], Squares>();
  /** Where each vehicle near a hole was a step ago. */
  private readonly were = new WeakMap<Mover, Was>();
  private readonly moods = new PotholeMoods();

  constructor(private readonly world: HitWorld) {}

  step(dt: number, tiles: Iterable<Near>) {
    const { world } = this;
    const rough: { life: TileLife; squares: Squares }[] = [];
    for (const [life, holes] of tiles)
      if (holes.length) rough.push({ life, squares: this.squaresOf(life, holes) });
    const found: Near[] = [];
    for (const source of rough.length ? world.tiles() : []) {
      const [least, most] = [NEAR * source.perMeter, EXTENT - NEAR * source.perMeter];
      // Most of a tile's traffic is nowhere near the next one.
      const own = rough.filter(({ life }) => life === source || life.tile.z !== source.tile.z);
      for (const m of source.movers) {
        const { x, y, vehicle } = m;
        if (m.kind !== 'vehicle' || !vehicle || m.train || LIGHT.has(vehicle)) continue;
        const inside = x > least && y > least && x < most && y < most;
        found.length = 0;
        for (const { life, squares } of inside ? own : rough) {
          const at = inFrame(source, life, m);
          const near = squares.get(squareAt(life, at));
          if (!near) continue;
          const reach = (VEHICLES[vehicle].length / 2 + STEP) * life.perMeter;
          for (const hole of near)
            if (alongOf(hole, at) < reach) {
              found.push([life, near]);
              break;
            }
        }
        if (found.length) this.over(source, m, vehicle, found, dt);
      }
    }
    world.soaked.step(world);
  }

  clear() {
    this.world.soaked.clear();
  }

  /** Whether one of its front wheels has just come into one of these: the first of them, once. */
  private over(source: TileLife, m: Mover, vehicle: CraftType, found: readonly Near[], dt: number) {
    const { world, were } = this;
    const clock = world.clock();
    const { x, y, hx, hy } = source.pose(m);
    const was = were.get(m);
    were.set(m, { life: source, x, y, hx, hy, clock });
    const speed = (m.v ?? m.speed) / source.perMeter;
    // Whoever comes in sight of a hole now isn't in it yet.
    if (!was || was.clock < clock - 1.5 * dt || speed < HITS.from) return;
    const { length, width } = VEHICLES[vehicle];
    for (const [life, holes] of found) {
      const now = inFrame(source, life, { x, y }),
        then = inFrame(was.life, life, was);
      const { perMeter } = life;
      for (const hole of holes) {
        if (hole.shut) continue;
        const [dx, dy] = [(now.x - hole.x) / perMeter, (now.y - hole.y) / perMeter];
        if (Math.abs(dx * hole.hx + dy * hole.hy) > length / 2 + hole.length + 2) continue;
        if (Math.abs(dy * hole.hx - dx * hole.hy) > (width + hole.width) / 2 + 0.5) continue;
        for (const track of TRACKS[vehicle] ?? BOTH) {
          const wheel = [length * HITS.axle, width * track] as const;
          const entered = enters(
            spotOf(hole, perMeter, then, was, wheel),
            spotOf(hole, perMeter, now, { hx, hy }, wheel),
          );
          if (entered === undefined) continue;
          const at = clock - dt * (1 - entered);
          if (hole.hit && at - hole.hit.at < HITS.again) continue;
          if (!world.free(source, m)) return;
          const way = hx * hole.hx + hy * hole.hy < 0 ? -1 : 1;
          const aside = (dy * hole.hx - dx * hole.hy) * way;
          const sides = [width / 2 - aside, width / 2 + aside].map((side) => Math.max(0, side));
          const hit = {
            at,
            speed,
            way,
            full: hole.level,
            sides: sides as [number, number],
          } as const;
          this.hit(life, hole, hit, source, m, vehicle);
          return;
        }
      }
    }
  }

  private hit(
    life: TileLife,
    hole: Hole,
    hit: Omit<HoleHit, 'reach'>,
    source: TileLife,
    m: Mover,
    vehicle: CraftType,
  ) {
    const { world, moods } = this;
    const clock = world.emojiClock();
    if (hit.full < HITS.wet) {
      hole.hit = { ...hit, reach: 0 };
      moods.jolted(source, m, hole.depth, clock);
      return;
    }
    const { least, perSpeed, most } = HITS.reach;
    const share = HITS.shallow + (1 - HITS.shallow) * hit.full;
    const flies = Math.min(most, (least + perSpeed * hit.speed) * (THROWS[vehicle] ?? 1)) * share;
    const reach = hole.width / 2 + flies;
    hole.hit = { ...hit, reach };
    const [slow, fast] = HITS.throws;
    const hard = Math.min(1, (hit.speed - HITS.from) / (HITS.fast - HITS.from));
    hole.level = Math.max(0, hole.level - (slow + (fast - slow) * hard));
    const got = world.soaked.splash(world, life, hole, hole.hit);
    if (got.length) moods.splashed(got, { life: source, driver: m }, clock);
    // Deep ones shake it as much with water in them.
    else moods.jolted(source, m, hole.depth, clock);
  }

  /** The holes of a tile by where whoever may hit them is. */
  private squaresOf(life: TileLife, holes: readonly Hole[]): Squares {
    const known = this.squares.get(holes);
    if (known) return known;
    const squares = new Map<number, Hole[]>();
    const size = SQUARE * life.perMeter,
      reach = NEAR * life.perMeter;
    for (const hole of holes)
      for (let col = Math.floor((hole.x - reach) / size); col * size <= hole.x + reach; col++)
        for (let row = Math.floor((hole.y - reach) / size); row * size <= hole.y + reach; row++) {
          const key = keyAt(col, row),
            at = squares.get(key);
          if (at) at.push(hole);
          else squares.set(key, [hole]);
        }
    this.squares.set(holes, squares);
    return squares;
  }
}

const squareAt = ({ perMeter }: TileLife, { x, y }: Point) =>
  keyAt(Math.floor(x / (SQUARE * perMeter)), Math.floor(y / (SQUARE * perMeter)));

/** How far along its street a place is from a hole, in the tile's units. */
const alongOf = ({ x, y, hx, hy }: Hole, at: Point) => Math.abs((at.x - x) * hx + (at.y - y) * hy);

/** A place of one tile in the units of another. */
export function inFrame(from: TileLife, to: TileLife, p: Point): Point {
  if (from === to) return p;
  const { x, y, scale } = frameBetween(from.tile, to.tile);
  return { x: x + p.x * scale, y: y + p.y * scale };
}

/** Where a wheel is, `ahead` of the middle of its vehicle and to the `right` of it, seen from a hole that is a circle of 1. */
function spotOf(
  hole: Hole,
  perMeter: number,
  { x, y }: Point,
  { hx, hy }: { hx: number; hy: number },
  [ahead, right]: readonly [number, number],
): readonly [number, number] {
  const east = (x - hole.x) / perMeter + hx * ahead - hy * right,
    south = (y - hole.y) / perMeter + hy * ahead + hx * right;
  return [
    (east * hole.hx + south * hole.hy) / (hole.length / 2 + HITS.tire),
    (south * hole.hx - east * hole.hy) / (hole.width / 2 + HITS.tire),
  ];
}
/** How far on the way from one place to the next it comes into a circle of 1 round 0, 0-1, if it does. */
function enters(
  [ax, ay]: readonly [number, number],
  [bx, by]: readonly [number, number],
): number | undefined {
  const [dx, dy] = [bx - ax, by - ay];
  const a = dx * dx + dy * dy,
    c = ax * ax + ay * ay - 1;
  // It was in it already, or stands.
  if (c <= 0 || a === 0) return;
  const b = ax * dx + ay * dy;
  const d = b * b - a * c;
  if (d < 0 || b >= 0) return;
  const t = (-b - Math.sqrt(d)) / a;
  return t <= 1 ? t : undefined;
}
