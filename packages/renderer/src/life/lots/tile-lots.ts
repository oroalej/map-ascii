/**
 * The parking lots of one tile: how many cars they have at this hour, and whose turn it is to come or
 * to go. What those do then is up to each of them (errand.ts).
 */
import type { EmojiMood } from '@atlas/shared';
import { PARKED, type Activity } from '../config';
import { stopBefore, type MotionLimit } from '../motion';
import { pointInside, type Point } from '../occupancy';
import type { LngLatBounds } from '../procession';
import type { Mover, TileLife, WorldGroundGuard } from '../simulate';
import { VEHICLES } from '../vehicles';
import type { LotBubbles } from './bubbles';
import { Coming } from './coming';
import { givesWay, shares, stopsWithin, takesTurns } from './crossings';
import { DRIVERS, LotDrivers } from './drivers';
import { easeTo, PACE, type Errand } from './errand';
import { Going } from './going';
import { bodyOf, fullness, LotState, SHUTS } from './lot-state';
import type { LotPeople } from './people';
import { dirOf, LotRoutes, type Choice, type LotPlace } from './routes';
import { Seeking, waitsAt } from './seeking';
import { LotStreets } from './streets';
import type { LotCar, LotPlan, LotTraffic, LotWorld } from './types';
import { LotView } from './view';
import type { Yard } from './yard';

/** Times in s, distances in m. */
export const LOTS = {
  /** Between two cars that come or go at a lot of a hundred bays by day, and how it is at others. */
  every: 7.5,
  size: 0.65,
  /** Never more at once than this, and one more for each so many bays. */
  most: 3,
  per: 18,
  /** So many cars more or fewer than the hour wants are nothing to act on. */
  give: 3,
  /** Another hour than a moment ago: the lots are as full as that has them. */
  jump: 0.04,
  /** A full lot of a mall has one car going round for each so many bays, `rounds` at most, and as they
   * come and go so many more are on their way to it. */
  round: 35,
  rounds: 4,
  more: 3,
  /** Nobody leaves such a lot, for so long, if that had fewer than this share of them go round. */
  goes: { share: 0.6, within: 40 },
  /** The last few bays, as a share of all, are for those who go round as well. */
  last: 0.02,
  /** This often one is looked for who could come. */
  asks: 0.7,
  calls: 3,
  /** How far beyond the view cars still come and go, and how often the other lots are looked at. */
  about: 60,
  idle: 2,
  /** While a lot is first seen: whoever goes has been at their car already. */
  opens: 25,
  /** How long the doors of a car are open. */
  doors: 1.2,
  /** A car that waits for a bay has the lot behind it for one more, and no crossing near. */
  behind: 7,
  crossing: 2.5,
  /** From this far on a crossing is kept for a car on the lot. */
  books: 9,
} as const;

/** What all tiles' lots have in common. */
export type Shared = {
  readonly world: LotWorld;
  readonly people: LotPeople;
  readonly bubbles: LotBubbles;
  /** Who is up to something, by the vehicle or the parked car. */
  readonly busy: Map<object, Errand>;
  /** Cars whose doors are open, and until when on the lots' clock. */
  readonly open: Map<LotCar, number>;
  /** Who left a lot, and when. */
  readonly left: WeakMap<Mover, number>;
};

export class TileLots implements LotTraffic, Yard {
  readonly lots: readonly LotState[];
  readonly world: LotWorld;
  readonly people: LotPeople;
  readonly streets: LotStreets;
  readonly routes: LotRoutes;
  readonly drivers: LotDrivers;
  private readonly view: LotView;
  private readonly errands = new Set<Errand>();
  /** The streets with bays on them or in a lot. */
  private readonly lines = new Set<number>();
  private evened = 0;

  constructor(
    readonly life: TileLife,
    readonly plan: LotPlan,
    private readonly shared: Shared,
  ) {
    const { world, people, bubbles } = shared;
    this.world = world;
    this.people = people;
    this.lots = plan.lots.map((lot) => new LotState(lot, life));
    this.view = new LotView(life);
    this.streets = new LotStreets(life, world, people);
    this.routes = new LotRoutes(life, this.view, this.streets, () => this.clock);
    this.drivers = new LotDrivers(
      ...([life, world, this.view, this.routes, this.streets] as const),
      (from, to) => {
        world.handOver(from, to);
        bubbles.pass(from, to);
      },
      this.lots.reduce((sum, { spots }) => sum + spots.length, 0),
      shared.left,
    );
    for (const { lot } of this.lots)
      for (const { line } of [...lot.aisles, ...lot.bays]) this.lines.add(line);
  }
  get clock() {
    return this.world.clock();
  }

