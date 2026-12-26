/**
 * The shoppers of a market street (SPEC.md §4 "The market street"): from stall to stall, where they
 * look at what there is, haggle and go on with one more bag, past each other and out of the way of
 * whoever drives through. They know their street as so far along it and so far to its right, m.
 */
import { type Shoppers, shoppersAt, type StallRow } from '@atlas/shared';
import { between, clamp, type Point } from '../../math';
import { inTile } from '../geometry';
import type { MarketRow } from '../market-street';
import { hashString, random } from '../random';
import type { TileLife } from '../tile/tile-life';
import { turnTo, type Figure } from './afoot';
import { alone, family } from './company';
import type { Doing } from './cues';
import type { CrowdNet, View } from './net';
import { pointOn, type Link } from './streets';
import { doorFrom } from './trails';
import type { Driven, Traffic } from './walkers';

export const MARKET = {
  /** At most so many shoppers, over all streets in view and so far around it, m. */
  most: 300,
  beyond: 24,
  /** So many of them come in the rain, and so many of those have an umbrella. */
  wet: 0.42,
  umbrellas: 0.6,
  rain: 0.3,
  /** One in so many brings the children. */
  families: 0.1,
  pace: [0.55, 1.05],
  /** Without an umbrella they hurry along the stalls. */
  dash: 1.6,
  /**
   * How far from the middle of a stall they stand before it, m, as it is drawn larger than it is; and
   * how near the middle of the street that may be. The others walk so far within its edge.
   */
  front: 2.1,
  middle: 0.7,
  edge: 0.3,
  /** Out for the evening they walk so far from the edge of the street, m. */
  verge: [-1.5, 1],
  /** A stall they go to next is so far on, m; they look for so long, and haggle for so long, s. */
  next: [1.5, 18],
  looks: [4, 12],
  haggles: [6, 12],
  /** How many of those who look haggle, how many of those buy, and how many bags they can carry. */
  asks: 0.55,
  buys: 0.65,
  bags: 2,
  /** Closer than this along and across, m, they make room for each other; and are held up. */
  room: [1.7, 1.35],
  held: [1.1, 0.6],
  /** However full it is, they get on by so much of their pace. */
  squeeze: 0.25,
  /** How fast they step aside, m/s: for each other, and for whoever drives. */
  aside: [0.6, 1.7],
  /** They are out of a driver's way so many s before, and so far off their side, m. */
  ahead: 2.4,
  clear: 0.75,
  /** They come and go through doors no farther than this from the stalls, looked for every so many m. */
  door: 9,
  doors: 4,
  /** A gap between two stalls is so wide, m, for somebody to go through. */
  gap: 1.1,
  /** How many of them come or go each second, of how many there should be. */
  flow: 0.06,
  /** The view is asked for every so many m of a street. */
  spots: 3,
} as const;
const SALT = 0x6d6b_7474;

/** Where one stands at a stall: so far along the street, on its right (1) or left. */
type Front = {
  at: number;
  off: number;
  side: 1 | -1;
  hours: readonly [number, number];
  taken?: Shopper;
};
type Gate = Point & { at: number; off: number };
type Spot = Point & { at: number };
/** Somebody who drives there, as the shoppers have it; `dir` is which way along the street. */
type Car = { at: number; off: number; dir: number; v: number; long: number; wide: number };

export type Shopper = Figure & {
  way: MarketWay;
  phase: 'comes' | 'walks' | 'looks' | 'haggles' | 'goes';
  /** Along the street and to its right, m, how fast that way, m/s, and where they would keep to. */
  at: number;
  off: number;
  v: number;
  w: number;
  keeps: number;
  dir: 1 | -1;
  pace: number;
  /** The stall they are at or on their way to, and for how long they stay there, s. */
  front?: Front | undefined;
  left: number;
  bags: number;
  /** They have been told to go home, by the next door. */
  done: boolean;
  gate?: Gate | undefined;
  /** What the others do to them in this step: how much they are pushed, and of their pace is left. */
  pushed: number;
  slowed: number;
};

