/**
 * The yards of terminals (`life.crowds.terminals` of the pack), where jeepneys and vans wait in rows.
 * One of each line stands in its bay, people get in, and once it is full it goes out into the street.
 * The next one comes over from the row, and one that drives by outside turns in and takes its place.
 */
import type { RuntimeTerminal, TerminalCraft, TerminalLine } from '@atlas/shared';
import { between, clamp, dist, type Point } from '../../math';
import { lngLatToTile } from '../../raster/tile-space';
import { inTile } from '../geometry';
import { bodiesOverlap } from '../occupancy';
import { random } from '../random';
import type { Mover } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import { VEHICLES } from '../vehicles';
import { goOn, type Afoot } from './afoot';
import { Cabs, CABS, curveTo, follow, letsIn, type CabTraffic, type Curve } from './cabs';
import type { Doing } from './cues';
import { Comers } from './marked';
import type { CrowdNet, View } from './net';
import { beside, laneAt, laneIn, onward, type Lane, type Stand } from './stands';
import { pointOn, type Link } from './streets';
import { streetClear, type CrowdWalkers, type Traffic } from './walkers';

export const YARDS = {
  /** Looked after while this near to the view, m. */
  around: 60,
  /** The map's own lines keep so far away, m. */
  clears: 60,
  /** How far they are apart in a row, m, from middle to middle beyond how wide they are. */
  gap: 0.9,
  /** How many of the places of a row are taken: of the row that a line comes out of, and others. */
  taken: { line: 0.85, other: 0.75 },
  /** So many get in before one leaves; with fewer, but this many, it does after so long, s. */
  seats: { jeepney: 16, van: 14 },
  leaves: { with: 6, after: 150 },
  /** How long it takes to get in, s, and how close to each other they wait, m. */
  boards: [0.8, 1.6],
  apart: 0.75,
  loose: 0.5,
  /** From this much rain on more of them come. */
  rain: 0.3,
  /** How fast they go over the yard, m/s, and how they speed up and brake, m/s². */
  fastest: 2.6,
  picks: 0.9,
  brakes: 1.2,
  /**
   * So far in front of their place they turn, m. Whoever comes in drives by it, so far, and backs in,
   * no faster than this, m/s.
   */
  swings: 6,
  /** Out of a row it goes straight on past these points, m: a turn before would sweep over whoever stands beside it. */
  straight: [4, 8],
  passes: 4,
  beside: 4,
  backs: 1.3,
  /** Two move about at once only where their ways stay so far apart, m. */
  parts: 5.5,
  /** Out of the bay it goes once nobody gets into its way for so long, s, or after it waited so long. */
  yields: { for: 6, after: 30 },
  /** The others come along at so many m/s, and nobody stands before one that stands for longer, s. */
  hurries: 8,
  waits: 8,
  /** Out of the gate they are in their lane so far on, m. */
  joins: 8,
  /** Whoever drives by turns in from so far before the gate, m, no faster than this, m/s. */
  turnsIn: 9,
  /** So far ahead it looks for others that come the other way, m. */
  looks: [5, 7, 9, 11],
  /** Another one is sent for once in so long, s, while places are free. */
  sends: 12,
  /** So far out of view they come from, m, and no farther than that, where nobody drives any more. */
  unseen: 12,
  far: 85,
  /**
   * No more than so many are on their way at once, and nobody counts on one after so long, s; those of
   * two lines are sent for so long apart, s.
   */
  coming: { most: 2, within: 150, apart: 40 },
  /** The others stay where they are for one that is so near the gate, m, for so long, s. */
  awaits: { within: 90, for: 30 },
  /** With fewer left in the row than this share, one stays for so long, s, for others to come. */
  keeps: { share: 0.34, for: 240 },
} as const;
const SALT = 0x7961_7264;
export const YARD_LABELS = {
  jeepney: 'Jeepney at its terminal (simulated)',
  van: 'Van at its terminal (simulated)',
  fare: 'Waiting for a ride (simulated)',
} as const;
const WORLD = { z: 0, x: 0, y: 0 };

type Heading = Point & { hx: number; hy: number };
type LngLat = readonly [number, number];

