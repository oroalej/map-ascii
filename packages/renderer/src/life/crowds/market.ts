/**
 * The shoppers of a market street (SPEC.md §4 "The market street"): from stall to stall, where they
 * look at what there is, haggle and go on with one more bag, past each other and out of the way of
 * whoever drives through. They know their street as so far along it and so far to its right, m.
 */
import { shoppersAt, type StallRow } from '@atlas/shared';
import { between, clamp, type Point } from '../../math';
import { inHours } from '../config';
import { inTile } from '../geometry';
import { sideOf, strollOf, type MarketRow } from '../market-street';
import { hashString, random } from '../random';
import type { Stall } from '../tile/actors';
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
  /** And on the side with the stalls, if they are on one alone: past the front of them. */
  past: [-2, -1],
  /**
   * On the side of the view there is a place to stop every so many m, so far outside the edge; so many
   * walk on that side, a pair is as likely as this, and they look for so long and walk on for so long, s.
   */
  view: { every: 3, off: 0.5, side: 0.65, pairs: 0.4, looks: [6, 24], walks: [8, 50] },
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
  /** So often it is looked whether an event has the street, s. */
  closes: 1,
} as const;
const SALT = 0x6d6b_7474;

/** Where one stands at a stall, or without one to look out: so far along the street, on its right (1) or left. */
type Front = {
  stall?: Stall;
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
  /** Which of those are in view or near it, how many, and which of them were not in the step before. */
  shown: Uint8Array;
  many: number;
  fresh: number[];
  /** An event has the street; and its doors are still to be found on the ground as it is now. */
  closed: boolean;
  stale: boolean;
  /** In order along the street. */
  folk: Shopper[];
  /** What drives there now. */
  cars: Car[];
  /** How many come or go by now, as the rest of one is carried over. */
  owed: number;
};

const oneOf = <T>(of: readonly T[], rng: () => number): T | undefined =>
  of[Math.floor(rng() * of.length)];

export type MarketSigns = { minutes: number; weekday?: number; rain: number };

