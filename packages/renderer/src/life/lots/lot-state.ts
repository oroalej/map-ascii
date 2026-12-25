/**
 * A lot and who stands in its bays: as many as the hour says, the same ones for every visitor who comes
 * at that hour, and from then on whoever drives in and out.
 */
import { EXTENT, MERCATOR_METERS } from '../../raster/tile-space';
import { DEFAULT_ROAD_WIDTH_M, laneOffset, type Activity } from '../config';
import type { Pose } from '../curves';
import { inTile } from '../geometry';
import { placeSeed } from '../lights';
import { bodiesOverlap, type Body } from '../occupancy';
import { hashString, random, sample } from '../random';
import type { TileLife } from '../simulate';
import { VEHICLES, type CraftType } from '../vehicles';
import { probe } from './roads';
import type { Bay, Lot, LotCar } from './types';
import { leadFor, poseOn, trackBetween } from './turns';

/** Who parks: this share of the bays has a motorcycle, and this share of the cars backed in. */
const PARKS = { motorcycle: 0.09, tail: 0.18 } as const;
/** A bay whose ground was taken, or in the way of others, is tried again after so long, s. */
export const SHUTS = 120;
/** As full as this where nobody says how full it is at this hour. */
const USUAL = 0.65;
const TURN = {
  /** A lane's pose is that of the road only so far from its ends, m. */
  end: 2.5,
  /** The outline of a lot is often drawn a little inside the street round it, m. */
  edge: 1.5,
  /** What is left of a street beyond that, up to where it meets others, is the lot's as well, m. */
  rest: 10,
  /** Where a car turns it may brush others by as much as the ink of a cell hides, m. */
  brush: 0.2,
  /** The lane a car keeps to on a street of one lane each way. */
  lane: 0.9,
} as const;

/** A way into a bay or out of it: which way along its street, and whether the tail is in first. */
export type Way = { readonly dir: 1 | -1; readonly tail: boolean };
const DIRECTIONS = [1, -1] as const;

/** A bay, who stands in it, and who is on the way into it or out of it. */
export type Spot = {
  readonly bay: Bay;
  /** From where it is in the world. */
  readonly seed: number;
  car?: LotCar;
  kept?: { readonly comes: boolean };
  /** Until when, on the lots' clock, nobody gets in: something else has the ground. */
  shut?: number;
  /** And until when whoever stands there doesn't try to get out: they just couldn't. */
  stays?: number;
  /** The ways in, and out, that were tried on the ground: whether there is room to turn. */
  readonly ways: Map<number, boolean>;
};

/** The pose of a car in a bay, its nose or its tail in first. */
export const poseIn = ({ x, y, hx, hy }: Bay, tail: boolean): Pose =>
  tail ? { x, y, hx: -hx, hy: -hy } : { x, y, hx, hy };
/** Whether a car in a bay backed into it. */
export const backedIn = ({ hx, hy }: Bay, car: Pose): boolean => hx * car.hx + hy * car.hy < 0;

/** The body of a vehicle, in metres of its tile. */
export const bodyOf = ({ x, y, hx, hy }: Pose, vehicle: CraftType, perMeter: number): Body => ({
  ...{ x: x / perMeter, y: y / perMeter, hx, hy },
  ...{ length: VEHICLES[vehicle].length, width: VEHICLES[vehicle].width },
});

/** How full a lot is at this hour, 0-1. */
export const fullness = ({ kind }: Lot, levels: Activity | undefined): number => {
  const parking = levels?.parking;
  if (!parking) return USUAL;
  return kind === 'mall' ? (parking.mall ?? parking.lot) : parking.lot;
};

export class LotState {
  /** The first to be taken first. */
  readonly spots: readonly Spot[];
  /** Those nobody drives in or out of here: cars stand in them, or they don't. */
  readonly still: readonly Spot[];
  readonly byLine = new Map<number, Spot[]>();
  readonly perMeter: number;
  /** Its own chance: moves nothing else. */
  readonly rng: () => number;
  /** How full this hour wants it, 0-1; not yet known at first. */
  level: number | undefined;
  /** Since when it is in view, on the lots' clock, when the next car comes or goes, and how many are
   * still looked for. */
  since: number | undefined;
  next = 0;
  wanted = 0;
  /** When somebody last went back to their car. */
  left = -Infinity;
  /** When somebody is looked for again who could come, and whether it is as full as it should be. */
  asks = 0;
  looks = 0;
  /** The stretches of streets in it, by line, tile units along them. */
  private readonly inside: readonly { line: number; from: number; to: number }[];
  /** Which ways of its streets lead on in the lot, also in the next tile: where a car can go round. */
  round: ReadonlySet<number>;
  /** Those that lead out of the lot there. */
  private readonly outs = new Set<number>();