/** One of them, and where it goes: into the bay, out to the gate, into the street, or to its place. */
type Ride = Heading & {
  mover: Mover;
  craft: TerminalCraft;
  v: number;
  on: number;
  /** `backs`: its way back into its place, after that. */
  way?: { curve: Curve; to: 'bay' | 'gate' | 'street' | 'place'; backs?: Curve } | undefined;
  reverses?: boolean;
  aboard: number;
  stood: number;
  tries: number;
  /** For how long somebody has been in its way over the yard, s. */
  halts?: number;
  /** The end of the route that its driver calls. */
  bound?: string | undefined;
};
type Place = Heading & { ride?: Ride | undefined };
type Row = { craft: TerminalCraft; places: Place[] };
type Line = {
  config: TerminalLine;
  row: Row;
  bay: Heading;
  by: Point[];
  enters: Point[];
  leaves: Point[];
  queue: Point[];
  walks: Point[];
  /** In the bay, or on its way there or out of the yard. */
  ride?: Ride | undefined;
  out: Ride[];
  /** On its way in, to a place that is kept for it. */
  comes?: { ride: Ride; place: Place } | undefined;
  /** Whether they drive at this hour. */
  open: boolean;
  fares: Afoot[];
  boarding?: { who: Afoot; gone?: number } | undefined;
  sends: number;
  /** For how long each of those that were sent for has been on its way, s. */
  sent: number[];
  /** For how long one of them has been near the gate, and can turn in, s. */
  near: number;
  /** For how long nobody has left, s. */
  since: number;
  comers?: Comers;
  /** Who sends for others in the streets around. */
  calls?: Cabs | undefined;
  /** Where its ways meet the streets, of which streets, and the lanes there by how far along. */
  streets?: Meets | undefined;
};
type Meets = {
  of: CrowdNet['streets'];
  into?: StreetAt | undefined;
  out?: StreetAt | undefined;
  lanes: Map<Link, Map<number, Lane>>;
};
type StreetAt = { link: Link; at: number };
type Yard = {
  rows: Row[];
  lines: Line[];
  drive: Point[];
  /** The turn into it in each tile, if that has one. */
  into: WeakMap<TileLife, number | undefined>;
};

export type YardHour = { minutes: number; rush: number; rain: number };

/** A way by some places, round their corners, from one heading to another. */
export function wayBy(from: Heading, by: readonly Point[], to: Heading): Curve {
  const stops: Heading[] = [from];
  by.forEach((p, i) => {
    const before = by[i - 1] ?? from,
      after = by[i + 1] ?? to,
      far = dist(before, after) || 1;
    stops.push({ ...p, hx: (after.x - before.x) / far, hy: (after.y - before.y) / far });
  });
  stops.push(to);
  const all: Curve = { points: [from], along: [0], length: 0 };
  for (let i = 1; i < stops.length; i++) {
    const { points, along, length } = curveTo(stops[i - 1]!, stops[i]!);
    all.points.push(...points.slice(1));
    all.along.push(...along.slice(1).map((at) => at + all.length));
    all.length += length;
  }
  return all;
}

const headed = (degrees: number) => {
  const turn = (degrees * Math.PI) / 180;
  return { hx: Math.sin(turn), hy: -Math.cos(turn) };
};
const past = ({ x, y, hx, hy }: Heading, by: number): Point => ({ x: x + hx * by, y: y + hy * by });

/** The way out of a place in a row to a bay. */
export function toBay(from: Heading, by: readonly Point[], bay: Heading): Curve {
  const out = YARDS.straight.map((far) => past(from, far));
  return wayBy(from, [...out, ...by, past(bay, -YARDS.swings)], bay);
}

/** The place so far along a line of points, or at the end of it. */
export function alongLine(points: readonly Point[], at: number): Heading {
  let left = at;
  for (let i = 1; ; i++) {
    const [a, b] = [points[i - 1]!, points[i]!],
      run = dist(a, b) || 1,
      last = i === points.length - 1;
    if (left <= run || last) {
      const t = Math.min(left, run) / run;
      const [hx, hy] = [(b.x - a.x) / run, (b.y - a.y) / run];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, hx, hy };
    }
    left -= run;
  }
}

/** The street by a place, the way that goes on from there towards another one. */
function streetTo(net: CrowdNet, at: Point, towards: Point): StreetAt | undefined {
  const place = net.streets.nearest(at, 10);
  if (!place) return;
  const { hx, hy } = pointOn(place.link, place.at),
    on = (towards.x - at.x) * hx + (towards.y - at.y) * hy >= 0;
  const { link } = place;
  return on ? { link, at: place.at } : { link: link.back, at: link.length - place.at };
}

/** Whether somebody comes along a street, no farther behind a place in it than this, m, round corners too. */
export function comingUp(link: Link, at: number, traffic: Traffic, far: number): boolean {
  for (let back = 0; back < Math.min(far, at); back += 4) {
    const p = onward(link, at - back);
    if (
      traffic(p).some(
        (one) => one.v > 0.4 && one.hx * p.hx + one.hy * p.hy > 0.5 && dist(one, p) < 3.5,
      )
    )
      return true;
  }
  return (
    far > at &&
    link.from.links.some(({ back }) => back !== link.back && comingUp(back, back.length, traffic, far - at)) // prettier-ignore
  );
}
/** Where one still goes, every few m. */
function* wayOn(ride: Ride): Generator<Point> {
  const { way } = ride;
  if (!way) return;
  if (ride.reverses) return yield* way.curve.points;
  for (let on = ride.on; ; on += 2) {
    const at = { ...ride, on: Math.min(on, way.curve.length) };
    follow(at, way.curve);
    yield at;
    if (on < way.curve.length) continue;
    // From the gate it goes out into the street.
    if (way.to === 'gate') for (const out of [4, 8]) yield past(at, out);
    break;
  }
  if (way.backs) yield* way.backs.points;
}
/** Whether somebody who moves about in the yard still comes near the way of another. */
export function inTheWay({ lines }: Pick<Yard, 'lines'>, ride: Ride): boolean {
  const others = lines.flatMap(({ ride, out, comes }) => [
    ...(ride?.way ? [ride] : []),
    ...out,
    ...(comes ? [comes.ride] : []),
  ]);
  if (!others.length) return false;
  const way = [...wayOn(ride)];
  return others.some((one) =>
    [one, ...wayOn(one)].some((p) => way.some((q) => dist(p, q) < YARDS.parts)),
  );
}