  /** The cars that always stood on its lots leave them to those that come and go, or to terminals. */
  takeOver(yards?: (at: Point) => boolean) {
    const { life } = this,
      { perMeter } = life;
    const { roads } = life.roadTerrain.access;
    const stays = life.parked.filter(
      (car) =>
        car.slot !== 'lot' ||
        !(
          this.plan.lots.some(({ outline }) => pointInside(car, outline)) ||
          yards?.(car) ||
          // Nor does any stand on a street, where a lot has one that its mapped bays forgot about.
          roads.hits([bodyOf(car, car.vehicle, perMeter)])
        ),
    );
    life.parked.splice(0, Infinity, ...stays);
  }

  /** The tile is out of view, and nothing on it moves. */
  rest() {
    for (const lot of this.lots) this.stop(lot);
  }
  /** Nobody parks here any more. */
  close() {
    this.rest();
    for (const lot of this.lots) for (const spot of [...lot.spots, ...lot.still]) lot.clear(spot);
    delete this.life.lots;
  }

  /** As full as this hour has them: at once if nobody saw the time go by. */
  fill(levels: Activity | undefined) {
    for (const lot of this.lots) {
      const level = fullness(lot.lot, levels),
        before = lot.level;
      if (level === before) continue;
      lot.level = level;
      if (before !== undefined && Math.abs(level - before) <= LOTS.jump) continue;
      this.stop(lot);
      this.adjust(lot);
      lot.since = undefined;
    }
  }

  /** Puts cars in free bays, or takes some out, until there are as many as the hour wants. */
  private adjust(lot: LotState, most = Infinity) {
    let more = Math.trunc(lot.target - lot.count());
    for (const spot of lot.spots) {
      if (more <= 0 || most <= 0) break;
      if (!lot.isFree(spot, this.clock) || this.stoodOn(spot.bay)) continue;
      lot.place(spot, lot.usual(spot));
      more--;
      most--;
    }
    for (let i = lot.spots.length - 1; i >= 0 && more < 0 && most > 0; i--) {
      const spot = lot.spots[i]!;
      if (!spot.car || spot.kept) continue;
      lot.clear(spot);
      more++;
      most--;
    }
    // The bays nobody is seen to drive to change when nobody looks.
    if (most === Infinity)
      for (const spot of lot.still) {
        const wanted = spot.bay.share < lot.level!;
        if (!wanted && spot.car) lot.clear(spot);
        else if (wanted && !spot.car && !this.stoodOn(spot.bay)) lot.place(spot, lot.usual(spot));
      }
  }
  /** Whether anybody stands within so many metres of a bay. */
  private stoodOn(bay: Point, metres = 2.4): boolean {
    const { movers, gatherers, stalls, perMeter } = this.life,
      reach = metres * perMeter;
    return [movers, gatherers, stalls].some((all: readonly Point[]) =>
      all.some(({ x, y }) => Math.abs(x - bay.x) < reach && Math.abs(y - bay.y) < reach),
    );
  }

  /** Ground that is suddenly something else's, a crown of a tree next door or a cart, has no bays. */
  private mend() {
    const there = new Set<object>(this.life.residentParked());
    for (const { spots, still } of this.lots)
      for (const spot of [...spots, ...still])
        if (spot.car && !there.has(spot.car)) {
          delete spot.car;
          spot.shut = this.clock + SHUTS;
        }
  }

  /** What goes on at a lot is over, as if it had been seen to its end; `turning` cars as well. */
  private stop(lot: LotState, turning = true) {
    for (const errand of this.errands)
      if (errand.lot === lot && (turning || !(errand.owner as Mover).offRoad)) errand.end();
    this.sweep();
    lot.wanted = 0;
  }
  private sweep() {
    const { busy } = this.shared;
    for (const errand of this.errands)
      if (errand.over) {
        this.errands.delete(errand);
        if (busy.get(errand.owner) === errand) busy.delete(errand.owner);
      }
  }