export class Market {
  ways: MarketWay[] = [];
  private known: { streets?: object; ground?: object; rows?: readonly StallRow[] } = {};
  private asked = 0;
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
    way.folk.length = way.owed = way.many = 0;
    way.shown.fill(0);
  }

  step(dt: number, signs: MarketSigns, net: CrowdNet, view: View, traffic: Traffic) {
    const rows = this.rows(),
      { known } = this;
    if (known.streets !== net.streets || known.ground !== net.ground || known.rows !== rows)
      this.learn(net, rows);
    if (!this.ways.length) return;
    // One street a step, as walls are searched for them.
    const stale = this.ways.find((way) => way.stale);
    if (stale) Object.assign(stale, { gates: gatesOf(stale, net), stale: false });
    const wet = signs.rain >= MARKET.rain,
      asks = (this.asked -= dt) <= 0;
    if (asks) this.asked = MARKET.closes;
    let all = 0;
    for (const way of this.ways) {
      looks(way, view, asks);
      all += wanted(way, signs, wet);
    }
    const share = Math.min(1, MARKET.most / Math.max(1, all));
    const moved: Shopper[] = [];
    for (const way of this.ways) {
      if (!way.many) {
        if (way.folk.length) this.empty(way);
        continue;
      }
      this.fill(way, wanted(way, signs, wet) * share, dt, wet, view);
      const { folk } = way;
      if (!folk.length) continue;
      way.cars = carsOn(way, traffic);
      crowd(folk);
      let kept = 0;
      for (const one of folk)
        // Whoever goes home is gone once nobody sees them.
        if (this.move(one, dt, signs, wet) && view.near(one, one.done ? 3 : 2 * MARKET.beyond)) {
          if (one.way === way) folk[kept++] = one;
          else moved.push(one);
        } else leave(one);
      folk.length = kept;
    }
    // Whoever went on into the next street is in its list from now on.
    for (const one of moved) one.way.folk.push(one);
  }

  *people(): Generator<readonly [Shopper, boolean, Doing | undefined]> {
    for (const { folk } of this.ways)
      for (const one of folk) {
        const { phase, bags, way, front } = one;
        yield [
          one,
          phase === 'looks' || phase === 'haggles',
          phase === 'haggles'
            ? 'haggles'
            : phase === 'looks' && !front?.stall
              ? 'view'
              : strolls(way)
                ? 'stroll'
                : bags
                  ? 'bought'
                  : 'shops',
        ];
      }
  }

  /**
   * Takes in the streets of the market, and the stalls along them. Whatever is as it was keeps its
   * people and what they are at, though other tiles came or went.
   */
  private learn(net: CrowdNet, rows: readonly StallRow[]) {
    const { plan, streets, ground } = net;
    this.known = { streets, ground, rows };
    const byRoad = new Map<number, StallRow>();
    for (const row of rows) if (row.shoppers) for (const id of row.roads) byRoad.set(hashString(id), row); // prettier-ignore
    const before = new Set(this.ways);
    this.ways = [];
    const stalls: (Point & { stall: Stall })[] = [];
    if (byRoad.size)
      for (const { tile, stalls: of } of this.tiles())
        for (const stall of of)
          if (stall.hours && inTile(stall)) stalls.push({ ...plan.from(tile, stall), stall });
    for (const link of byRoad.size ? streets.links : []) {
      const row = byRoad.get(link.id);
      if (!row) continue;
      let way: MarketWay | undefined;
      for (const old of before) if (old.row === row && same(old.link, link)) way = old;
      if (way) {
        before.delete(way);
        // Its corners are new ones all the same.
        way.link = link;
        way.stale = true;
      } else way = newWay(link, row);
      way.fronts = frontsOf(way, stalls);
      for (const one of way.folk) if (one.front && !way.fronts.includes(one.front)) leave(one);
      this.ways.push(way);
    }
    // Where a street is cut in other pieces now, whoever is there stays there.
    for (const { folk, link: old } of before)
      for (const one of folk) {
        leave(one);
        const then = pointOn(old, one.at);
        let to: { way: MarketWay; spot: NonNullable<ReturnType<typeof nearestOn>> } | undefined;
        for (const way of this.ways) {
          const spot =
            way.link.id === old.id && nearestOn(way.link, one, way.half + MARKET.door + 1);
          if (spot && (!to || Math.abs(spot.off) < Math.abs(to.spot.off))) to = { way, spot };
        }
        if (!to) continue;
        const { way, spot } = to;
        if (spot.hx * then.hx + spot.hy * then.hy < 0) {
          one.dir = one.dir === 1 ? -1 : 1;
          [one.keeps, one.v, one.w] = [-one.keeps, -one.v, -one.w];
        }
        if (one.phase !== 'goes') [one.phase, one.gate] = ['walks', undefined];
        Object.assign(one, { at: spot.at, off: spot.off, way });
        way.folk.push(one);
      }
  }

  /** Has some come or go, until there are as many as there should be. */
  private fill(way: MarketWay, most: number, dt: number, wet: boolean, view: View) {
    const { folk, gates, spots, shown, fresh, many, link } = way,
      { rng } = this;
    const walks = (at: number) => folk.push(this.shopper(way, Math.min(link.length, at), wet, 'walks')); // prettier-ignore
    if (fresh.length) {
      // Nobody has seen this part of the street: its shoppers have been there all along.
      let there = 0;
      for (const one of folk) there += +(!one.done && fresh.includes(spotOf(way, one.at)));
      const lacks = (most * fresh.length) / many - there;
      for (let i = Math.floor(lacks + rng()); i > 0; i--)
        walks((oneOf(fresh, rng)! + rng()) * MARKET.spots);
      return;
    }
    const stays = (one: Shopper) => !one.done && !!shown[spotOf(way, one.at)];
    let stay = 0;
    for (const one of folk) stay += +stays(one);
    const lacks = Math.round(most) - stay;
    if (!lacks) return;
    way.owed += Math.sign(lacks) * dt * Math.max(0.4, MARKET.flow * Math.max(most, stay));
    if (Math.sign(way.owed) !== Math.sign(lacks)) way.owed = 0;
    if (Math.abs(way.owed) < 1) return;
    way.owed -= Math.sign(lacks);
    if (lacks < 0) {
      const one = oneOf(folk.filter(stays), rng)!;
      one.done = true;
      if (!gates.length) one.dir = one.at > link.length / 2 ? 1 : -1;
      return;
    }
    // Out of sight they are just there; else they come out of a door, or from the end of the street.
    const far = oneOf(spots.filter((_, i) => shown[i]), rng)!; // prettier-ignore
    if (!view.near(far, 3)) return void walks(far.at);
    const gate = oneOf(gates.filter(({ at }) => shown[spotOf(way, at)]), rng); // prettier-ignore
    if (gate) {
      const one = this.shopper(way, gate.at, wet, 'comes');
      Object.assign(one, { x: gate.x, y: gate.y, off: gate.off, gate });
      folk.push(one);
    } else if (!gates.length && !way.stale) {
      const end = [0, spots.length - 1].find((i) => shown[i]);
      if (end !== undefined) walks(end && link.length);
    }
  }

  private shopper(way: MarketWay, at: number, wet: boolean, phase: Shopper['phase']): Shopper {
    const { rng } = this,
      seed = (this.seeds = (this.seeds + 1) | 0) ^ SALT,
      walks = strolls(way),
      pairs = !!strollOf(way.row)?.view;
    const dir = rng() < 0.5 ? 1 : -1,
      keeps = keepsTo(way, dir, rng(), at);
    const { x, y, hx, hy } = pointOn(way.link, at);
    return {
      ...{ way, phase, at, off: keeps, v: 0, w: 0, keeps, dir, done: false },
      left: walks ? MARKET.view.walks[1] * rng() : 0,
      ...{ x: x - hy * keeps, y: y + hx * keeps, hx: hx * dir, hy: hy * dir, walked: 0 },
      company: rng() < (pairs ? MARKET.view.pairs : MARKET.families) && !wet ? family(seed).slice(+!pairs, pairs ? 2 : 3) : alone(seed), // prettier-ignore
      ...{ seed, rank: rng(), umbrella: rng() < MARKET.umbrellas },
      label: walks ? 'Person out for a stroll' : 'Shopper',
      ...{ scene: 'stroll', pace: between(MARKET.pace, rng()), pushed: 0, slowed: 1 },
      bags: +(!walks && rng() < 0.45),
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
    // Nobody stays out in the rain for the view.
    if (wet && one.front && !one.front.stall) {
      leave(one);
      one.left = between(MARKET.view.walks, this.rng());
    }
    let [along, off, quick] = [one.dir * one.pace, one.keeps, MARKET.aside[0] as number];
    if (one.phase !== 'walks') {
      along = 0;
      off = one.front!.off;
      if ((one.left -= dt) <= 0) this.after(one);
    } else {
      if (one.done && !one.gate) this.leaves(one);
      // Out for a walk they go on for a while before they stop again.
      if (!one.front && !one.gate && (one.left -= dt) <= 0) this.seeks(one, signs.minutes, wet);
      const goal = one.gate ?? one.front;
      if (goal) {
        const far = goal.at - one.at;
        if (Math.abs(far) < 2.5) off = goal.off;
        // The last steps are slower, and nobody turns back for one they went past.
        along = clamp(far * 1.2, -one.pace, one.pace);
        if (Math.abs(far) < 0.35 && Math.abs(off - one.off) < 0.5) {
          if (one.gate) one.phase = 'goes';
          else [one.phase, one.left] = ['looks', between(one.front!.stall ? MARKET.looks : MARKET.view.looks, this.rng())]; // prettier-ignore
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
    if ((one.at < 0 || one.at > link.length) && !this.turns(one)) return false;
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
    if (one.phase === 'looks' && one.front?.stall && !one.done && rng() < MARKET.asks) {
      [one.phase, one.left] = ['haggles', between(MARKET.haggles, rng())];
      one.pose = 'gesture';
      return;
    }
    if (one.phase === 'haggles' && rng() < MARKET.buys) one.bags = Math.min(MARKET.bags, one.bags + 1); // prettier-ignore
    leave(one);
    if (strollOf(one.way.row)) one.left = between(MARKET.view.walks, rng());
    // They have seen this one, so the next is ahead.
    if (rng() < 0.2) one.dir = one.dir === 1 ? -1 : 1;
    one.keeps = keepsTo(one.way, one.dir, rng(), one.at);
  }

  /** Picks the next stall ahead, open and with nobody at it, or in dry weather a place to look out. */
  private seeks(one: Shopper, minutes: number, wet: boolean) {
    const [least, most] = MARKET.next;
    const free = one.way.fronts.filter(({ at, hours, taken, stall }) => {
      const far = (at - one.at) * one.dir;
      return !taken && far > least && far < most && (stall || !wet) && inHours(minutes, hours);
    });
    // A stall and the view are as likely, however many of each there are.
    const look = this.rng() < 0.5,
      some = free.filter(({ stall }) => !stall === look);
    const front = oneOf(some.length ? some : free, this.rng);
    if (!front) return;
    front.taken = one;
    one.front = front;
  }

  /** To the nearest door, or without one on to the end of the street. */
  private leaves(one: Shopper) {
    leave(one);
    let least = Infinity;
    for (const gate of one.way.gates) {
      const far = Math.abs(gate.at - one.at);
      if (far < least) [least, one.gate] = [far, gate];
    }
  }

  /** At the end of a street: on into the next one of the market, or back; false if they go home. */
  private turns(one: Shopper): boolean {
    const { way } = one,
      { link } = way,
      end = one.at > 0;
    const corner = end ? link.to : link.from;
    leave(one);
    one.gate = undefined;
    const next = this.ways.filter((w) => w !== way && (w.link.from === corner || w.link.to === corner)); // prettier-ignore
    const on = oneOf(next, this.rng);
    if (!on) {
      if (one.done) return false;
      one.at = end ? link.length : 0;
      one.dir = end ? -1 : 1;
      one.v = 0;
      one.keeps = keepsTo(way, one.dir, this.rng(), one.at);
      return true;
    }
    const starts = on.link.from === corner,
      dir = starts ? 1 : -1;
    // On the side of their own way that they were on.
    if (dir !== one.dir) [one.off, one.w] = [-one.off, -one.w];
    one.v = Math.abs(one.v) * dir;
    Object.assign(one, { way: on, dir, at: starts ? 0 : on.link.length });
    one.keeps = keepsTo(on, dir, this.rng(), one.at);
    return true;
  }
}

/** How full each street of the market is, for whoever drives there (market-street.ts). */
export function fillMarkets(
  lives: Iterable<TileLife>,
  { minutes, weekday, rain }: MarketSigns,
  today: boolean,
) {
  const wet = rain >= MARKET.rain ? MARKET.wet : 1,
    seen = new Set<MarketRow>();
  for (const { marketLines } of lives)
    for (const row of marketLines.values()) {
      if (seen.has(row)) continue;
      seen.add(row);
      row.full = today ? shoppersAt(row.row, minutes, weekday) * wet : 0;
    }
}

const newWay = (link: Link, row: StallRow): MarketWay => {
  const spots: Spot[] = [];
  for (let at = 0; at < link.length; at += MARKET.spots) spots.push({ at, ...pointOn(link, at) });
  return {
    ...{ link, row, half: link.width / 2, fronts: [], gates: [], spots, folk: [], cars: [] },
    ...{ shown: new Uint8Array(spots.length), many: 0, fresh: [], closed: false, stale: true, owed: 0 },
  }; // prettier-ignore
};

/** Whether people only stroll there: out for the evening, or with nothing to buy. */
const strolls = ({ row, fronts }: MarketWay) => !fronts.length || !!strollOf(row);

/** Whether it is the same piece of a street, from the same corner on. */
const same = (a: Link, b: Link) =>
  a.id === b.id &&
  a.points.length === b.points.length &&
  a.points.every((v, i) => Math.abs(v - b.points[i]!) < 0.01);

/** Which of a street's spots somewhere along it belongs to. */
const spotOf = ({ spots }: MarketWay, at: number) =>
  clamp(Math.floor(at / MARKET.spots), 0, spots.length - 1);

/** Places all along a street to look out from, on the side of its view. */
function viewsOf({ link, half, row }: MarketWay): Front[] {
  const view = strollOf(row)?.view;
  if (!view) return [];
  const { every, off } = MARKET.view;
  const views: Front[] = [];
  for (let at = every / 2; at < link.length; at += every) {
    const side = sideOf(view, pointOn(link, at));
    views.push({ at, off: side * (half + off), side, hours: [0, 24 * 60] });
  }
  return views;
}

/** Where one stands at each of the stalls along a street, and to look; who stands at one goes on doing so. */
function frontsOf(way: MarketWay, stalls: readonly (Point & { stall: Stall })[]): Front[] {
  const { link, half, fronts } = way;
  const views = fronts.filter(({ stall }) => !stall);
  const had = new Map(fronts.map((front) => [front.stall, front]));
  const selling = stalls.flatMap((at) => {
    const { stall } = at,
      spot = nearestOn(link, at, half + 3);
    if (!spot?.off) return [];
    const side = spot.off > 0 ? 1 : -1,
      off = side * clamp(Math.abs(spot.off) - MARKET.front, MARKET.middle, half);
    const { taken } = had.get(stall) ?? {};
    const front: Front = had.get(stall) ?? { stall, at: 0, off, side, hours: stall.hours! };
    return [Object.assign(front, { at: spot.at, off, side, taken })];
  });
  return [...selling, ...(views.length ? views : viewsOf(way))];
}

/** The doors along a street, between two stalls and not through one. */
function gatesOf({ link, half, fronts }: MarketWay, { ground }: CrowdNet): Gate[] {
  const gates: Gate[] = [];
  for (let at = MARKET.doors / 2; at < link.length; at += MARKET.doors)
    for (const side of [1, -1] as const) {
      if (fronts.some((f) => f.stall && f.side === side && Math.abs(f.at - at) < MARKET.gap))
        continue;
      const { x, y, hx, hy } = pointOn(link, at),
        [ox, oy] = [-hy * side, hx * side],
        out = half + 0.4;
      const door = doorFrom({ x: x + ox * out, y: y + oy * out }, { x: ox, y: oy }, ground, MARKET.door); // prettier-ignore
      if (door) gates.push({ ...door, at, off: side * (half - MARKET.edge) });
    }
  return gates;
}

/** Looks which part of a street is in view, or near it. */
function looks(way: MarketWay, view: View, asks: boolean) {
  const { spots, shown, fresh, link } = way,
    inside = view.meets(link.box, MARKET.beyond);
  fresh.length = 0;
  if (!inside && !way.many) return;
  way.many = 0;
  for (let i = 0; i < spots.length; i++) {
    const is = inside && view.near(spots[i]!, MARKET.beyond);
    if (is && !shown[i]) fresh.push(i);
    shown[i] = +is;
    way.many += +is;
  }
  if (!view.closed) way.closed = false;
  else if (asks || fresh.length) way.closed = spots.some((spot, i) => shown[i] && view.closed!(spot)); // prettier-ignore
}

/** How many shoppers belong in the part that is in view. */
const wanted = (
  { row, many, closed }: MarketWay,
  { minutes, weekday }: MarketSigns,
  wet: boolean,
) =>
  !many || closed
    ? 0
    : ((many * MARKET.spots) / 100) *
      row.shoppers!.per_100m *
      shoppersAt(row, minutes, weekday) *
      (wet ? MARKET.wet : 1);

/** Most keep to the right of their way, and on a street that isn't theirs, to its edges. */
function keepsTo({ half, row, link }: MarketWay, dir: number, share: number, at = 0): number {
  const stroll = strollOf(row);
  if (!stroll) return dir * between([-0.3, 0.75], share) * half;
  const across = (share * 7) % 1,
    { view } = stroll;
  if (!view) return (share < 0.7 ? dir : -dir) * (half + between(MARKET.verge, across));
  const side = sideOf(view, pointOn(link, at));
  return share < MARKET.view.side
    ? side * (half + between(MARKET.verge, across))
    : -side * (half + between(row.side ? MARKET.past : MARKET.verge, across));
}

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
function carsOn({ link, half, spots, shown }: MarketWay, traffic: Traffic): Car[] {
  const cars: Car[] = [],
    seen = new Set<Driven>();
  // It is asked for 45 m to either side.
  for (let i = 0; i < spots.length; i++) {
    if (!shown[i]) continue;
    for (const one of traffic(spots[Math.min(i + 14, spots.length - 1)]!)) {
      if (seen.has(one)) continue;
      seen.add(one);
      const spot = nearestOn(link, one, half + 1);
      const goes = spot && one.hx * spot.hx + one.hy * spot.hy;
      if (!goes || Math.abs(goes) < 0.6) continue;
      const { at, off } = spot;
      cars.push({ at, off, dir: Math.sign(goes), v: one.v, long: one.length, wide: one.width });
    }
    i += 27;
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