/** One street of a market, from corner to corner. */
export type MarketWay = {
  link: Link;
  row: StallRow;
  /** From its middle to its edge, m. */
  half: number;
  fronts: readonly Front[];
  gates: readonly Gate[];
  spots: readonly Spot[];
  /** In order along the street. */
  folk: Shopper[];
  /** What drives there now. */
  cars: Car[];
  /** How many come or go by now, as the rest of one is carried over. */
  owed: number;
};

const oneOf = <T>(of: readonly T[], rng: () => number): T | undefined =>
  of[Math.floor(rng() * of.length)];

export type MarketSigns = { minutes: number; weekday: number; rain: number; busy: number };

export class Market {
  ways: MarketWay[] = [];
  private known: { streets?: object; rows?: readonly StallRow[] } = {};
  private readonly rng = random(SALT);
  private seeds = 0;

  constructor(
    private readonly tiles: () => Iterable<TileLife>,
    private readonly rows: () => readonly StallRow[],
  ) {}

  clear() {
    for (const way of this.ways) this.empty(way);
  }
  private empty(way: MarketWay) {
    for (const one of way.folk) leave(one);
    way.folk.length = 0;
    way.owed = 0;
  }

  step(
    dt: number,
    signs: MarketSigns,
    net: CrowdNet,
    view: View,
    traffic: Traffic,
    fresh: boolean,
  ) {
    const rows = this.rows();
    if (this.known.streets !== net.streets || this.known.rows !== rows) this.learn(net, rows);
    if (!this.ways.length) return;
    const wet = signs.rain >= MARKET.rain;
    const wanted = this.ways.map((way) => this.wanted(way, signs, view));
    const all = wanted.reduce((sum, { most }) => sum + most, 0),
      share = Math.min(1, MARKET.most / Math.max(1, all));
    this.ways.forEach((way, i) => {
      const { spots, most } = wanted[i]!;
      if (!spots.length) {
        if (way.folk.length) this.empty(way);
        return;
      }
      this.fill(way, spots, most * share, dt, wet, view, fresh);
      way.cars = carsOn(way, traffic);
      crowd(way.folk);
      let kept = 0;
      const { folk } = way;
      for (const one of folk)
        if (this.move(one, dt, signs, wet) && view.near(one, 2 * MARKET.beyond)) {
          // Whoever goes on into the next street is in its list from now on.
          if (one.way === way) folk[kept++] = one;
          else one.way.folk.push(one);
        } else leave(one);
      folk.length = kept;
    });
  }

  *people(): Generator<readonly [Shopper, boolean, Doing | undefined]> {
    for (const { folk } of this.ways)
      for (const one of folk) {
        const { phase, bags, way } = one;
        yield [
          one,
          phase === 'looks' || phase === 'haggles',
          !way.fronts.length
            ? 'stroll'
            : phase === 'haggles'
              ? 'haggles'
              : bags
                ? 'bought'
                : 'shops',
        ];
      }
  }