  limit(m: Mover, dt: number, brake: number, out: MotionLimit) {
    if (!m.vehicle) return;
    const { life, streets } = this,
      { perMeter } = life;
    const crossings = this.world.crossings?.();
    if (m.offRoad) return crossings && shares(crossings, m, 0);
    const errand = this.shared.busy.get(m);
    errand?.limit(dt, brake, out);
    if (!streets.quiet) streets.limit(m, dt, brake, out);
    let books = errand?.stops ? 0 : Infinity;
    // People cross other streets too on their way.
    this.people.limit(life, m, dt, brake, out);
    if (this.lines.has(m.line)) {
      const at = streets.along(m) * perMeter;
      if (this.lots.some((lot) => lot.holds(m.line, at))) {
        easeTo(m, PACE.lot * perMeter, dt, brake, out);
        books = Math.min(books, LOTS.books * perMeter);
      }
    }
    if (!crossings) return;
    if (books < Infinity) shares(crossings, m, books);
    takesTurns(crossings, m, perMeter, this.clock);
    const room = this.lines.has(m.line) ? givesWay(crossings, m, perMeter) : undefined;
    if (room === undefined) return;
    out.target = Math.min(out.target, stopBefore(room, 0, brake * 0.8));
    out.cap = Math.min(out.cap, room / dt);
  }

  /**
   * Whether one stops before a crossing on the way to the tile's edge, `room` ahead in tile units. It
   * books no place beyond that edge then: where the edge runs through the crossing, whoever has the
   * turn couldn't get by.
   */
  waits(m: Mover, room: number): boolean {
    const crossings = this.world.crossings?.();
    if (!crossings || !m.vehicle || m.emergency || m.offRoad) return false;
    const { perMeter } = this.life;
    return (
      stopsWithin(crossings, m, room - (VEHICLES[m.vehicle].length / 2) * perMeter) ||
      (this.lines.has(m.line) && givesWay(crossings, m, perMeter) !== undefined)
    );
  }

  step(
    dt: number,
    guard: WorldGroundGuard,
    zoom: number | undefined,
    bounds: LngLatBounds | undefined,
  ) {
    const { lots, streets, routes, view, errands } = this;
    routes.roads.prepare();
    streets.guard = guard;
    view.look(bounds);
    if (errands.size) {
      for (const errand of errands) if (!errand.over) errand.step(dt);
      this.sweep();
    }
    const close = zoom === undefined || zoom >= PARKED.zoom.min;
    for (const lot of lots) {
      if (lot.level === undefined) continue;
      if (close && this.plays(lot)) this.goesOn(lot);
      else this.follows(lot);
    }
    if (this.clock >= this.evened) {
      this.evened = this.clock + LOTS.idle;
      this.mend();
      this.drivers.even(lots, this.isBusy);
    }
    streets.guard = undefined;
  }
  private readonly isBusy = (m: Mover) => this.shared.busy.has(m);

  private plays(lot: LotState): boolean {
    return (
      this.world.owns(this.life, lot.lot.middle) &&
      lot.spots.some(({ bay }) => this.view.has(bay, LOTS.about))
    );
  }

  /** Nobody sees it: it is as full as it should be, without any coming and going. */
  private follows(lot: LotState) {
    lot.since = undefined;
    if (this.clock < lot.looks) return;
    lot.looks = this.clock + LOTS.idle;
    this.stop(lot, false);
    this.adjust(lot);
  }

