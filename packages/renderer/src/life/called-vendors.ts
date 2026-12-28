/**
 * A vendor whom a visitor calls to a street (SPEC.md §4 "Set off"): the hour has it who comes. They step
 * out before a house further up the street, walk to where somebody clicked and call there, those who
 * live there come out to buy (life/buyers.ts), and later the vendor walks on and is home before long.
 */
import type { PeddlerConfig } from '@atlas/shared';
import { EXTENT, lngLatToTile, tileToLngLat } from '../raster/tile-space';
import { dist } from '../math';
import { MAX_TILE_AGENTS } from './config';
import { homely } from './errands';
import { nearestOnSegment } from './folklore-geometry';
import type { Point } from './occupancy';
import {
  peddlerShare,
  peddlerWindow,
  type PeddlerPopulation,
  type PeddlerRoute,
  type PeddlerSignals,
  type PeddlerSlot,
} from './peddlers';
import { sample } from './random';
import type { TileLife } from './simulate';
import type { LifeWorld } from './world/life-world';

export const CALLED_VENDOR = {
  /** So many a visitor can have at a time. */
  most: 4,
  /** How far from the click they stop at most, m. */
  reach: 45,
  /** From how far they come along the street, m, and about how far they would rather. */
  from: [7, 40],
  rather: 24,
  /** So near is the wall of the house before which they step out, and go in again, m. */
  door: 9,
  /** They stop short of the place, for the best one a few steps on (`BUYERS.stops`), m. */
  short: 2,
  /** They give up on whoever is in the way after so long, s, and call right there. */
  stuck: 4,
  /** How long they stay about once the last has bought something, s. */
  stays: 25,
} as const;

type LngLat = readonly [number, number];
/** On its way to `to`, m along its route, until it has called there. */
export type Sent = { to: number; called?: true; done?: number };
type Way = { route: PeddlerRoute; from: number; to: number };

/** How long until such a vendor is out, or since when they are home, min: none while they are about. */
export function offHours({ hours }: PeddlerConfig, minutes: number): number {
  return Math.min(
    ...[hours].flat().map(({ from, to }) => {
      if (peddlerWindow({ hours: { from, to } } as PeddlerConfig, minutes)) return 0;
      const until = (at: number) => (((at * 60 - minutes) % 1440) + 1440) % 1440;
      return Math.min(until(from), 1440 - until(to));
    }),
  );
}
/** Who would come at this hour and in this weather, whoever fits best first, and not always the same. */
export function whoComes(
  configs: readonly PeddlerConfig[],
  signals: PeddlerSignals,
  nth: number,
): PeddlerConfig[] {
  const { minutes = 720 } = signals;
  const calm = { ...signals, windPreset: 'breeze' as const };
  return configs
    .filter(({ serves }) => serves)
    .map((config, i) => ({
      config,
      off: offHours(config, minutes),
      dry: Number(!peddlerShare(config, signals.wet ? signals : calm)),
      turn: sample(nth, i, 47),
    }))
    .sort((a, b) => a.off - b.off || a.dry - b.dry || a.turn - b.turn)
    .map(({ config }) => config);
}

/** The best stretch by a street to come along to `at`, m, and from before which house. */
export function wayTo(
  routes: readonly PeddlerRoute[],
  at: Point,
  beforeHouse: (at: Point) => boolean,
): Way | undefined {
  let best: (Way & { cost: number }) | undefined;
  const { reach, from: far, rather, short } = CALLED_VENDOR;
  for (const route of routes) {
    const { a, hx, hy, length } = route;
    const along = (at.x - a.x) * hx + (at.y - a.y) * hy;
    const goal = Math.max(0, Math.min(length, along));
    const off = Math.hypot(a.x + hx * goal - at.x, a.y + hy * goal - at.y);
    if (off > reach || off > (best?.cost ?? Infinity)) continue;
    for (const dir of [1, -1]) {
      const to = goal - dir * short;
      if (to < 0 || to > length) continue;
      for (let by: number = far[0]; by <= far[1]; by += 1.5) {
        const from = to - dir * by;
        if (from < 0 || from > length) break;
        const house = beforeHouse({ x: a.x + hx * from, y: a.y + hy * from });
        const cost = off + Math.abs(by - rather) / 4 + (house ? 0 : 25);
        if (cost < (best?.cost ?? Infinity)) best = { route, from, to, cost };
      }
    }
  }
  return best;
}

type Called = {
  life: TileLife;
  population: PeddlerPopulation;
  slot: PeddlerSlot;
  homes: Homes;
  answer: VendorAnswer;
};
/** One comes to `at`, is `here`, or is gone before that (`lost`). */
export type VendorAnswer = { at: LngLat; how: 'comes' | 'here' | 'lost' };
type Homes = (at: Point) => boolean;

export class CalledVendors {
  private all: Called[] = [];
  constructor(private readonly world: LifeWorld) {}