/** Whether it would touch one that stands there with any part of it, a little way on. */
export function brushes(ride: Ride, curve: Curve, traffic: Traffic): boolean {
  const { length, width } = VEHICLES[ride.craft],
    on = ride.on + 1,
    fore = {
      ...ride,
      on: Math.max(0, Math.min(curve.length, ride.reverses ? curve.length - on : on)),
    };
  follow(fore, curve);
  return traffic(fore).some(
    (one) =>
      one.v < 0.4 &&
      bodiesOverlap(one, { ...fore, length, width }, 0) &&
      // Whoever touches it already may get away from it.
      !bodiesOverlap(one, { ...ride, length, width }, 0),
  );
}

export class Yards {
  private all: (Yard | undefined)[];
  /** The middle of each of them, in the frame of the streets. */
  middles: readonly Point[] = [];
  private plan?: CrowdNet['plan'];
  private readonly rng = random(SALT);

  constructor(
    private readonly configs: readonly RuntimeTerminal[],
    private readonly tiles: () => Iterable<TileLife>,
    private readonly traffic: CabTraffic,
    private readonly walkers: CrowdWalkers,
  ) {
    this.all = configs.map(() => undefined);
  }

  clear() {
    this.all.forEach((yard, i) => this.leave(yard, i));
  }
  private leave(yard: Yard | undefined, i: number) {
    // Whoever came in from the traffic is missing there, also those that only stand in a row by now.
    const all = [
      ...(yard?.rows ?? []).flatMap(({ places }) => places.map(({ ride }) => ride)),
      ...(yard?.lines ?? []).flatMap(({ ride, comes, out }) => [ride, comes?.ride, ...out]),
    ];
    for (const one of all) if (one && !one.mover.extra) this.traffic.gone(one.mover);
    this.all[i] = undefined;
  }

  step(dt: number, hour: YardHour, net: CrowdNet, view: View, traffic: Traffic) {
    if (this.plan !== net.plan) {
      this.plan = net.plan;
      this.middles = this.configs.map(({ rows }) => {
        const [first] = rows;
        const [a, b] = [this.at(first!.from), this.at(first!.to)];
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      });
    }
    this.configs.forEach((config, i) => {
      const near = view.near(this.middles[i]!, YARDS.around + 60);
      if (!near) {
        if (this.all[i]) this.leave(this.all[i], i);
        return;
      }
      const yard = (this.all[i] ??= this.yard(config, i, net, hour));
      for (const line of yard?.lines ?? [])
        this.run(yard!, line, config, dt, hour, net, view, traffic);
    });
  }

  /** Has those that drive by near a yard that is short of them rather turn there. */
  call(net: CrowdNet, view: View) {
    for (const yard of this.all) {
      if (!yard) continue;
      for (const line of yard.lines) {
        const { into } = this.meetsAt(line, net);
        if (into && wanted(line) && freeOf(yard, line).length && !shut(into, view))
          line.calls?.calls();
      }
      this.keep(yard, net);
    }
  }
  /** Its own street is for those who come to it, in every tile that has the corner there. */
  private keep({ drive: [mouth, end], into }: Yard, net: CrowdNet) {
    if (!mouth || !end) return;
    for (const life of this.tiles()) {
      if (!into.has(life)) {
        const street = streetTo(net, end, { x: 2 * end.x - mouth.x, y: 2 * end.y - mouth.y });
        // The streets there may still be on their way.
        if (!street) return;
        const at = onward(street.link, street.at),
          lane = laneIn(life, net.plan.into(life.tile, at), at, 3);
        into.set(life, lane && lane.line * 2 + +(lane.dir < 0));
      }
      const code = into.get(life);
      if (code !== undefined) (life.kept ??= new Set()).add(code);
    }
  }

  private at([lng, lat]: LngLat): Point {
    return this.plan!.from(WORLD, lngLatToTile(WORLD, lng, lat));
  }

  /** The tile with the ground of the yard. Until all of that is there nobody knows what stands on it. */
  private under({ rows, lines }: RuntimeTerminal, { plan }: CrowdNet): TileLife | undefined {
    const tiles = [...this.tiles()],
      ends = [...rows.flatMap(({ from, to }) => [from, to]), ...lines.map(({ bay }) => bay)];
    const under = ends.map((end) =>
      tiles.find((life) => inTile(plan.into(life.tile, this.at(end)))),
    );
    return under.every(Boolean) ? under[0] : undefined;
  }