  /** Takes in the streets of the market, and the stalls and doors along them. */
  private learn(net: CrowdNet, rows: readonly StallRow[]) {
    this.known = { streets: net.streets, rows };
    const { plan, streets, ground } = net;
    const byRoad = new Map<number, StallRow>();
    for (const row of rows) if (row.shoppers) for (const id of row.roads) byRoad.set(hashString(id), row); // prettier-ignore
    const before = this.ways;
    this.ways = [];
    if (!byRoad.size) return before.forEach((way) => this.empty(way));
    const stalls = [...this.tiles()].flatMap(({ tile, stalls }) =>
      stalls.flatMap((s) => (s.hours && inTile(s) ? [{ ...plan.from(tile, s), hours: s.hours }] : [])),
    ); // prettier-ignore
    for (const link of streets.links) {
      const row = byRoad.get(link.id);
      if (!row) continue;
      const half = link.width / 2;
      const spots: Spot[] = [];
      for (let at = 0; at < link.length; at += MARKET.spots) spots.push({ at, ...pointOn(link, at) }); // prettier-ignore
      const fronts: Front[] = [];
      for (const stall of stalls) {
        const spot = nearestOn(link, stall);
        const far = spot && Math.abs(spot.off);
        if (!far || far > half + 3) continue;
        const side = spot.off > 0 ? 1 : -1,
          off = side * clamp(far - MARKET.front, MARKET.middle, half);
        fronts.push({ at: spot.at, off, side, hours: stall.hours });
      }
      const gates: Gate[] = [];
      for (let at = MARKET.doors / 2; at < link.length; at += MARKET.doors)
        for (const side of [1, -1] as const) {
          // Between two stalls, not through one.
          const by = fronts.some((f) => f.side === side && Math.abs(f.at - at) < MARKET.gap);
          if (by) continue;
          const { x, y, hx, hy } = pointOn(link, at),
            [ox, oy] = [-hy * side, hx * side],
            out = half + 0.4;
          const door = doorFrom({ x: x + ox * out, y: y + oy * out }, { x: ox, y: oy }, ground, MARKET.door); // prettier-ignore
          if (door) gates.push({ ...door, at, off: side * (half - MARKET.edge) });
        }
      this.ways.push({ link, row, half, fronts, gates, spots, folk: [], cars: [], owed: 0 });
    }
    // Another tile came or went: whoever is there stays there.
    for (const old of before)
      for (const one of old.folk) {
        const way = this.ways.find(
          ({ link }) => link.id === old.link.id && nearestOn(link, one, 6),
        );
        const spot = way && nearestOn(way.link, one, 6);
        if (!way || !spot) continue;
        const ahead = pointOn(way.link, spot.at),
          then = pointOn(old.link, one.at);
        if (ahead.hx * then.hx + ahead.hy * then.hy < 0) {
          [one.dir, one.keeps] = [one.dir === 1 ? -1 : 1, -one.keeps];
          [one.v, one.w] = [-one.v, -one.w];
        }
        leave(one);
        Object.assign(one, { at: spot.at, off: spot.off, way });
        way.folk.push(one);
      }
  }

  /** The part of a street that is seen, and how many shoppers belong there now. */
  private wanted(way: MarketWay, signs: MarketSigns, view: View) {
    const spots = way.spots.filter((spot) => view.near(spot, MARKET.beyond)),
      { shoppers, hours } = way.row,
      hour = signs.minutes / 60;
    if (!spots.length || !shoppers) return { spots: [], most: 0 };
    if (hour < hours.from || hour >= hours.to || spots.some((spot) => view.closed?.(spot)))
      return { spots, most: 0 };
    const share = fullOf(shoppers, signs);
    return { spots, most: ((spots.length * MARKET.spots) / 100) * shoppers.per_100m * share };
  }

  /** Has some come or go, until there are as many as there should be. */
  private fill(
    way: MarketWay,
    spots: readonly Spot[],
    most: number,
    dt: number,
    wet: boolean,
    view: View,
    fresh: boolean,
  ) {
    const { folk, gates } = way,
      { rng } = this;
    const from = spots[0]!.at,
      to = spots.at(-1)!.at + MARKET.spots;
    const stay = folk.reduce((sum, { done }) => sum + +!done, 0);
    if (fresh) {
      for (let i = stay; i < most; i++) {
        const at = Math.min(way.link.length, between([from, to], rng()));
        folk.push(this.shopper(way, at, wet, 'walks'));
      }
      return;
    }
    const lacks = Math.round(most) - stay;
    if (!lacks) return;
    way.owed += Math.sign(lacks) * dt * Math.max(0.4, MARKET.flow * Math.max(most, stay));
    if (Math.sign(way.owed) !== Math.sign(lacks)) way.owed = 0;
    if (Math.abs(way.owed) < 1) return;
    way.owed -= Math.sign(lacks);
    if (lacks < 0) {
      const one = oneOf(folk, rng);
      if (one) one.done = true;
      return;
    }
    // Out of sight they are just there; else they come out of a door.
    const far = oneOf(spots, rng)!,
      gate = oneOf(gates, rng);
    if (!view.near(far, 3)) folk.push(this.shopper(way, far.at, wet, 'walks'));
    else if (gate) {
      const one = this.shopper(way, gate.at, wet, 'comes');
      Object.assign(one, { x: gate.x, y: gate.y, off: gate.off, gate });
      folk.push(one);
    }
  }