  constructor(
    readonly lot: Lot,
    private readonly life: TileLife,
  ) {
    const { tile } = life;
    const metres = MERCATOR_METERS / (EXTENT * 2 ** tile.z);
    const spots = (bays: readonly Bay[]) =>
      [...bays]
        .sort((a, b) => a.share - b.share)
        .map((bay): Spot => ({
          bay,
          seed: placeSeed((tile.x * EXTENT + bay.x) * metres, (tile.y * EXTENT + bay.y) * metres),
          ways: new Map(),
        }));
    this.spots = spots(lot.bays);
    this.still = spots(lot.still ?? []);
    for (const spot of this.spots) {
      const on = this.byLine.get(spot.bay.line);
      if (on) on.push(spot);
      else this.byLine.set(spot.bay.line, [spot]);
    }
    this.perMeter = life.perMeter;
    this.rng = random(hashString(lot.key));
    const { perMeter } = life,
      { edge, rest } = TURN;
    this.inside = lot.aisles
      .filter(({ beside }) => !beside)
      .map(({ line, from, to }) => {
        const by = (room: number) => (room < rest * perMeter ? Infinity : edge * perMeter);
        return { line, from: from - by(from), to: to + by(life.lineLength(line) - to) };
      });
    this.round = this.circuit();
  }

  /** A street that ends at the tile's edge has no more of the lot beyond it. */
  leadsOut(code: number) {
    this.outs.add(code);
    this.round = this.circuit();
  }

  /** How many cars this hour wants here. */
  get target(): number {
    return Math.round((this.level ?? 0) * this.spots.length);
  }

  /** Whether a place along a street, tile units, is in the lot: a street beside it is not. */
  holds(line: number, along: number): boolean {
    return this.inside.some(
      ({ line: on, from, to }) => on === line && along >= from && along <= to,
    );
  }

  /** The streets of the lot, by code, that end in it and go on to another such, or end for good. */
  private circuit(): Set<number> {
    const { life } = this;
    const exits = new Map<number, number[]>();
    for (const { line } of this.inside) {
      const length = life.lineLength(line);
      for (const dir of DIRECTIONS) {
        const end = dir === 1 ? length : 0;
        if (!this.holds(line, end)) continue;
        const there = life.placeSeed(probe(line, dir), end),
          code = line * 2 + (dir === 1 ? 0 : 1);
        if (!there || this.outs.has(code)) continue;
        const next = inTile(there) ? life.scenes.roadsAhead(there, 0.1).slice(1) : [];
        const inside = next.filter((road) => this.holds(road.code >> 1, road.along));
        // Where nothing goes on it ends for good, and cars turn round, or it does so in the next tile.
        if (inside.length || !next.length)
          exits.set(
            code,
            inside.map(({ code }) => code),
          );
      }
    }
    for (let left = -1; left !== exits.size;) {
      left = exits.size;
      for (const [code, next] of exits)
        if (next.length && !next.some((on) => exits.has(on))) exits.delete(code);
    }
    return new Set(exits.keys());
  }

  /** Metres across from the lane of a car that goes `dir` to the middle of a bay. */
  across({ off, side, line }: Bay, dir: 1 | -1, lane?: number): number {
    const { widths, oneway } = this.life.geo;
    const offset =
      lane ??
      laneOffset(
        widths[line] || DEFAULT_ROAD_WIDTH_M,
        VEHICLES.car.width,
        TURN.lane,
        false,
        oneway?.[line],
      );
    return off - side * dir * offset;
  }

  /** How far along its street, m, a car is as it begins to turn into a bay, or is back in its lane. */
  gate({ bay }: Spot, { dir, tail }: Way, leaving = false, lane?: number): number {
    const lead = leadFor(this.across(bay, dir, lane), leaving);
    return bay.along / this.life.perMeter + (tail ? dir : -dir) * lead;
  }