  /** The yard as it is when somebody comes to look. */
  private yard(config: RuntimeTerminal, i: number, net: CrowdNet, hour: YardHour) {
    const life = this.under(config, net);
    if (!life || net.ground.at(this.middles[i]!) === 'wall') return;
    const { rng } = this;
    const rows = config.rows.map(({ craft, from, to, facing }, i): Row => {
      const [a, b] = [this.at(from), this.at(to)],
        { width, length } = VEHICLES[craft],
        way = headed(facing),
        long = dist(a, b) || 1,
        // Aslant they take more of the row.
        slant = Math.abs((b.x - a.x) * way.hy - (b.y - a.y) * way.hx) / long,
        many = Math.floor(long / ((width + YARDS.gap) / Math.max(slant, 0.3))) + 1,
        share = config.lines.some(({ row }) => row === i) ? YARDS.taken.line : YARDS.taken.other;
      const places = Array.from({ length: many }, (_, n): Place => {
        const t = many > 1 ? n / (many - 1) : 0;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, ...way };
      }).filter((p) => net.ground.at(p, width, p, length) === 'open');
      for (const place of places) if (rng() < share) place.ride = this.another(place, craft, life);
      return { craft, places };
    });
    const lines = config.lines.map((line): Line => {
      const bay = { ...this.at(line.bay), ...headed(line.facing) },
        row = rows[line.row]!,
        all = (of: readonly LngLat[] = []) => of.map((p) => this.at(p));
      const it: Line = {
        ...{
          config: line,
          row,
          bay,
          walks: all(line.walks),
          out: [],
          sent: [],
          near: 0,
          open: isOpen(config, hour),
          fares: [],
        },
        ...{ by: all(line.by), enters: all(line.enters), leaves: all(line.leaves) },
        ...{ queue: all(line.queue), sends: YARDS.sends, since: rng() * 60 * (line.every ?? 0) },
      };
      it.ride = this.another(bay, row.craft, life, line.bound);
      this.hasComers(it, config, net, hour, false);
      // It is as full as those who wait leave room for.
      if (isOpen(config, hour))
        it.ride.aboard = Math.floor((it.fares.length ? 1 : rng()) * YARDS.seats[row.craft] * 0.8);
      return it;
    });
    return { rows, lines, drive: (config.drive ?? []).map((p) => this.at(p)), into: new WeakMap() };
  }
  /** Finds out where they come from, and has some of them in line already, unless that is `seen`. */
  private hasComers(
    line: Line,
    config: RuntimeTerminal,
    net: CrowdNet,
    hour: YardHour,
    seen: boolean,
  ) {
    const comers = (line.comers = this.comersTo(line, net));
    if (!comers || seen) return;
    line.fares = comers.before(this.forComers(line.config, config, hour));
    line.fares.forEach((one, n) => Object.assign(one, placeIn(line, n, one.rank)));
  }
  /** Those who come along the streets, to where they walk in. */
  private comersTo(line: Line, net: CrowdNet): Comers | undefined {
    const { walks, row } = line,
      [door] = walks as [Point],
      place = net.streets.nearest(door, 20);
    if (!place) return;
    const { link, at } = place,
      { x, y, hx, hy } = pointOn(link, at),
      right = (door.y - y) * hx - (door.x - x) * hy >= 0;
    const stand: Stand = {
      ...{ craft: row.craft, link, side: right ? 1 : -1, head: Math.min(link.length, at + 4) },
      ...{ joins: YARDS.joins, slots: 1, doors: [], at: door },
    };
    const comers: Comers = new Comers(stand, this.walkers, this.rng, YARD_LABELS.fare, (who) => {
      const now = this.all
        .flatMap((yard) => yard?.lines ?? [])
        .find((one) => one.config === line.config);
      if (!now) return;
      const one = comers.waiting(who, who);
      // Whatever is last is its place in line, which it is told next.
      one.path = [...now.walks.slice(1), door];
      now.fares.push(one);
    });
    return comers;
  }
  private forComers({ busy }: TerminalLine, config: RuntimeTerminal, hour: YardHour) {
    const many = busy && isIn(busy, hour.minutes);
    return {
      ...{ rush: many ? 1 : hour.rush, wet: hour.rain >= YARDS.rain, open: isOpen(config, hour) },
      most: many ? busy.waiting : undefined,
    };
  }

  private another(
    at: Heading,
    craft: TerminalCraft,
    { perMeter }: TileLife,
    bound?: readonly string[],
  ): Ride {
    const { rng } = this,
      { paints, speed } = VEHICLES[craft],
      { x, y, hx, hy } = at;
    const mover: Mover = {
      ...{ kind: 'vehicle', vehicle: craft, paint: paints[Math.floor(rng() * paints.length)]! },
      ...{ line: 0, dir: 1, from: 0, d: 0, x: 0, y: 0, hx: 1, hy: 0 },
      speed: between([6, 8.5], rng()) * speed * perMeter,
      ...{ lane: rng() * 0.6, pause: 0, rank: 0, extra: true },
      routing: { seed: Math.floor(rng() * 2 ** 32), turns: 0 },
    };
    return { ...{ x, y, hx, hy, mover, craft, v: 0, on: 0 }, ...this.empty(bound) };
  }
  /** Nobody is in it yet, and it is known where it is bound for. */
  private empty(bound?: readonly string[]) {
    return {
      ...{ aboard: 0, stood: 0, tries: 0 },
      bound: bound && bound[Math.floor(this.rng() * bound.length)],
    };
  }

  private run(
    yard: Yard,
    line: Line,
    config: RuntimeTerminal,
    dt: number,
    hour: YardHour,
    net: CrowdNet,
    view: View,
    traffic: Traffic,
  ) {
    const { row, bay } = line,
      open = (line.open = isOpen(config, hour));
    // The street that they come along may be in a tile that was still on its way.
    if (!line.comers && line.streets?.of !== net.streets) {
      this.hasComers(line, config, net, hour, view.near(line.bay));
    }
    const streets = this.meetsAt(line, net);
    line.comers?.step(dt, this.forComers(line.config, config, hour), line.fares.length, net, view);
    this.board(line, dt);
    line.since += dt;
    // There is room for one at a time to move about.
    const clear = yard.lines.every(({ ride, out, comes }) => !ride?.way && !out.length && !comes),
      // Whoever is about to come in finds the yard clear.
      still = clear && yard.lines.every(({ near }) => !near || near > YARDS.awaits.for);
    const { ride } = line;
    if (ride && !this.traffic.held(ride.mover)) {
      if (ride.way) {
        if (this.drives(ride, dt, traffic)) Object.assign(ride, bay);
      } else if (
        this.full(line, ride, dt, open) &&
        still &&
        !shut(streets.out, view) &&
        this.letsOut(line, ride, dt, traffic)
      ) {
        ride.way = { curve: this.wayOut(line), to: 'gate' };
        ride.on = ride.tries = 0;
        line.out.push(ride);
        line.ride = undefined;
        line.since = 0;
      }
    }
    for (const one of [...line.out])
      if (!this.traffic.held(one.mover)) this.goesOut(line, one, dt, net, view, traffic);
    if (!line.ride && still && (open || line.fares.length)) {
      const place = nearest(row.places, bay);
      if (place?.ride) {
        const next = place.ride;
        place.ride = undefined;
        Object.assign(next, this.empty(line.config.bound), { on: 0, v: 0 });
        next.way = { curve: toBay(next, line.by, bay), to: 'bay' };
        line.ride = next;
      }
    }
    this.comesIn(yard, line, dt, net, view, traffic);
  }

  /** Whether it is time to go. */
  private full(
    { config, row, fares, boarding, since }: Line,
    ride: Ride,
    dt: number,
    open: boolean,
  ) {
    ride.stood += dt;
    if (boarding) return false;
    const { with: least, after } = YARDS.leaves,
      all = ride.aboard >= YARDS.seats[row.craft];
    // The last ones go home, however many they are, and nobody waits for more.
    if (!open) return ride.aboard > 0 && (!fares.length || all || ride.stood > after);
    const { share, for: patient } = YARDS.keeps,
      left = row.places.filter(({ ride }) => ride).length;
    if (since < 60 * (config.every ?? 0) || (left < row.places.length * share && since < patient))
      return false;
    return all || (ride.stood > after && ride.aboard >= least);
  }

  /** They move up in line, and get in one after another. */
  private board(line: Line, dt: number) {
    const { rng } = this,
      { fares, ride, bay } = line;
    fares.forEach((one, i) => {
      const at = placeIn(line, i, one.rank);
      const { path } = one;
      if (path.length > 1 || dist(path[0] ?? one, at) > 0.3) one.path = [...path.slice(0, -1), at];
      one.faces = past(at, 5);
      goOn(one, dt);
    });
    const [first] = fares;
    const lets = ride && !ride.way && ride.aboard < YARDS.seats[ride.craft];
    if (!line.boarding && lets && first && dist(first, placeIn(line, 0, first.rank)) < 0.5) {
      fares.shift();
      // A jeepney at its back, a van by the door on its right side.
      const { length, width } = VEHICLES[ride.craft],
        { hx, hy } = bay,
        door = ride.craft === 'jeepney' ? past(bay, -length / 2 - 0.4) : past(bay, 0.3),
        right = ride.craft === 'jeepney' ? 0 : width / 2 + 0.4;
      first.path = [{ x: door.x - hy * right, y: door.y + hx * right }];
      line.boarding = { who: first };
    }
    const { boarding } = line;
    if (!boarding) return;
    if (goOn(boarding.who, dt)) boarding.gone ??= between(YARDS.boards, rng());
    if (boarding.gone === undefined || (boarding.gone -= dt) > 0) return;
    if (ride) ride.aboard += boarding.who.company.length;
    line.boarding = undefined;
  }

  /** From the bay to the gate. */
  private wayOut({ bay, leaves }: Line): Curve {
    const [gate, out] = leaves.slice(-2) as [Point, Point],
      far = dist(gate, out) || 1,
      by = leaves.slice(0, -2);
    return wayBy(bay, by, { ...gate, hx: (out.x - gate.x) / far, hy: (out.y - gate.y) / far });
  }

  /** Whether nobody drives where its way out of the bay leads, which may be along a street. */
  private letsOut(line: Line, ride: Ride, dt: number, traffic: Traffic): boolean {
    const curve = this.wayOut(line),
      { for: ahead, after } = YARDS.yields;
    if ((ride.tries += dt) > after) return true;
    for (let on = 2; on < curve.length; on += 2) {
      const at = { ...ride, on };
      follow(at, curve);
      if (!streetClear(traffic(at), at, VEHICLES[ride.craft].width / 2, ahead)) return false;
    }
    return true;
  }

  /** Goes on along its way, and says whether it is at the end of it. */
  private drives(ride: Ride, dt: number, traffic: Traffic): boolean {
    const { curve, backs } = ride.way!,
      left = curve.length - ride.on,
      front = VEHICLES[ride.craft].length / 2 + 1.2,
      ahead = past(ride, ride.reverses ? -front : front);
    const clear =
      streetClear(traffic(ahead), ahead, 0.9, 0) &&
      !brushes(ride, curve, traffic) &&
      (!!ride.reverses || !this.meets(ride, traffic));
    // One that waits for it in turn would keep it there for good.
    ride.halts = clear || (ride.v > 0.1 && !ride.halts) ? 0 : (ride.halts ?? 0) + dt;
    const free = clear || ride.halts > YARDS.waits,
      { picks, brakes, fastest } = YARDS;
    ride.v = free
      ? Math.min(
          ride.v + picks * dt,
          ride.reverses ? YARDS.backs : fastest,
          Math.sqrt(2 * brakes * Math.max(0, left)) + 0.12,
        )
      : Math.max(0, ride.v - 3 * dt);
    ride.on = Math.min(curve.length, ride.on + ride.v * dt);
    if (ride.reverses) {
      // Its way leads out of the place, and it goes along it from the end.
      const pose = { ...ride, on: curve.length - ride.on };
      follow(pose, curve);
      Object.assign(ride, { x: pose.x, y: pose.y, hx: pose.hx, hy: pose.hy });
    } else follow(ride, curve);
    if (ride.on < curve.length) return false;
    ride.v = 0;
    if (backs) {
      ride.way = { curve: backs, to: ride.way!.to };
      Object.assign(ride, { reverses: true, on: 0 });
      return false;
    }
    // At the gate it knows what it waits for.
    if (ride.way!.to !== 'gate') ride.way = undefined;
    ride.reverses = false;
    return true;
  }

  /** Whether somebody comes the other way where its own way leads: before it turns off, that one goes first. */
  private meets(ride: Ride, traffic: Traffic): boolean {
    const { curve } = ride.way!;
    return YARDS.looks.some((on) => {
      const at = { ...ride, on: ride.on + on };
      if (at.on > curve.length) return false;
      follow(at, curve);
      const toward = traffic(at).filter(({ hx, hy }) => hx * at.hx + hy * at.hy < -0.5);
      return !streetClear(toward, at, 1, 2);
    });
  }

  private goesOut(line: Line, ride: Ride, dt: number, net: CrowdNet, view: View, traffic: Traffic) {
    const { way } = ride;
    if (way?.to === 'gate') {
      if (ride.on < way.curve.length) return void this.drives(ride, dt, traffic);
      // At the gate it waits for a gap.
      ride.v = 0;
      // Or for an event that has the street for itself.
      if (shut(this.meetsAt(line, net).out, view)) return;
      ride.tries += dt;
      const joins = this.joinsAt(line, ride, net);
      const { after, gap } = CABS.tired,
        needs = CABS.gap + (gap - CABS.gap) * clamp(ride.tries / after);
      if (!joins) {
        // Its street is not there, or nobody could ever get into it.
        if (ride.tries > after) this.lost(line, ride);
        return;
      }
      if (!streetClear(traffic(joins.pose), joins.pose, 2.6, needs)) return;
      const { link, at } = joins.street;
      if (comingUp(link, at, traffic, YARDS.joins + needs * YARDS.hurries)) return;
      ride.way = { curve: curveTo(ride, joins.pose), to: 'street' };
      ride.on = 0;
      return;
    }
    if (!way) return;
    const { curve } = way,
      ahead = past(ride, 3);
    const clear = ride.on < 1.5 || streetClear(traffic(ahead), ahead, 0.9, 0);
    // Two that wait for each other would stand there for good.
    ride.stood = clear || (ride.v > 0.1 && ride.stood < YARDS.waits) ? 0 : ride.stood + dt;
    const free = clear || ride.stood > YARDS.waits;
    ride.v = free ? Math.min(CABS.leaves, ride.v + CABS.picks * dt) : Math.max(0, ride.v - 4 * dt);
    ride.on = Math.min(curve.length, ride.on + ride.v * dt);
    follow(ride, curve);
    if (ride.on < curve.length) return;
    const lane = this.joinsAt(line, ride, net)?.lane;
    if (!lane) return this.lost(line, ride);
    const { mover } = ride;
    if (this.traffic.handBack(lane.life, mover, lane.line, lane.dir, lane.at, ride.v))
      line.out.splice(line.out.indexOf(ride), 1);
    else ride.v = 0;
  }
  private lost(line: Line, ride: Ride) {
    if (!ride.mover.extra) this.traffic.gone(ride.mover);
    line.out.splice(line.out.indexOf(ride), 1);
  }

  /** Where its ways meet the streets. With another tile that is looked up again. */
  private meetsAt(line: Line, net: CrowdNet): Meets {
    if (line.streets?.of === net.streets) return line.streets;
    const [mouth, inside] = line.enters as [Point, Point],
      [gate, out] = line.leaves.slice(-2) as [Point, Point];
    return (line.streets = {
      of: net.streets,
      into: streetTo(net, mouth, inside),
      out: streetTo(net, out, { x: 2 * out.x - gate.x, y: 2 * out.y - gate.y }),
      lanes: new Map(),
    });
  }
  /** The lane by a place of a street, m along that. It stays the same while its tile is there. */
  private laneBy({ lanes }: Meets, net: CrowdNet, link: Link, at: number): Lane | undefined {
    let of = lanes.get(link);
    if (!of) lanes.set(link, (of = new Map<number, Lane>()));
    const known = of.get(at);
    if (known) for (const life of this.tiles()) if (life === known.life) return known;
    const p = onward(link, at),
      lane = laneAt(net.plan, this.tiles(), (life, q) => this.traffic.owns(life, q), p, p);
    if (lane) of.set(at, lane);
    return lane;
  }
  /** Where one gets into its lane that comes out of the gate. */
  private joinsAt(line: Line, { mover, craft }: Ride, net: CrowdNet) {
    const streets = this.meetsAt(line, net),
      place = streets.out;
    if (!place) return;
    for (const on of [0, 3, 6, 9]) {
      const lane = this.laneBy(streets, net, place.link, place.at + YARDS.joins + on);
      if (!lane || !letsIn(lane, craft)) continue;
      const { life, line: way, dir, at, length } = lane,
        along = (dir === 1 ? at : length - at) * life.perMeter,
        trial = life.placeSeed({ ...mover, line: way, dir }, along);
      if (!trial) continue;
      const { x, y, hx, hy } = life.pose(trial);
      return {
        lane,
        street: { link: place.link, at: place.at + YARDS.joins + on },
        pose: { ...net.plan.from(life.tile, { x, y }), hx, hy },
      };
    }
    return;
  }

  /** One that drives by turns in where a place is free, and others are sent for. */
  private comesIn(yard: Yard, line: Line, dt: number, net: CrowdNet, view: View, traffic: Traffic) {
    const { row, enters, comes } = line;
    if (comes) {
      const { ride, place } = comes;
      if (this.traffic.held(ride.mover) || !this.drives(ride, dt, traffic)) return;
      Object.assign(ride, { x: place.x, y: place.y, hx: place.hx, hy: place.hy });
      place.ride = ride;
      line.comes = undefined;
      return;
    }
    const waited = line.near;
    line.near = 0;
    const free = freeOf(yard, line);
    if (!free.length || !wanted(line)) return;
    const [mouth, gate] = enters as [Point, Point],
      streets = this.meetsAt(line, net),
      street = streets.into;
    // Nobody gets there while an event has the street for itself.
    if (!street || shut(street, view)) return;
    if (line.calls?.stand.link !== street.link) {
      line.calls = new Cabs(
        standBy(row.craft, street.link, street.at),
        ...([net, this.tiles, this.traffic, this.rng] as const),
      );
    }
    const calls = line.calls;
    line.sent = line.sent.map((ago) => ago + dt).filter((ago) => ago < YARDS.coming.within);
    if ((line.sends -= dt) <= 0) {
      line.sends = YARDS.sends;
      // With several gone one is sent for; those who only just left are not missed yet.
      if (
        free.length > row.places.length * (1 - YARDS.taken.line) &&
        line.sent.length < YARDS.coming.most &&
        // Two at the gate at once: only one of them could turn in.
        yard.lines.every(
          (one) => one === line || one.sent.every((ago) => ago > YARDS.coming.apart),
        ) &&
        calls.summon((at) => view.near(at, YARDS.unseen) || !view.near(at, YARDS.far))
      )
        line.sent.push(0);
    }
    const lane = this.laneBy(streets, net, street.link, street.at);
    if (!lane) return;
    const { life } = lane,
      q = net.plan.into(life.tile, mouth),
      reach = YARDS.awaits.within * life.perMeter,
      { turnsIn } = YARDS;
    for (const m of life.movers) {
      if (m.vehicle !== row.craft || Math.abs(m.x - q.x) > reach || Math.abs(m.y - q.y) > reach)
        continue;
      if (!this.traffic.free(life, m)) continue;
      const { x, y, hx, hy } = life.pose(m),
        from = { ...net.plan.from(life.tile, { x, y }), hx, hy },
        to = pointOn(street.link, street.at);
      if (hx * to.hx + hy * to.hy < 0.9) continue;
      const ahead = (gate.x - from.x) * hx + (gate.y - from.y) * hy;
      // Not one in the next street.
      if (ahead < 3 || Math.abs((gate.x - from.x) * hy - (gate.y - from.y) * hx) > turnsIn + 3)
        continue;
      line.near = waited + dt;
      const v = (m.v ?? m.speed) / life.perMeter;
      if (v > CABS.fastest) continue;
      if (ahead > Math.hypot(gate.x - mouth.x, gate.y - mouth.y) + turnsIn) continue;
      // Whoever comes the other way goes first.
      const toward = traffic(gate).filter((one) => one.hx * hx + one.hy * hy < 0);
      if (!streetClear(toward, gate, 2.4, 2.5)) continue;
      const place = nearest(free, gate, true)!;
      // It drives by in front of its place and of those beside it, and backs in.
      const fore = row.places
        .map((one) => ({ x: one.x - place.x, y: one.y - place.y }))
        .filter(({ x, y }) => Math.abs(x * place.hy - y * place.hx) < YARDS.beside)
        .map(({ x, y }) => x * place.hx + y * place.hy);
      const front = past(place, YARDS.swings + Math.max(...fore)),
        last = enters.at(-1)!,
        way = (front.y - last.y) * place.hx - (front.x - last.x) * place.hy >= 0 ? 1 : -1,
        aside = { hx: -place.hy * way, hy: place.hx * way },
        stop = { ...past({ ...front, ...aside }, YARDS.passes), ...aside };
      const ride: Ride = {
        ...{ ...from, mover: m, craft: row.craft, v: Math.min(v, 4), on: 0, ...this.empty() },
        way: {
          ...{ curve: wayBy(from, enters.slice(1), stop), to: 'place' },
          backs: curveTo(place, stop),
        },
      };
      // Another one that moves about there may have to get by first.
      if (inTheWay(yard, ride)) continue;
      this.traffic.takeOver(life, m);
      m.sought = undefined;
      line.comes = { ride, place };
      line.sent.shift();
      return;
    }
  }

  /** Every vehicle in the yards; `calls`: its driver, at the hours it drives and while nobody gets in. */
  *vehicles(): Generator<{ ride: Ride; moves: boolean; calls: boolean }> {
    for (const yard of this.all) {
      if (!yard) continue;
      for (const { places } of yard.rows)
        for (const { ride } of places) if (ride) yield { ride, moves: false, calls: false };
      for (const { ride, comes, out, boarding, open } of yard.lines) {
        if (ride) yield { ride, moves: !!ride.way, calls: open && !ride.way && !boarding };
        if (comes) yield { ride: comes.ride, moves: true, calls: false };
        for (const one of out) yield { ride: one, moves: true, calls: false };
      }
    }
  }
  /** Everybody on foot there. */
  *people(): Generator<readonly [Afoot, Doing?]> {
    for (const yard of this.all)
      for (const { fares, boarding } of yard?.lines ?? []) {
        for (const who of fares) yield [who, 'line'];
        if (boarding && boarding.gone === undefined) yield [boarding.who];
      }
  }
}