  /** Cars come and go, one now and then. */
  private goesOn(lot: LotState) {
    const { clock } = this,
      { rng } = lot,
      { length } = lot.spots;
    if (lot.since === undefined) {
      lot.since = clock;
      lot.next = clock + 1 + 2 * rng();
      this.opens(lot);
    }
    const errands = [...this.errands].filter((errand) => errand.lot === lot);
    const off = lot.target - lot.count(),
      rounds = this.rounds(lot);
    const seeks = errands.filter((errand): errand is Seeking => errand instanceof Seeking),
      round = seeks.filter(({ goesRound }) => goesRound).length;
    // At a full lot some always go round for a bay, and are seen to before one is free.
    const lets =
      !rounds ||
      round - errands.filter((errand) => errand instanceof Going).length >
        rounds * LOTS.goes.share ||
      clock - lot.left > LOTS.goes.within;
    // Time runs faster than cars drive: some are there, or gone, before anyone saw them move.
    if (Math.abs(off) > Math.max(2 * LOTS.give, 0.08 * length) && clock >= lot.looks) {
      lot.looks = clock + 0.25;
      this.adjust(lot, Math.ceil(Math.abs(off) / 8));
    }
    if (clock >= lot.next) {
      const early = clock - lot.since < LOTS.opens;
      const every = LOTS.every * (100 / length) ** LOTS.size * (early ? 0.6 : 1);
      lot.next = clock + (every * (0.6 + 0.8 * rng())) / Math.min(1, 0.25 + lot.level!);
      const most = LOTS.most + length / LOTS.per;
      const comes = rng() < 0.5 + off / (2 * LOTS.give);
      if (comes && !rounds && !lot.isFull(clock)) lot.wanted = Math.min(most / 2, lot.wanted + 1);
      else if ((!comes || off < 1) && errands.length < most && lets) {
        lot.left = clock;
        this.go(lot, early);
      }
    }
    if (clock < lot.asks) return;
    lot.asks = clock + LOTS.asks;
    const wants = rounds
      ? seeks.length < rounds + LOTS.more && round < rounds
      : lot.wanted > 0 && !lot.isFull(clock);
    if (!wants) return;
    if (rounds ? this.seek(lot) : this.come(lot)) lot.wanted = Math.max(0, lot.wanted - 1);
    // Nobody about who could: somebody else sets out for it, but not one right after the other.
    else if (this.drivers.call(lot)) lot.asks = clock + LOTS.calls;
  }

  /** How many go round a lot for a bay at once: none if there are more than a few left. */
  private rounds(lot: LotState): number {
    if (lot.lot.kind !== 'mall' || !lot.round.size) return 0;
    if (!lot.isFull(this.clock, Math.ceil(LOTS.last * lot.spots.length))) return 0;
    return Math.min(LOTS.rounds, Math.max(1, Math.round(lot.spots.length / LOTS.round)));
  }

  /** As a lot comes into view cars are about to park already, or go round if it is full. */
  private opens(lot: LotState) {
    const { life, routes, drivers } = this,
      { rng } = lot;
    const pick = <T>(all: readonly T[]) => all[Math.floor(rng() * all.length)];
    const codes = [...lot.round];
    for (let left = this.rounds(lot), tries = 3 * left; left > 0 && tries > 0; tries--) {
      const code = pick(codes)!,
        on = rng() * life.lineLength(code >> 1);
      const to: LotPlace = { line: code >> 1, dir: dirOf(code), along: on / life.perMeter };
      const m = lot.holds(to.line, on) && drivers.drives(lot, to);
      if (!m) continue;
      routes.goRound(m, lot, new Map());
      this.begin(new Seeking(this, lot, m, to));
      left--;
    }
    for (let left = Math.min(2, Math.ceil(lot.spots.length / 40)); left > 0; left--) {
      const spot = pick(
        lot.spots.filter(
          (free) =>
            lot.isFree(free, this.clock) && this.view.has(free.bay) && !this.stoodOn(free.bay, 7),
        ),
      );
      const way = { dir: rng() < 0.5 ? 1 : -1, tail: rng() < 0.2 } as const;
      if (!spot || !lot.open(spot, way)) continue;
      const along = lot.gate(spot, way) - way.dir * (12 + 20 * rng());
      const m = drivers.drives(lot, { line: spot.bay.line, dir: way.dir, along });
      if (m) this.begin(new Coming(this, lot, m, spot, way));
    }
  }

  /** Somebody goes back to their car and leaves; `fetched`, they are there already. */
  private go(lot: LotState, fetched: boolean) {
    const cars = lot.spots.filter(
      (spot) =>
        spot.car &&
        !spot.kept &&
        (spot.stays ?? 0) <= this.clock &&
        !this.world.held(spot.car) &&
        this.view.has(spot.bay) &&
        lot.out(spot).some((way) => lot.open(spot, way, true)),
    );
    const spot = cars[Math.floor(lot.rng() * cars.length)];
    if (spot?.car && this.life.parked.includes(spot.car))
      this.begin(new Going(this, lot, spot, spot.car, fetched));
  }

