/**
 * The way through the city for whoever is sent somewhere (life/service-vehicles.ts): the streets of
 * the loaded tiles as one network, across their borders, and the curbs along them where a big
 * vehicle can stand for a while. Everything is found from the geometry of the tiles alone.
 */
import {
  DEFAULT_ROAD_WIDTH_M,
  FILLET,
  HAILING,
  laneLayout,
  ROAD_MARGIN_M,
  usableLines,
} from './config';
import { frameBetween } from './frames';
import { inTile, type LifeLine } from './geometry';
import type { CurbSpot } from './hailing';
import { INTERACTIONS } from './interactions';
import type { Narrow } from './narrows';
import type { Point } from './occupancy';
import type { StopRange } from './service-vehicles';
import type { Mover, TileLife } from './simulate';
import { VEHICLES } from './vehicles';
import { dist } from '../math';
import { lngLatToTile } from '../raster/tile-space';

export const SERVICE_ROADS = Object.freeze({
  /** What a turn, and turning round at the end of a dead end, cost next to the way itself, m. */
  turn: 15,
  back: 120,
  /** How far apart a street is looked at for where its tile ends, m. */
  look: 2,
  /** The next tile has the same street no farther off than this, m. */
  same: 2,
  /** So many streets are tried at most for a way. */
  tries: 3000,
  /**
   * The curbs where one can stand: with so much straight street before them, m, for coming over and
   * for whoever has to wait behind, and so much after them; so far from the nearest signal, from a
   * mapped stop, and from whatever is in the way on the street.
   */
  before: 22,
  after: 11,
  /** The tile ends no nearer than this after it, m: it is back in its lane by then. */
  border: 16,
  signal: 15,
  stop: 14,
  narrow: 45,
  /**
   * One that stands in its lane, where nobody can pull over, is so far from any crossing, light or end
   * of a street, m.
   */
  lane: 9,
  /** Along a street, curbs are looked for so far apart, m. */
  step: 3,
  /** The same for all those in view (`curbsIn`). */
  apart: 12,
  /**
   * Whether something fixed is in the way of it along the streets is looked at every so many m: a
   * body that swings round a corner touches one for less than a meter. So near a corner, m, it is the
   * turn that doesn't fit.
   */
  trial: 0.5,
  corner: 12,
  /** The same for a curb, first roughly. */
  rough: 2,
  exact: 1,
  /** About so many places are looked at in a step, as that takes a while; `over` for a curb. */
  trials: 160,
  over: 40,
} as const);

/** A street in one direction, as far as its tile has it. Its points are in the order driven, m. */
export type Street = {
  life: TileLife;
  /** `RoadAhead.code` (life/hailing.ts). */
  code: number;
  x: Float64Array;
  y: Float64Array;
  along: Float64Array;
  length: number;
  exits?: Link[];
};
/** One way on from a street: the street, where it is got on, m along it, and what that costs, m. */
type Link = { to: Street; at: number; cost: number; code?: number };
/** Where a street leaves what its tile owns, m along, and goes on in the next. */
type Border = { at: number; on?: Link };
type Rect = { x0: number; y0: number; x1: number; y1: number };
/** A place on a street, m along it. */
/** Whether they are one and the same. */
export const sameStreet = (a: Street, b: Street) => a.life === b.life && a.code === b.code;
export type Place = { street: Street; at: number };
/** A curb on a street, and how far it is from where one wants to be, m. */
export type Curb = Place & {
  spot: CurbSpot;
  off: number;
  /** It is on the street itself, for whoever only drives by. */
  through?: true;
};
/** A place in the middle of a street where one can stand in its lane, and the curb beside it. */
export type Lane = Curb & { curb: Point };
type LngLat = readonly [number, number];
export type Way = {
  /** The streets one after another, from the one it starts on, and where each is got on. */
  streets: Place[];
  cost: number;
  /** Where it goes from there, as far as that is settled before it gets there. */
  on?: Place[];
};

/**
 * What has been found of a tile with what stands in it by then: turns (`code>code`) and whole streets
 * (`>code`) that are shut to them, as something fixed is in the way, ways that are open, whoever is
 * still trying one, with so many m to go, and whether there is room at a curb.
 */
type Trials = {
  by: unknown;
  shut: Set<string>;
  open: Set<string>;
  trying: Map<string, { ghost: Mover; metres: number }>;
  curbs: Map<string, boolean>;
};

const within = (x: number, y: number, { x0, y0, x1, y1 }: Rect) =>
  x >= x0 && x <= x1 && y >= y0 && y <= y1;
