/** Which streets take a car to a bay, round a full lot, and out of it again. Metres. */
import { kinematicsOf } from '../config';
import type { Pose } from '../curves';
import { hashString, sample } from '../random';
import type { Mover, TileLife } from '../simulate';
import { PACE } from './errand';
import type { LotState, Spot, Way } from './lot-state';
import type { RoadAhead } from '../hailing';
import { LotRoads, probe } from './roads';
import type { LotStreets } from './streets';
import type { LotView } from './view';

const ROUTES = {
  /** So far ahead drivers see for themselves which streets there are. */
  sees: 130,
  /** Out of a lot, and on the way to one again after a wrong turn. */
  out: 300,
  most: 570,
  /** Farther out of view than this nothing moves (LifeWorld steps what is near). */
  moves: 90,
  /** A share of the cars backs in. */
  backs: 0.24,
} as const;
const SEED = hashString('parking-lots/ways');

/** A bay a car can get to, how, and how far it is to where it turns in. */
export type Choice = { spot: Spot; way: Way; metres: number };
export type LotPlace = { line: number; dir: 1 | -1; along: number };

export class LotRoutes {
  readonly roads: LotRoads;
  constructor(
    private readonly life: TileLife,
    private readonly view: LotView,
    private readonly streets: LotStreets,
    private readonly now: () => number,
  ) {
    this.roads = new LotRoads(life);
  }

  /** The lane of a street, facing `dir`; `offset` m right of its middle, or where cars usually are. */
  lane(line: number, dir: 1 | -1, along: number, offset?: number): Pose {
    const { life } = this;
    const m = life.placeSeed(probe(line, dir), Math.max(0, along * life.perMeter))!;
    const by = (offset ?? life.offsetOf(m)) * life.perMeter;
    return { x: m.x - m.hy * by, y: m.y + m.hx * by, hx: m.hx, hy: m.hy };
  }

  /** The way to a lot, if things move all along it. */
  toward(lot: LotState, m: Mover): RoadAhead | undefined {
    const { life } = this;
    const way = this.roads.toward(lot, m);
    const moves = way?.route.every((code) =>
      this.view.has(
        life.pointAt(code >> 1, code & 1 ? life.lineLength(code >> 1) : 0),
        ROUTES.moves,
      ),
    );
    return moves ? way : undefined;
  }

  /** The streets a car can get to on its way to a lot, nearest first. */
  private ahead(m: Mover, lot: LotState, reach: number): readonly RoadAhead[] {
    const { scenes } = this.life;
    const near = scenes.roadsAhead(m, Math.min(reach, ROUTES.sees));
    if (near.some(({ code }) => lot.byLine.has(code >> 1))) return near;
    const way = this.toward(lot, m);
    if (!way || way.at > reach) return [];
    const there = this.life.placeSeed(probe(way.code >> 1, dirOf(way.code)), way.along);
    if (!there) return [];
    return scenes.roadsAhead(there, ROUTES.sees).map(({ route, at, ...road }) => ({
      ...road,
      at: way.at + at,
      route: [...way.route, ...route],
    }));
  }

  /** Has a car drive to a place, if its way can still get there: how far it is. */
  lead(m: Mover, lot: LotState, { line, dir, along }: LotPlace): number | undefined {
    const { scenes, perMeter } = this.life;
    for (const road of this.ahead(m, lot, ROUTES.most)) {
      const on = (along - road.along / perMeter) * dir;
      if (road.code >> 1 !== line || dirOf(road.code) !== dir || on < 0) continue;
      scenes.takeRoad(m, road);
      return road.at + on;
    }
    return;
  }