  /** Whoever is nearest of a few who drive about there parks. */
  private come(lot: LotState): boolean {
    let best: { m: Mover; choice: Choice } | undefined;
    for (const m of this.drivers.about(lot, this.isBusy)) {
      const choice = this.routes.find(m, lot, DRIVERS.reach);
      if (choice && (!best || choice.metres < best.choice.metres)) best = { m, choice };
    }
    if (!best) return false;
    const { spot, way } = best.choice;
    this.begin(new Coming(this, lot, best.m, spot, way));
    const along = lot.gate(spot, way);
    this.routes.lead(best.m, lot, { line: spot.bay.line, dir: way.dir, along });
    return true;
  }

  /** The same, for a full lot: one goes there and round it. */
  private seek(lot: LotState): boolean {
    let best: { m: Mover; to: LotPlace & { at: number } } | undefined;
    for (const m of this.drivers.about(lot, this.isBusy, true)) {
      const to = this.routes.into(m, lot, DRIVERS.reach);
      if (to && (!best || to.at < best.to.at)) best = { m, to };
    }
    if (!best) return false;
    this.begin(new Seeking(this, lot, best.m, best.to));
    this.routes.lead(best.m, lot, best.to);
    return true;
  }

  offer(going: Going): Seeking | undefined {
    const { lot, spot } = going,
      { bay } = spot,
      { life } = this,
      { perMeter } = life;
    let best: { seeking: Seeking; to: LotPlace } | undefined,
      least = Infinity;
    for (const seeking of this.errands) {
      if (!(seeking instanceof Seeking) || seeking.lot !== lot || !seeking.roams) continue;
      const stops = this.routes.round(seeking.owner, lot, bay.line);
      for (const { code, along: from, at } of stops) {
        const dir = dirOf(code);
        if (!lot.open(spot, { dir, tail: false })) continue;
        const along = waitsAt(lot, spot, dir, going.leaves(dir));
        const holds = [along, along - dir * LOTS.behind].every((on) =>
          lot.holds(bay.line, on * perMeter),
        );
        if (!holds || life.junctionIndex.near(bay.line, along * perMeter, LOTS.crossing * perMeter))
          continue;
        const metres = at + (along - from / perMeter) * dir;
        if (metres < 2 || metres >= least) continue;
        [least, best] = [metres, { seeking, to: { line: bay.line, dir, along } }];
      }
    }
    if (!best) return;
    best.seeking.claim = { ...best.to, going };
    this.routes.lead(best.seeking.owner, lot, best.to);
    return best.seeking;
  }

  crosses(seeking: Seeking) {
    const { owner: m, lot, last } = seeking;
    for (const { lots, movers } of this.world.tiles()) {
      if (!(lots instanceof TileLots) || lots === this || !movers.includes(m)) continue;
      if (!lots.receives(seeking)) lot.leadsOut(last);
      return;
    }
  }
  /** Goes on with one that came over from the next tile, if its street is part of a lot like that. */
  private receives(seeking: Seeking): boolean {
    const m = seeking.owner,
      code = m.line * 2 + (m.dir === 1 ? 0 : 1),
      at = this.streets.along(m) * this.life.perMeter;
    const lot = this.lots.find((one) => one.round.has(code) && one.holds(m.line, at));
    if (lot) this.begin(seeking.goesOnIn(this, lot));
    return !!lot;
  }

  begin(errand: Errand) {
    this.errands.add(errand);
    this.shared.busy.set(errand.owner, errand);
  }
  rekey(errand: Errand, from: object, to: object) {
    this.shared.busy.delete(from);
    this.shared.busy.set(to, errand);
  }
  doors(car: LotCar) {
    this.shared.open.set(car, this.clock + LOTS.doors);
  }
  feels(m: Mover, mood: EmojiMood) {
    this.shared.bubbles.feels(m, mood, this.world.emojiClock());
  }
}