const curbKey = ({ street, at }: Place) => `${street.code}/${at.toFixed(1)}`;
const roadWidth = (life: TileLife, line: number) => life.geo.widths[line] || DEFAULT_ROAD_WIDTH_M;
/** Something as big as whatever may be sent. */
const PROBE = {
  kind: 'vehicle',
  vehicle: 'truck',
  from: 0,
  d: 0,
  speed: 1,
  paint: 0,
  lane: 0,
  pause: 0,
  rank: 0,
  x: 0,
  y: 0,
  hx: 1,
  hy: 0,
} as const satisfies Partial<Mover>;

export class ServiceRoads {
  private readonly streets = new WeakMap<TileLife, Map<number, Street>>();
  private borders = new WeakMap<Street, readonly Border[]>();
  private readonly trials = new WeakMap<TileLife, Trials>();
  lives: readonly TileLife[] = [];
  /** The trials left for this step, and whether some had to wait for the next (`rest`). */
  private left = Infinity;
  spent = false;

  constructor(
    private readonly owns: (life: TileLife, p: Point) => boolean,
    private readonly narrows: () => Iterable<Narrow>,
  ) {}

  /** The tiles there are by now; whether they are others than before. */
  update(lives: Iterable<TileLife>): boolean {
    this.left = SERVICE_ROADS.trials;
    this.spent = false;
    const now = [...lives];
    if (now.length === this.lives.length && now.every((life) => this.lives.includes(life)))
      return false;
    this.lives = now.sort(
      (a, b) => a.tile.z - b.tile.z || a.tile.x - b.tile.x || a.tile.y - b.tile.y,
    );
    this.borders = new WeakMap();
    return true;
  }

  /** The step is over: whoever asks in between is answered at once. */
  rest() {
    this.left = Infinity;
    this.spent = false;
  }