const isIn = ({ from, to }: { from: number; to: number }, minutes: number) =>
  minutes >= from * 60 && minutes < to * 60;
const isOpen = ({ hours }: RuntimeTerminal, { minutes }: YardHour) => isIn(hours, minutes);

/** Whether an event has the street there for itself just now. */
const shut = (street: StreetAt | undefined, { closed }: View) =>
  !!street && !!closed?.(beside(street.link, street.at, 0));
/** Whether another one may come in: after hours only while somebody still waits and none is left. */
const wanted = ({ open, fares, ride, row }: Line) =>
  open || (fares.length > 0 && !ride && row.places.every(({ ride }) => !ride));
/** Its places that nobody stands in, and that are kept for nobody of another line either. */
export const freeOf = ({ lines }: Yard, { row }: Line) =>
  row.places.filter((place) => !place.ride && lines.every(({ comes }) => comes?.place !== place));

/** Where somebody stands who is the `i`th in line: nobody quite behind the one before. */
function placeIn({ queue }: Line, i: number, rank: number): Heading {
  const { x, y, hx, hy } = alongLine(queue, i * YARDS.apart),
    aside = (rank - 0.5) * YARDS.loose;
  // They look to the front.
  return { x: x - hy * aside, y: y + hx * aside, hx: -hx, hy: -hy };
}

/** The place with one in it that is nearest to there; or the farthest, of those that are given. */
function nearest(places: readonly Place[], to: Point, last = false): Place | undefined {
  const all = last ? places : places.filter(({ ride }) => ride);
  return [...all].sort((a, b) => (dist(a, to) - dist(b, to)) * (last ? -1 : 1))[0];
}

/** What whoever sends for others takes for a line at the gate. */
const standBy = (craft: TerminalCraft, link: Link, at: number): Stand => ({
  ...{ craft, link, side: 1, head: at, joins: YARDS.joins, slots: 1, doors: [] },
  at: beside(link, at, 0),
  far: true,
});