  private shopper(way: MarketWay, at: number, wet: boolean, phase: Shopper['phase']): Shopper {
    const { rng } = this,
      seed = (this.seeds = (this.seeds + 1) | 0) ^ SALT;
    const dir = rng() < 0.5 ? 1 : -1,
      keeps = keepsTo(way, dir, rng());
    const { x, y, hx, hy } = pointOn(way.link, at);
    return {
      ...{ way, phase, at, off: keeps, v: 0, w: 0, keeps, dir, left: 0, done: false },
      ...{ x: x - hy * keeps, y: y + hx * keeps, hx: hx * dir, hy: hy * dir, walked: 0 },
      company: rng() < MARKET.families && !wet ? family(seed).slice(1, 3) : alone(seed),
      ...{ seed, rank: rng(), umbrella: rng() < MARKET.umbrellas },
      label: way.fronts.length ? 'Shopper' : 'Person out for a stroll',
      ...{ scene: 'stroll', pace: between(MARKET.pace, rng()), pushed: 0, slowed: 1 },
      bags: +(way.fronts.length > 0 && rng() < 0.45),
    };
  }

  /** False once they are gone. */
  private move(one: Shopper, dt: number, signs: MarketSigns, wet: boolean): boolean {
    const { way } = one,
      { half, link } = way;
    const soaked = wet && !one.umbrella;
    if (one.phase === 'comes' || one.phase === 'goes') {
      const coming = one.phase === 'comes',
        { at, off: by } = one.gate!,
        { x, y, hx, hy } = pointOn(link, at);
      const to = coming ? { x: x - hy * by, y: y + hx * by } : one.gate!;
      const there = straight(one, to, one.pace * dt, dt);
      if (there && coming) Object.assign(one, { phase: 'walks', off: by, gate: undefined });
      return coming || !there;
    }
    let [along, off, quick] = [one.dir * one.pace, one.keeps, MARKET.aside[0] as number];
    if (one.phase !== 'walks') {
      along = 0;
      off = one.front!.off;
      if ((one.left -= dt) <= 0) this.after(one);
    } else {
      if (one.done && !one.gate) this.leaves(one);
      if (!one.front && !one.gate) this.seeks(one, signs.minutes);
      const goal = one.gate ?? one.front;
      if (goal) {
        const far = goal.at - one.at;
        if (Math.abs(far) < 2.5) off = goal.off;
        // The last steps are slower, and nobody turns back for one they went past.
        along = clamp(far * 1.2, -one.pace, one.pace);
        if (Math.abs(far) < 0.35 && Math.abs(off - one.off) < 0.5) {
          if (one.gate) one.phase = 'goes';
          else [one.phase, one.left] = ['looks', between(MARKET.looks, this.rng())];
        }
      } else if (soaked) off = Math.sign(one.off || 1) * half;
      along *= one.slowed * (soaked ? MARKET.dash : 1);
    }
    for (const car of way.cars) {
      const { long, wide, dir } = car,
        far = (one.at - car.at) * dir,
        beside = wide / 2 + MARKET.clear;
      if (far < -(long / 2 + 0.6) || Math.abs(one.off - car.off) > beside + 0.05) continue;
      if (far > long / 2 + 1 + Math.max(0.5, car.v) * MARKET.ahead) continue;
      let side = one.off >= car.off ? 1 : -1;
      // Between it and the stalls there may be no room on that side, while there is still time.
      if (car.off * side + beside > half + 0.6 && far > long / 2 + 1.5) side = -side;
      off = clamp(car.off + side * beside, -half - 0.7, half + 0.7);
      quick = MARKET.aside[1];
      along *= 0.35;
      break;
    }
    const w =
      clamp((off - one.off) * 2, -quick, quick) + one.pushed * (one.phase === 'walks' ? 1 : 0.2);
    one.v += (along - one.v) * Math.min(1, dt * 4);
    one.w += (w - one.w) * Math.min(1, dt * 6);
    one.at += one.v * dt;
    one.off = clamp(one.off + one.w * dt, -half - 0.7, half + 0.7);
    if (one.at < 0 || one.at > link.length) this.turns(one);
    const { x, y, hx, hy } = pointOn(one.way.link, one.at);
    const to = { x: x - hy * one.off, y: y + hx * one.off };
    const [dx, dy] = [to.x - one.x, to.y - one.y],
      far = Math.hypot(dx, dy),
      // Round a corner they get there step by step.
      by = Math.min(far, 3 * dt);
    if (far > 0) {
      one.x += (dx / far) * by;
      one.y += (dy / far) * by;
    }
    if (one.phase === 'walks') {
      one.walked += by;
      if (Math.hypot(one.v, one.w) > 0.2) turnTo(one, hx * one.v - hy * one.w, hy * one.v + hx * one.w, dt); // prettier-ignore
    } else if (one.front) turnTo(one, -hy * one.front.side, hx * one.front.side, dt);
    return true;
  }