  /** The best free bay a car can get to within `reach`; `inside`, without leaving the lot. */
  find(m: Mover, lot: LotState, reach: number, inside = false): Choice | undefined {
    const { life, view } = this,
      { perMeter } = life,
      now = this.now();
    const v = (m.v ?? m.speed) / perMeter;
    const brakes = (v * v) / (2 * kinematicsOf(m.vehicle).brake * PACE.ease) + 1.5;
    const seen = lot.spots.some((spot) => lot.isFree(spot, now) && view.has(spot.bay));
    let best: Choice | undefined,
      least = Infinity;
    for (const { code, along, at, route } of this.ahead(m, lot, reach)) {
      if (inside && !route.every((next) => lot.round.has(next))) continue;
      const dir = dirOf(code);
      for (const spot of lot.byLine.get(code >> 1) ?? []) {
        if (!lot.isFree(spot, now) || (seen && !view.has(spot.bay))) continue;
        const from = along / perMeter;
        const way = this.wayFrom(m, lot, spot, dir, from + dir * Math.max(0, brakes - at));
        if (!way) continue;
        const metres = at + (lot.gate(spot, way) - from) * dir;
        // Near the door, near where it is, and not all to the same corner.
        const cost =
          metres / 80 + spot.bay.share + 0.6 * sample(spot.seed ^ (m.routing?.seed ?? 0), 0, SEED);
        if (cost < least) [least, best] = [cost, { spot, way, metres }];
      }
    }
    return best;
  }
  /** Nose first, or for those who like to, tail first; as there is room from `from` m on. */
  private wayFrom(m: Mover, lot: LotState, spot: Spot, dir: 1 | -1, from: number) {
    const ways = [false, true]
      .map((tail): Way => ({ dir, tail }))
      .filter((way) => (lot.gate(spot, way) - from) * dir >= 0 && lot.open(spot, way));
    const backs = sample(m.routing?.seed ?? 0, 2, SEED) < ROUTES.backs;
    return ways.find(({ tail }) => tail === backs) ?? ways[0];
  }
  /** How a car that stands before a bay, or near it, gets into it. */
  wayInto(m: Mover, lot: LotState, spot: Spot): Way | undefined {
    return m.line === spot.bay.line
      ? this.wayFrom(m, lot, spot, m.dir, this.streets.along(m) + m.dir * 0.2)
      : this.find(m, lot, ROUTES.sees, true)?.way;
  }

  /** Where on a lot's own streets a car can start to go round. */
  into(m: Mover, lot: LotState, reach: number): (LotPlace & { at: number }) | undefined {
    const { perMeter } = this.life;
    for (const { code, along, at, route } of this.ahead(m, lot, reach)) {
      // One that is about to leave the lot again is let go.
      if (!route.length && this.leaves(m, lot)) return;
      const line = code >> 1,
        dir = dirOf(code);
      // A little way into the street: its very end may be outside.
      const on = along / perMeter + dir * 2;
      if (lot.round.has(code) && lot.holds(line, on * perMeter))
        return { line, dir, along: on + dir, at };
    }
    return;
  }

  /** The times it comes to a street of the lot on its way round it, nearest first. */
  round(m: Mover, lot: LotState, line: number): RoadAhead[] {
    return this.life.scenes
      .roadsAhead(m, ROUTES.sees)
      .filter(({ code, route }) => code >> 1 === line && route.every((on) => lot.round.has(on)));
  }

  /** Sends a car on round the lot, where it was longest ago. */
  goRound(m: Mover, lot: LotState, seen: ReadonlyMap<number, number>) {
    const next = this.next(m)
      .filter((road) => goesRound(road, lot))
      .map((road) => ({ road, at: seen.get(road.code >> 1) ?? -1, by: lot.rng() }))
      .sort((a, b) => a.at - b.at || a.by - b.by)[0];
    if (next) this.life.scenes.takeRoad(m, next.road);
  }
  /** The streets that go on from the end of the one it is on. */
  private next(m: Mover) {
    const { life } = this;
    const at = this.streets.along(m),
      length = life.lineLength(m.line) / life.perMeter;
    return life.scenes
      .roadsAhead(m, (m.dir === 1 ? length - at : at) + 0.1)
      .filter(({ route }) => route.length === 1);
  }
  private leaves(m: Mover, lot: LotState): boolean {
    const next = this.next(m);
    return !!next.length && !next.some((road) => goesRound(road, lot));
  }

  /** The nearest street that is not in the lot, the way someone goes. */
  private exit(m: Mover, lot: LotState) {
    return this.life.scenes
      .roadsAhead(m, ROUTES.out)
      .find(({ code, along }) => !lot.holds(code >> 1, along));
  }
  leadOut(m: Mover, lot: LotState) {
    const road = this.exit(m, lot);
    if (road?.route.length) this.life.scenes.takeRoad(m, road);
  }
  /** Which way along its street gets a car out of the lot soonest. */
  outward(lot: LotState, spot: Spot, ways: readonly Way[]): 1 | -1 | undefined {
    let least = Infinity,
      best: 1 | -1 | undefined;
    for (const way of ways) {
      const gate = lot.gate(spot, way, true) * this.life.perMeter;
      const there = this.life.placeSeed(probe(spot.bay.line, way.dir), gate);
      const at = there && this.exit(there, lot)?.at;
      if (at !== undefined && at < least) [least, best] = [at, way.dir];
    }
    return best;
  }
}

/** Which way along its street a code goes. */
export const dirOf = (code: number): 1 | -1 => (code & 1 ? -1 : 1);

const goesRound = ({ code, along }: RoadAhead, lot: LotState) =>
  lot.round.has(code) && lot.holds(code >> 1, along);