  /** Has one come. Their ways are worked out bit by bit, so it says so once it knows, and once they are there. */
  call(
    at: LngLat,
    nth: number,
    signals: PeddlerSignals,
  ): () => VendorAnswer | 'none' | 'full' | undefined {
    if (this.all.length >= CALLED_VENDOR.most) return () => 'full';
    const sorts =
      signals.windPreset === 'storm' ? [] : whoComes(this.world.peddlerConfig, signals, nth);
    let answer: VendorAnswer | undefined;
    return () => {
      if (answer) return answer;
      // Of several clicks at once the ones before this may have taken the last place.
      if (this.all.length >= CALLED_VENDOR.most) return 'full';
      const [config] = sorts;
      if (!config) return 'none';
      const found = this.lookFor(config, at);
      if (found === undefined) return;
      if (found) {
        const { life, population, way, homes } = found;
        const slot = population.send(config, way, nth);
        if (slot) {
          const { x, y } = placeOn(way.route, way.to),
            to = tileToLngLat(life.tile, { x: x * life.perMeter, y: y * life.perMeter });
          answer = { at: to, how: 'comes' };
          this.all.push({ life, population, slot, homes, answer });
          return answer;
        }
      }
      sorts.shift();
      return;
    };
  }
  /** The best way there of all that lead there, or null; undefined while they are still being worked out. */
  private lookFor(config: PeddlerConfig, at: LngLat) {
    const { world } = this;
    let best: { life: TileLife; population: PeddlerPopulation; way: Way; homes: Homes; off: number } | null = null; // prettier-ignore
    let all = true;
    for (const [life, population] of world.peddlers) {
      if (![...world.tiles.values()].includes(life)) continue;
      const { perMeter } = life;
      const p = lngLatToTile(life.tile, ...at);
      const here = { x: p.x / perMeter, y: p.y / perMeter };
      const [low, high] = [-CALLED_VENDOR.reach, EXTENT / perMeter + CALLED_VENDOR.reach];
      if (here.x < low || here.y < low || here.x > high || here.y > high) continue;
      const routes = population.routesFor(config);
      if (!routes) {
        all = false;
        continue;
      }
      if (life.population + population.owners.length >= MAX_TILE_AGENTS) continue;
      const homes = housesOf(life);
      const way = wayTo(routes, here, homes);
      if (!way) continue;
      const to = placeOn(way.route, way.to);
      const off = Math.hypot(to.x - here.x, to.y - here.y);
      if (off < (best?.off ?? Infinity)) best = { life, population, way, homes, off };
    }
    return all ? best : undefined;
  }

  step(dt: number) {
    if (!this.all.length) return;
    const { world } = this;
    this.all = this.all.filter((one) => {
      const { life, population, slot, homes, answer } = one;
      const { owner } = slot;
      if (!owner || !world.peddlers.has(life)) {
        if (answer.how === 'comes') answer.how = 'lost';
        population.dropSent(slot);
        return false;
      }
      const sent = owner.sent!;
      if (!sent.called) {
        if (Math.abs(owner.distance - sent.to) > 1e-6 && owner.waiting < CALLED_VENDOR.stuck)
          return true;
        sent.called = true;
        answer.how = 'here';
        owner.waiting = 0;
        owner.hailed = 'happy';
        world.buyers.call(life, owner);
      } else if (!owner.stand && !world.inspection?.held(owner)) {
        sent.done = (sent.done ?? 0) + dt;
        if (sent.done < CALLED_VENDOR.stays) return true;
        owner.leaving = true;
        const { distance, route } = owner;
        // Home, or round the corner where there is no house.
        if (!homes(owner) && distance > 0.1 && distance < route.length - 0.1) return true;
        population.dropSent(slot);
        return false;
      }
      return true;
    });
  }
  clear() {
    for (const { population, slot } of this.all) population.dropSent(slot);
    this.all = [];
  }
}

const placeOn = ({ a, hx, hy }: PeddlerRoute, by: number): Point => ({
  x: a.x + hx * by,
  y: a.y + hy * by,
});

/** Whether a place is right before a house of that tile. */
function housesOf({ geo, perMeter }: TileLife): Homes {
  const walls = (geo.areas ?? []).flatMap(({ kind, rings, water, seating }) => {
    const ring = rings[0];
    if (kind !== 'blocked' || water || seating || !ring || ring.length < 3) return [];
    if (!homely(ring, perMeter, Infinity)) return [];
    const points = ring.map(({ x, y }) => ({ x: x / perMeter, y: y / perMeter }));
    const xs = points.map(({ x }) => x),
      ys = points.map(({ y }) => y);
    return [{ points, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const }]; // prettier-ignore
  });
  const { door } = CALLED_VENDOR;
  return (at) =>
    walls.some(
      ({ points, box: [x0, y0, x1, y1] }) =>
        at.x > x0 - door &&
        at.x < x1 + door &&
        at.y > y0 - door &&
        at.y < y1 + door &&
        points.some((a, i) => {
          const near = nearestOnSegment(at, a, points[(i + 1) % points.length]!);
          return dist(near.at, at) < door;
        }),
    );
}