  /** Whether a car could take this way into a bay, or out of it, were all the others taken. */
  open(spot: Spot, way: Way, leaving = false): boolean {
    const key = (way.dir === 1 ? 1 : 0) + (way.tail ? 2 : 0) + (leaving ? 4 : 0);
    let open = spot.ways.get(key);
    if (open === undefined) spot.ways.set(key, (open = this.fits(spot, way, leaving)));
    return open;
  }

  private fits(spot: Spot, way: Way, leaving: boolean): boolean {
    const { life } = this,
      { perMeter, geo } = life,
      { bay } = spot,
      { line } = bay;
    const flow = geo.oneway?.[line];
    if (flow && flow !== way.dir) return false;
    const gate = this.gate(spot, way, leaving);
    if (gate < TURN.end || gate > life.lineLength(line) / perMeter - TURN.end) return false;
    // Nobody takes to a street right on a crossing.
    if (leaving) {
      const there = life.placeSeed(probe(line, way.dir), gate * perMeter);
      if (!there || !life.junctionIndex.canSpawnVehicle(there)) return false;
    }
    const on = life.pointAt(line, gate * perMeter);
    // Along the street as the car moves there: against its nose, if its tail goes in first.
    const along = way.tail ? -way.dir : way.dir;
    const lane = (bay.off - this.across(bay, way.dir)) * bay.side * way.dir * perMeter;
    const [hx, hy] = [on.hx * way.dir, on.hy * way.dir];
    const track = trackBetween(
      { x: on.x - hy * lane, y: on.y + hx * lane, hx: on.hx * along, hy: on.hy * along },
      bay,
      perMeter,
      leaving,
    );
    if (!track) return false;
    const reach = 9 * perMeter;
    const about = [
      ...[...this.spots, ...this.still]
        .filter((other) => other !== spot && near(other.bay, bay, reach))
        .map((other) => bodyOf(other.bay, 'car', perMeter)),
      ...life.parked
        .filter((car) => !car.lot && near(car, bay, reach))
        .map((car) => bodyOf(car, car.vehicle, perMeter)),
    ];
    const pose: Pose = { x: 0, y: 0, hx: 0, hy: 0 };
    for (let at = 0; at < track.length; at += 0.3) {
      const body = bodyOf(poseOn(track, at, way.tail, pose), 'car', perMeter);
      if (about.some((other) => bodiesOverlap(body, other, -TURN.brush))) return false;
    }
    return true;
  }

  /** The ways out for whoever stands in a bay. */
  out({ bay, car }: Spot): Way[] {
    const tail = !!car && backedIn(bay, car);
    return DIRECTIONS.map((dir) => ({ dir, tail }));
  }

  /** Whoever stands there when nobody saw them come: the same for every visitor. */
  usual(spot: Spot): LotCar {
    const of = (what: number) => sample(spot.seed, what, 0x6c6f7473);
    const vehicle = of(0) < PARKS.motorcycle ? 'motorcycle' : 'car';
    const tail =
      of(1) < PARKS.tail && DIRECTIONS.some((dir) => this.open(spot, { dir, tail: true }, true));
    const { paints } = VEHICLES[vehicle];
    return {
      ...poseIn(spot.bay, tail),
      ...{ vehicle, paint: paints[Math.floor(of(2) * paints.length)]!, lot: true },
    };
  }

  place(spot: Spot, car: LotCar) {
    spot.car = car;
    this.life.parked.push(car);
  }
  clear(spot: Spot) {
    if (spot.car) this.life.unpark(spot.car);
    delete spot.car;
  }

  /** Cars that stand here, or will in a moment; those about to leave count half. */
  count(): number {
    let count = 0;
    for (const { car, kept } of this.spots)
      if (kept ? kept.comes : car) count++;
      else if (car) count += 0.5;
    return count;
  }

  isFree(spot: Spot, clock: number): boolean {
    return !spot.car && !spot.kept && (spot.shut ?? -Infinity) <= clock;
  }
  /** Whether all are taken, or all but so many. */
  isFull(clock: number, but = 0): boolean {
    return !this.spots.some((spot) => this.isFree(spot, clock) && but-- <= 0);
  }
}

const near = (a: { x: number; y: number }, b: { x: number; y: number }, reach: number) =>
  Math.abs(a.x - b.x) < reach && Math.abs(a.y - b.y) < reach;