  /** What they do once they have looked, or have haggled. */
  private after(one: Shopper) {
    const { rng } = this;
    if (one.phase === 'looks' && !one.done && rng() < MARKET.asks) {
      [one.phase, one.left] = ['haggles', between(MARKET.haggles, rng())];
      one.pose = 'gesture';
      return;
    }
    if (one.phase === 'haggles' && rng() < MARKET.buys) one.bags = Math.min(MARKET.bags, one.bags + 1); // prettier-ignore
    leave(one);
    // They have seen this one, so the next is ahead.
    if (rng() < 0.2) one.dir = one.dir === 1 ? -1 : 1;
    one.keeps = keepsTo(one.way, one.dir, rng());
  }

  /** Picks the next stall ahead, open and with nobody at it. */
  private seeks(one: Shopper, minutes: number) {
    const [least, most] = MARKET.next;
    const free = one.way.fronts.filter(({ at, hours, taken }) => {
      const far = (at - one.at) * one.dir;
      return !taken && far > least && far < most && minutes >= hours[0] && minutes < hours[1];
    });
    const front = oneOf(free, this.rng);
    if (!front) return;
    front.taken = one;
    one.front = front;
  }

  /** To the nearest door. */
  private leaves(one: Shopper) {
    leave(one);
    let least = Infinity;
    for (const gate of one.way.gates) {
      const far = Math.abs(gate.at - one.at);
      if (far < least) [least, one.gate] = [far, gate];
    }
  }

  /** At the end of a street: on into the next one of the market, or back. */
  private turns(one: Shopper) {
    const { way } = one,
      { link } = way,
      end = one.at > 0;
    const corner = end ? link.to : link.from;
    leave(one);
    one.gate = undefined;
    const next = this.ways.filter((w) => w !== way && (w.link.from === corner || w.link.to === corner)); // prettier-ignore
    const on = oneOf(next, this.rng);
    if (!on) {
      one.at = end ? link.length : 0;
      one.dir = end ? -1 : 1;
      one.v = 0;
      one.keeps = keepsTo(way, one.dir, this.rng());
      return;
    }
    const starts = on.link.from === corner,
      dir = starts ? 1 : -1;
    // On the side of their own way that they were on.
    if (dir !== one.dir) [one.off, one.w] = [-one.off, -one.w];
    one.v = Math.abs(one.v) * dir;
    Object.assign(one, { way: on, dir, at: starts ? 0 : on.link.length });
    one.keeps = keepsTo(on, dir, this.rng());
  }
}

/** How full it is, 0-1. Those who are out for the evening are, whatever the rest of the city does. */
const fullOf = (shoppers: Shoppers, signs: MarketSigns) =>
  shoppersAt(shoppers, signs) *
  (signs.rain >= MARKET.rain ? MARKET.wet : 1) *
  ('evening' in shoppers ? 1 : signs.busy);

/** How full each street of the market is, for whoever drives there (market-street.ts). */
export function fillMarkets(lives: Iterable<TileLife>, signs: MarketSigns, today: boolean) {
  const seen = new Set<MarketRow>();
  for (const { marketLines } of lives)
    for (const row of marketLines.values()) {
      if (seen.has(row)) continue;
      seen.add(row);
      row.full = today ? fullOf(row.shoppers, signs) : 0;
    }
}

/** Most keep to the right of their way, and on a street that isn't theirs, to its edges. */
const keepsTo = ({ half, row: { shoppers } }: MarketWay, dir: number, share: number) =>
  shoppers && 'evening' in shoppers
    ? (share < 0.7 ? dir : -dir) * (half + between(MARKET.verge, (share * 7) % 1))
    : dir * between([-0.3, 0.75], share) * half;