  street(life: TileLife, code: number): Street {
    let streets = this.streets.get(life);
    if (!streets) this.streets.set(life, (streets = new Map<number, Street>()));
    let street = streets.get(code);
    if (street) return street;
    const { starts, coords } = life.geo,
      first = starts[code >> 1]!,
      count = starts[(code >> 1) + 1]! - first;
    const x = new Float64Array(count),
      y = new Float64Array(count),
      along = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const v = first + (code & 1 ? count - 1 - i : i);
      x[i] = coords[v * 2]! / life.perMeter;
      y[i] = coords[v * 2 + 1]! / life.perMeter;
      if (i) along[i] = along[i - 1]! + Math.hypot(x[i]! - x[i - 1]!, y[i]! - y[i - 1]!);
    }
    street = { life, code, x, y, along, length: along[count - 1] ?? 0 };
    streets.set(code, street);
    return street;
  }

  /** Where a vehicle is by now. */
  placeOf(life: TileLife, m: Pick<Mover, 'line' | 'dir' | 'from' | 'd'>): Place {
    const street = this.street(life, m.line * 2 + (m.dir === 1 ? 0 : 1));
    const { starts } = life.geo,
      passed = m.dir === 1 ? m.from - starts[m.line]! : starts[m.line + 1]! - 1 - m.from;
    return { street, at: (street.along[passed] ?? 0) + m.d / life.perMeter };
  }

  /** The point so far along a street, m in its tile, and the way it goes there. */
  pointAt({ x, y, along, length }: Street, at: number): Point & { hx: number; hy: number } {
    const d = Math.max(0, Math.min(length, at));
    let i = 0;
    while (i < along.length - 2 && along[i + 1]! <= d) i++;
    const dx = x[i + 1]! - x[i]!,
      dy = y[i + 1]! - y[i]!,
      run = Math.hypot(dx, dy) || 1,
      t = d - along[i]!;
    return { x: x[i]! + (dx * t) / run, y: y[i]! + (dy * t) / run, hx: dx / run, hy: dy / run };
  }

  private owned(life: TileLife, { x, y }: Point) {
    const p = { x: x * life.perMeter, y: y * life.perMeter };
    return inTile(p) && this.owns(life, p);
  }

  /** Every border of its tile that a street crosses on its way out. */
  private bordersOf(street: Street): readonly Border[] {
    let borders = this.borders.get(street) as Border[] | undefined;
    if (borders) return borders;
    this.borders.set(street, (borders = []));
    let inside = false;
    const steps = Math.ceil(street.length / SERVICE_ROADS.look);
    for (let i = 0; i <= steps; i++) {
      const at = Math.min(street.length, i * SERVICE_ROADS.look),
        p = this.pointAt(street, at),
        owned = this.owned(street.life, p);
      if (inside && !owned) borders.push({ at, on: this.across(street, p) });
      inside = owned;
    }
    return borders;
  }

  /** The same street in the tile next to its own, from just past the border on. */
  private across({ life, code }: Street, p: Point & { hx: number; hy: number }): Link | undefined {
    const place = (other: TileLife) => {
      const f = frameBetween(life.tile, other.tile);
      return {
        x: f.x + p.x * life.perMeter * f.scale,
        y: f.y + p.y * life.perMeter * f.scale,
      };
    };
    const next = this.lives.find((other) => {
      const q = other !== life && place(other);
      return q && inTile(q) && this.owns(other, q);
    });
    if (!next) return;
    const { x, y } = place(next),
      q = { x: x / next.perMeter, y: y / next.perMeter },
      { kinds, lineIds } = next.geo,
      id = life.geo.lineIds?.[code >> 1];
    let on: Link | undefined,
      off: number = SERVICE_ROADS.same;
    for (let line = 0; line < kinds.length; line++) {
      if (!usableLines.vehicle.includes(kinds[line]! as LifeLine)) continue;
      if (id && lineIds?.[line] !== id) continue;
      const forward = this.street(next, line * 2),
        near = this.nearest(forward, q);
      if (near.off >= off) continue;
      const { hx, hy } = this.pointAt(forward, near.at),
        along = hx * p.hx + hy * p.hy;
      if (Math.abs(along) < HAILING.straight) continue;
      off = near.off;
      on =
        along > 0
          ? { to: forward, at: near.at, cost: 0 }
          : { to: this.street(next, line * 2 + 1), at: forward.length - near.at, cost: 0 };
    }
    return on;
  }

  /** The border it comes to next from `at`, if it leaves the tile before it ends. */
  borderAfter(street: Street, at: number): Border | undefined {
    return this.bordersOf(street).find((border) => border.at > at);
  }
  /** How far it can be driven in its tile from `at`, m along. */
  endOf(street: Street, at: number): number {
    return this.borderAfter(street, at)?.at ?? street.length;
  }

  /** Whether a street goes on where no tile is loaded. */
  leavesMap({ street, at }: Place): boolean {
    const border = this.borderAfter(street, at);
    return !!border && !border.on;
  }

  private onward(street: Street, at: number): readonly Link[] {
    const border = this.borderAfter(street, at);
    if (border) return border.on ? [border.on] : [];
    if (street.exits) return street.exits;
    const { life, code } = street,
      line = code >> 1,
      dir = code & 1 ? -1 : 1;
    const { starts } = life.geo,
      end = dir === 1 ? starts[line + 1]! - 1 : starts[line]!;
    street.exits = life.exitOptions({ kind: 'vehicle', line, dir }, end).map((exit) => {
      const to = this.street(life, exit),
        from = life.directedExit(exit, end).along / life.perMeter;
      return {
        to,
        at: exit & 1 ? to.length - from : from,
        cost: SERVICE_ROADS.turn,
        code: exit,
      };
    });
    // At a dead end whoever may comes back the same way.
    if (!street.exits.length && !life.geo.oneway?.[line])
      street.exits.push({
        to: this.street(life, code ^ 1),
        at: 0,
        cost: SERVICE_ROADS.back,
        code: code ^ 1,
      });
    return street.exits;
  }
  /** Whether a street leads nowhere but back, as far as the map goes. */
  deadEnd(street: Street, at = 0): boolean {
    const on = this.onward(street, at);
    return !on.length || (on.length === 1 && on[0]!.to.code === (street.code ^ 1));
  }

  /** What is known of a tile, until what stands in it changes. */
  private trialsIn(life: TileLife): Trials {
    let trials = this.trials.get(life);
    if (!trials || trials.by !== life.laneTerrain)
      this.trials.set(
        life,
        (trials = {
          by: life.laneTerrain,
          shut: new Set(),
          open: new Set(),
          trying: new Map(),
          curbs: new Map(),
        }),
      );
    return trials;
  }
  /** Leaves a street out of every way from now on, or only the turn into it from another. */
  close(street: Street, from?: Street) {
    this.trialsIn(street.life).shut.add(`${from?.code ?? ''}>${street.code}`);
  }
  isShut(street: Street, from?: Street): boolean {
    const { shut } = this.trialsIn(street.life);
    return (
      shut.has(`>${street.code}`) ||
      (from?.life === street.life && shut.has(`${from.code}>${street.code}`))
    );
  }

  /** How many trials more there is time for in this step, of so many. */
  private spend(trials: number): number {
    const some = Math.min(trials, this.left);
    this.left -= some;
    return some;
  }
  /**
   * Whether a vehicle would get along a way past everything fixed. If not, what stops it is shut from
   * now on: asked again, `way` finds another. Unless it is `spent`: then this goes on in the next step.
   */
  clears(m: Mover, streets: readonly Place[]): boolean {
    return streets.every((_, i) => this.clearsLeg(m, streets, i));
  }
  /** Along one street of the way, and round the corner into the next. */
  private clearsLeg(m: Mover, streets: readonly Place[], leg: number): boolean {
    const { corner, trial } = SERVICE_ROADS,
      { street } = streets[leg]!,
      { life } = street,
      on = streets[leg + 1]?.street.life === life ? streets[leg + 1] : undefined;
    // It comes round the last corner, and round the one before if that is as near.
    let first = leg,
      run = 0;
    const lengthOf = (i: number) => this.endOf(streets[i]!.street, streets[i]!.at) - streets[i]!.at;
    while (first > 0 && streets[first - 1]!.street.life === life && run < corner)
      run += lengthOf(--first);
    const codes = streets.slice(first, leg + 2).map((s) => s.street.code),
      key = `${codes.join('>')}${on ? '' : '.'}`,
      { open, trying } = this.trialsIn(life);
    const after = `${street.code}>${on?.street.code ?? ''}`;
    if (open.has(key) || (first === leg && open.has(after))) return true;
    let tried = trying.get(key);
    if (!tried) {
      const from = streets[first]!,
        { code, length } = from.street,
        back = !!(code & 1);
      // On the street before, only the end of it matters.
      const start = from.at + (first < leg ? Math.max(0, lengthOf(first) - corner) : 0);
      const ghost = life.placeSeed(
        {
          ...m,
          line: code >> 1,
          dir: back ? -1 : 1,
          maneuver: undefined,
          lat: undefined,
          roadShift: undefined,
        },
        (back ? length - start : start) * life.perMeter,
      );
      if (!ghost?.routing) return true;
      const { routing } = ghost;
      ghost.routing = { ...routing, route: { from: routing.turns, exits: codes.slice(1) } };
      let metres = lengthOf(leg) + (on ? corner : -corner) - (start - from.at);
      for (let i = first; i < leg; i++) metres += lengthOf(i);
      trying.set(key, (tried = { ghost, metres }));
    }
    const { ghost } = tried,
      now = this.spend(Math.max(1, tried.metres / trial)) * trial;
    const hit = now > 0 && life.hitches(ghost, now, trial);
    tried.metres -= now;
    if (!hit && (!now || tried.metres > 0)) {
      this.spent = true;
      return false;
    }
    trying.delete(key);
    if (!hit) {
      open.add(key).add(after);
      return true;
    }
    const place = this.placeOf(life, ghost),
      where = streets.findIndex((s, i) => i >= first && i <= leg + 1 && s.street === place.street);
    // It went another way than told: whatever there is in that one says nothing about this.
    if (where < 0) return true;
    const near = place.at - streets[where]!.at < corner;
    if (where > first && near) this.close(place.street, streets[where - 1]!.street);
    else if (on && where === leg && this.endOf(street, place.at) - place.at < corner)
      this.close(on.street, street);
    else this.close(place.street);
    return false;
  }

  /**
   * The cheapest way from a place on, by the exits already `settled` first. `worth` says what it
   * takes to be content on a street that is got on at a place, m, if one can be; `pass`, what
   * driving through it costs for each metre, `Infinity` for not at all.
   */
  way(
    from: Place,
    settled: readonly number[],
    worth: (place: Place, cost: number) => number | undefined,
    pass: (place: Place) => number = () => 1,
  ): Way | undefined {
    type Node = Place & { cost: number; before?: Node };
    let node: Node = { ...from, cost: 0 };
    let best: { cost: number; node: Node } | undefined;
    const consider = (n: Node) => {
      const extra = worth(n, n.cost);
      if (extra !== undefined && n.cost + extra < (best?.cost ?? Infinity))
        best = { cost: n.cost + extra, node: n };
    };
    const cross = (n: Node) => (this.endOf(n.street, n.at) - n.at) * pass(n);
    consider(node);
    const left = [...settled];
    while (left.length) {
      const on = this.onward(node.street, node.at);
      const link = on.find(({ code }) => code === undefined || code === left[0]);
      if (!link) break;
      if (link.code !== undefined) left.shift();
      node = {
        street: link.to,
        at: link.at,
        cost: node.cost + (this.endOf(node.street, node.at) - node.at) + link.cost,
        before: node,
      };
      consider(node);
      if (link.code !== undefined) continue;
      // It is settled about the corner just past the border, too, but about nothing else there.
      const from = node.before!.street,
        next = this.onward(link.to, link.at).find((on) => this.exitTo(from, on) === left[0]);
      if (next)
        node = {
          street: next.to,
          at: next.at,
          cost: node.cost + (this.endOf(link.to, link.at) - link.at) + next.cost,
          before: node,
        };
      break;
    }
    const open: Node[] = [node],
      closed = new Set<Street>();
    for (let tries = 0; open.length && tries < SERVICE_ROADS.tries; tries++) {
      let least = 0;
      for (let i = 1; i < open.length; i++) if (open[i]!.cost < open[least]!.cost) least = i;
      const here = open[least]!;
      open[least] = open.at(-1)!;
      open.pop();
      if (best && best.cost <= here.cost) break;
      // The first may be come back to: whatever is behind on its own street is reached that way.
      if (here !== node) {
        if (closed.has(here.street)) continue;
        closed.add(here.street);
        consider(here);
      }
      const across = cross(here);
      if (!(across < Infinity)) continue;
      for (const link of this.onward(here.street, here.at))
        if (!closed.has(link.to) && !this.isShut(link.to, here.street))
          open.push({
            street: link.to,
            at: link.at,
            cost: here.cost + across + link.cost,
            before: here,
          });
    }
    if (!best) return;
    const nodes: Node[] = [];
    for (let n: Node | undefined = best.node; n; n = n.before) nodes.unshift(n);
    return {
      streets: nodes.map(({ street, at }) => ({ street, at })),
      cost: best.cost,
    };
  }

  /**
   * The exits a driver takes on a way, as the tile it starts in knows them (`VehicleRouting.route`). A
   * corner just past the border counts too: it is chosen before the vehicle gets there.
   */
  exitsOf(streets: readonly Place[]): number[] {
    const { life } = streets[0]!.street,
      over = streets.findIndex(({ street }) => street.life !== life);
    const exits = streets.slice(1, over < 0 ? undefined : over).map(({ street }) => street.code);
    const past = over > 0 && streets[over + 1],
      exit = past && this.exitTo(streets[over - 1]!.street, { ...past, to: past.street });
    return typeof exit === 'number' ? [...exits, exit] : exits;
  }
  /** The exit from the end of a street that goes the way another tile has it. */
  private exitTo({ life, code }: Street, { to, at }: Pick<Link, 'to' | 'at'>): number | undefined {
    const line = code >> 1,
      dir = code & 1 ? -1 : 1,
      end = dir === 1 ? life.geo.starts[line + 1]! - 1 : life.geo.starts[line]!,
      way = this.pointAt(to, at + 1);
    return life.exitOptions({ kind: 'vehicle', line, dir }, end).find((exit) => {
      const [hx, hy] = life.endHeading(exit, end);
      return hx * way.hx + hy * way.hy > 0.95;
    });
  }

  /**
   * The curb so far along a street, m, if one may stand there for a while: clear of junctions,
   * signals, crossings, parked cars and narrows, on a straight stretch, and with room behind for
   * those who wait.
   */
  curbAt(street: Street, at: number): CurbSpot | undefined {
    const spot = this.legalAt(street, at);
    return spot && this.roomAt({ street, at, spot }, true) ? spot : undefined;
  }
  /** So much of a street is straight before every curb on it, m (`legalAt`). */
  straightBefore({ life, code }: Street): number {
    const width = roadWidth(life, code >> 1),
      lanes = laneLayout(width, life.geo.oneway?.[code >> 1] ?? 0);
    // Out of the innermost lane it takes the more road to get to the curb the wider the street is.
    const across = width / 2 - ROAD_MARGIN_M - (lanes.start + lanes.width / 2);
    return Math.max(
      SERVICE_ROADS.before,
      FILLET.maxM + INTERACTIONS.curbTightest * across + INTERACTIONS.stopPad,
    );
  }
  /** That, but for whether a vehicle fits in there (`roomAt`), which takes longer to find out. */
  private legalAt(street: Street, at: number): CurbSpot | undefined {
    const { life, code } = street,
      { perMeter } = life,
      line = code >> 1,
      direction = code & 1 ? -1 : 1;
    const { after, border, signal, stop } = SERVICE_ROADS;
    const width = roadWidth(life, line),
      before = this.straightBefore(street),
      start = at - before;
    if (start < 0 || at + after > street.length) return;
    const middle = this.pointAt(street, at),
      { hx, hy } = middle;
    for (let i = 0; i < street.along.length - 1; i++) {
      if (street.along[i + 1]! <= start || street.along[i]! >= at + after) continue;
      const p = this.pointAt(street, (street.along[i]! + street.along[i + 1]!) / 2);
      if (p.hx * hx + p.hy * hy < HAILING.straight) return;
    }
    if (
      !this.owned(life, this.pointAt(street, start)) ||
      !this.owned(life, middle) ||
      (this.borderAfter(street, start)?.at ?? Infinity) < at + border
    )
      return;
    const roadGap = width / 2 + HAILING.curb,
      along = (direction === 1 ? at : street.length - at) * perMeter;
    const spot: CurbSpot = {
      x: (middle.x - hy * roadGap) * perMeter,
      y: (middle.y + hx * roadGap) * perMeter,
      hx,
      hy,
      road: line,
      direction,
      roadWidth: width,
      roadGap,
      along,
    };
    // Farther from the junction it comes from than from the next one.
    const shifted = along + (direction * (after - before) * perMeter) / 2,
      reach = ((after + before) * perMeter) / 2;
    if (
      !inTile(spot) ||
      !life.scenes.curbside(spot) ||
      life.junctionIndex.near(line, shifted, reach) ||
      life.signals.near(line, along, signal * perMeter)
    )
      return;
    for (const site of life.scenes.sites)
      if (site.modes && Math.hypot(site.x - spot.x, site.y - spot.y) < stop * perMeter) return;
    return this.narrowed(life, spot) ? undefined : spot;
  }
  /** Whether something is in the way over part of the street near there. */
  private narrowed(life: TileLife, spot: Point): boolean {
    for (const { at: place, length } of this.narrows()) {
      const p = lngLatToTile(life.tile, ...place),
        off = Math.hypot(p.x - spot.x, p.y - spot.y) / life.perMeter;
      if (off < SERVICE_ROADS.narrow + length / 2) return true;
    }
    return false;
  }
  /**
   * Whether nothing fixed is in the way there, nor all the way over to it and back into the lane. With
   * `soon` it is answered at once, not only if there is time for it in this step.
   */
  roomAt(curb: Omit<Curb, 'off'>, soon = false): boolean {
    if (curb.through) return true;
    const { street, at, spot } = curb,
      { life, code, length } = street,
      { scenes, laneTerrain: terrain } = life,
      { curbs } = this.trialsIn(life),
      known = curbs.get(curbKey(curb));
    if (!terrain || known !== undefined) return known ?? true;
    if (!soon && this.spend(SERVICE_ROADS.over) < SERVICE_ROADS.over) {
      this.spent = true;
      return false;
    }
    const { length: long, width } = VEHICLES[PROBE.vehicle];
    const clear = (way: 1 | -1, reach: (probe: Mover) => number, exact: boolean): boolean => {
      let last: Point | undefined;
      const step = exact ? SERVICE_ROADS.exact : SERVICE_ROADS.rough;
      for (let run = 0, most = 0; run <= most; run += step) {
        const there = at + way * run,
          on = this.pointAt(street, there),
          probe = life.placeSeed(
            { ...PROBE, line: code >> 1, dir: code & 1 ? -1 : 1 },
            (code & 1 ? length - there : there) * life.perMeter,
          );
        if (!probe) return false;
        most = reach(probe);
        if (exact) {
          const hits = () => life.groundBodies(probe).some((body) => terrain.hits(body));
          if (scenes.asPulledOver(probe, spot, most, hits)) return false;
          continue;
        }
        const off = scenes.asPulledOver(probe, spot, most, () => life.offsetOf(probe)),
          x = on.x - on.hy * off,
          y = on.y + on.hx * off,
          // Its nose goes the way it moves.
          ahead = last ? Math.hypot(x - last.x, y - last.y) * way : 1,
          hx = last ? (x - last.x) / ahead : on.hx,
          hy = last ? (y - last.y) / ahead : on.hy;
        if (terrain.hits({ x, y, hx, hy, length: long, width })) return false;
        last = { x, y };
      }
      return true;
    };
    // It doesn't begin before it is out of the last corner.
    const over = (exact: boolean) =>
      clear(-1, (m) => Math.min(scenes.curbReach(m), at - FILLET.maxM), exact) &&
      clear(1, (m) => scenes.curbBack(m), exact);
    // Most curbs are out of the question at a glance, which is a lot faster.
    const room = over(false) && over(true);
    curbs.set(curbKey(curb), room);
    return room;
  }
  /** Something was in the way there after all. */
  closeCurb(curb: Curb) {
    this.trialsIn(curb.street.life).curbs.set(curbKey(curb), false);
  }

  /**
   * Where the streets that are wide enough come in over the edge of a part of each tile, m: just
   * outside of it, on the way in.
   */
  waysIn(edge: (life: TileLife) => Rect, width: number): Place[] {
    const found: Place[] = [];
    for (const life of this.lives) {
      const rect = edge(life);
      for (const { street, box } of this.streetsIn(life, rect, width)) {
        // Most streets are nowhere near the edge.
        if (within(box.x0, box.y0, rect) && within(box.x1, box.y1, rect)) continue;
        let out = false;
        for (let at = 0; at <= street.length; at += SERVICE_ROADS.look) {
          const { x, y } = this.pointAt(street, at),
            now = !within(x, y, rect);
          if (out && !now) found.push({ street, at: at - SERVICE_ROADS.look });
          out = now;
        }
      }
    }
    return found;
  }
  /**
   * The curbs in a part of each tile, all along its streets, and how far each is from a place in the
   * city. As with `curbsNear`, a vehicle may not fit in there.
   */
  curbsIn(part: (life: TileLife) => Rect, from: LngLat, width: number): Curb[] {
    const found: Curb[] = [];
    for (const life of this.lives) {
      const rect = part(life),
        p = lngLatToTile(life.tile, ...from);
      for (const { street } of this.streetsIn(life, rect, width))
        for (let at = SERVICE_ROADS.before; at <= street.length; at += SERVICE_ROADS.apart) {
          const { x, y } = this.pointAt(street, at),
            spot = within(x, y, rect) && this.legalAt(street, at);
          if (!spot) continue;
          const off = Math.hypot(spot.x - p.x, spot.y - p.y) / life.perMeter;
          found.push({ street, at, spot, off });
        }
    }
    return found;
  }
  /**
   * The streets in a part of a tile, or so near to it, m, that are wide enough, each way they are
   * driven, and their boxes.
   */
  private *streetsIn(life: TileLife, rect: Rect, width: number, near = 0) {
    const { kinds, starts, coords, oneway } = life.geo;
    for (let line = 0; line < kinds.length; line++) {
      if (!usableLines.vehicle.includes(kinds[line]! as LifeLine)) continue;
      if (roadWidth(life, line) < width) continue;
      const box: Rect = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (let v = starts[line]!; v < starts[line + 1]!; v++) {
        const x = coords[v * 2]! / life.perMeter,
          y = coords[v * 2 + 1]! / life.perMeter;
        box.x0 = Math.min(box.x0, x);
        box.y0 = Math.min(box.y0, y);
        box.x1 = Math.max(box.x1, x);
        box.y1 = Math.max(box.y1, y);
      }
      if (box.x1 < rect.x0 - near || box.x0 > rect.x1 + near) continue;
      if (box.y1 < rect.y0 - near || box.y0 > rect.y1 + near) continue;
      for (const code of [line * 2, line * 2 + 1])
        if (!oneway?.[line] || oneway[line] === (code & 1 ? -1 : 1))
          yield { street: this.street(life, code), box };
    }
  }

  /**
   * The nearest curbs to a place in the city within `reach` m, one to each street and direction, all
   * of them within a `range` of something, if there is one. A vehicle may not fit in there: ask
   * `roomAt`, and `curbBy` for the nearest on that street where one does.
   */
  curbsNear(at: LngLat, reach: number, width: number, range?: StopRange): Curb[] {
    const found: Curb[] = [];
    for (const life of this.lives) {
      const { kinds, oneway } = life.geo;
      for (let line = 0; line < kinds.length; line++) {
        if (!usableLines.vehicle.includes(kinds[line]! as LifeLine)) continue;
        if (roadWidth(life, line) < width) continue;
        const { x, y } = lngLatToTile(life.tile, ...at),
          p = { x: x / life.perMeter, y: y / life.perMeter };
        // The curbs are off its center line by half its width.
        const off = this.nearest(this.street(life, line * 2), p).off;
        if (off > reach + roadWidth(life, line) / 2 + HAILING.curb) continue;
        for (const code of [line * 2, line * 2 + 1]) {
          if (oneway?.[line] && oneway[line] !== (code & 1 ? -1 : 1)) continue;
          const street = this.street(life, code),
            curb = this.curbBy(street, at, reach, range, false);
          if (curb) found.push(curb);
        }
      }
    }
    return found.sort((a, b) => a.off - b.off);
  }
  /** A place in the middle of a street, for whoever drives over it the way that `heading` says. */
  placesAt(at: LngLat, heading: readonly [number, number]): Curb[] {
    const found: Curb[] = [];
    for (const life of this.lives) {
      const { x, y } = lngLatToTile(life.tile, ...at),
        p = { x: x / life.perMeter, y: y / life.perMeter };
      if (!this.owned(life, p)) continue;
      for (const { street } of this.streetsIn(life, { x0: p.x, y0: p.y, x1: p.x, y1: p.y }, 0, 1)) {
        const near = this.nearest(street, p),
          { hx, hy } = this.pointAt(street, near.at);
        if (near.off > SERVICE_ROADS.same || hx * heading[0] + hy * heading[1] < HAILING.straight)
          continue;
        const spot = { x, y, hx, hy, direction: street.code & 1 ? -1 : 1 } as CurbSpot;
        found.push({ street, at: near.at, spot, off: 0, through: true });
      }
    }
    return found;
  }
  /**
   * The places in the middle of the streets no farther than `reach` m from one, each way they are
   * driven, where one can stand in its lane; each with the curb beside it.
   */
  lanesNear(at: LngLat, reach: number, width: number): Lane[] {
    const found: Lane[] = [];
    for (const life of this.lives) {
      const { x, y } = lngLatToTile(life.tile, ...at),
        p = { x: x / life.perMeter, y: y / life.perMeter },
        here = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      for (const { street } of this.streetsIn(life, here, width, reach))
        for (let there = 0; there <= street.length; there += SERVICE_ROADS.step) {
          const off = dist(this.pointAt(street, there), p),
            lane = off <= reach && this.laneAt({ street, at: there });
          if (lane) found.push({ ...lane, off });
        }
    }
    return found;
  }
  /** One place like that, if it is one. */
  laneAt({ street, at }: Place): Lane | undefined {
    const { life, code, length } = street,
      { perMeter: pm } = life,
      line = code >> 1,
      { x, y, hx, hy } = this.pointAt(street, at),
      along = (code & 1 ? length - at : at) * pm;
    if (!this.owned(life, { x, y }) || !life.quietStreet(line, along, SERVICE_ROADS.lane)) return;
    const spot = { x: x * pm, y: y * pm, hx, hy, direction: code & 1 ? -1 : 1 } as CurbSpot;
    if (this.narrowed(life, spot)) return;
    const gap = roadWidth(life, line) / 2 + HAILING.curb;
    const curb = { x: (x - hy * gap) * pm, y: (y + hx * gap) * pm };
    return { street, at, off: 0, through: true, spot, curb };
  }
  /** The nearest curb on one street; none, too, if `spent`. */
  curbBy(
    street: Street,
    at: LngLat,
    reach: number,
    range?: StopRange,
    fits = true,
  ): Curb | undefined {
    const { tile, perMeter } = street.life,
      { x, y } = lngLatToTile(tile, ...at),
      middle = this.nearest(street, { x: x / perMeter, y: y / perMeter }).at,
      of = range && lngLatToTile(tile, ...range.of);
    const inRange = (spot: Point) => {
      if (!of) return true;
      const off = Math.hypot(spot.x - of.x, spot.y - of.y) / perMeter;
      return off >= range.from && off < range.to;
    };
    let best: Curb | undefined;
    for (let i = 0; i * SERVICE_ROADS.step <= reach; i++) {
      for (const side of i ? [-1, 1] : [1]) {
        const there = middle + i * side * SERVICE_ROADS.step,
          spot = this.legalAt(street, there);
        if (!spot || !inRange(spot)) continue;
        if (fits && !this.roomAt({ street, at: there, spot })) continue;
        const off = Math.hypot(spot.x - x, spot.y - y) / perMeter;
        if (off <= reach && off < (best?.off ?? Infinity)) best = { street, at: there, spot, off };
      }
      // Farther along, a straight street only gets farther away.
      if (this.spent) return;
      if (best) return best;
    }
    return;
  }
  private nearest({ x, y, along }: Street, p: Point): { at: number; off: number } {
    let best = { at: 0, off: Infinity };
    for (let i = 0; i < along.length - 1; i++) {
      const dx = x[i + 1]! - x[i]!,
        dy = y[i + 1]! - y[i]!,
        length = Math.hypot(dx, dy);
      if (!length) continue;
      const t = Math.max(0, Math.min(length, ((p.x - x[i]!) * dx + (p.y - y[i]!) * dy) / length));
      const off = Math.hypot(x[i]! + (dx * t) / length - p.x, y[i]! + (dy * t) / length - p.y);
      if (off < best.off) best = { at: along[i]! + t, off };
    }
    return best;
  }
}