/** Lets go of the stall they are at or were going to. */
function leave(one: Shopper) {
  if (one.front?.taken === one) one.front.taken = undefined;
  one.front = one.pose = undefined;
  if (one.phase === 'looks' || one.phase === 'haggles') one.phase = 'walks';
}

/** True once they are there. */
function straight(one: Shopper, to: Point, step: number, dt: number): boolean {
  const [dx, dy] = [to.x - one.x, to.y - one.y],
    left = Math.hypot(dx, dy),
    by = Math.min(left, step);
  if (left > 0.05) {
    turnTo(one, dx / left, dy / left, dt);
    one.x += (dx / left) * by;
    one.y += (dy / left) * by;
    one.walked += by;
  }
  return left - by < 0.05;
}

/** How far along a street somewhere is, and how far to its right, if it is no farther than `reach` m. */
export function nearestOn({ points, along, box }: Link, p: Point, reach = 12) {
  if (p.x < box[0] - reach || p.y < box[1] - reach) return;
  if (p.x > box[2] + reach || p.y > box[3] + reach) return;
  let best: { at: number; off: number; hx: number; hy: number } | undefined,
    least = reach;
  for (let i = 0; i + 1 < along.length; i++) {
    const [ax, ay] = [points[i * 2]!, points[i * 2 + 1]!],
      [dx, dy] = [points[i * 2 + 2]! - ax, points[i * 2 + 3]! - ay],
      run = Math.hypot(dx, dy) || 1,
      [hx, hy] = [dx / run, dy / run];
    const t = clamp((p.x - ax) * hx + (p.y - ay) * hy, 0, run),
      far = Math.hypot(p.x - ax - hx * t, p.y - ay - hy * t);
    if (far >= least) continue;
    least = far;
    const right = hx * (p.y - ay) - hy * (p.x - ax);
    best = { at: along[i]! + t, off: right < 0 ? -far : far, hx, hy };
  }
  return best;
}

/** Whoever drives along the street, not across it. */
function carsOn({ link, half, spots }: MarketWay, traffic: Traffic): Car[] {
  const cars: Car[] = [],
    seen = new Set<Driven>();
  // It reaches 45 m to either side.
  for (let i = Math.min(14, spots.length >> 1); i < spots.length; i += 28)
    for (const one of traffic(spots[i]!)) {
      if (seen.has(one)) continue;
      seen.add(one);
      const spot = nearestOn(link, one, half + 1);
      const goes = spot && one.hx * spot.hx + one.hy * spot.hy;
      if (!goes || Math.abs(goes) < 0.6) continue;
      const { at, off } = spot;
      cars.push({ at, off, dir: Math.sign(goes), v: one.v, long: one.length, wide: one.width });
    }
  return cars;
}

/** What those who are close to each other do about it: they push past, and get on more slowly. */
function crowd(folk: Shopper[]) {
  // They hardly change places from one step to the next.
  for (let i = 1; i < folk.length; i++) {
    const one = folk[i]!;
    let j = i - 1;
    for (; j >= 0 && folk[j]!.at > one.at; j--) folk[j + 1] = folk[j]!;
    folk[j + 1] = one;
  }
  for (const one of folk) [one.pushed, one.slowed] = [0, 1];
  const [long, wide] = MARKET.room,
    [ahead, beside] = MARKET.held;
  for (let i = 0; i < folk.length; i++) {
    const one = folk[i]!;
    for (let j = i + 1; j < folk.length; j++) {
      const other = folk[j]!,
        far = other.at - one.at;
      if (far > long) break;
      const off = other.off - one.off,
        near = Math.abs(off);
      if (near >= wide) continue;
      const push = (off < 0 || (!off && one.seed & 1) ? -1 : 1) * (1 - far / long) * (1 - near / wide); // prettier-ignore
      one.pushed -= push;
      other.pushed += push;
      if (near >= beside || far >= ahead) continue;
      const left = Math.max(MARKET.squeeze, (far - 0.3) / (ahead - 0.3));
      if (one.dir > 0) one.slowed = Math.min(one.slowed, left);
      if (other.dir < 0) other.slowed = Math.min(other.slowed, left);
    }
  }
}
