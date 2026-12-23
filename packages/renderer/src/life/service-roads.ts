/**
 * The way through the city for whoever is sent somewhere (life/service-vehicles.ts): the streets of
 * the loaded tiles as one network, across their borders, and the curbs along them where a big
 * vehicle can stand for a while. Everything is found from the geometry of the tiles alone.
 */
import { DEFAULT_ROAD_WIDTH_M, HAILING, laneLayout, ROAD_MARGIN_M, usableLines } from './config';
import { frameBetween } from './frames';
import { inTile, type LifeLine } from './geometry';
import type { CurbSpot } from './hailing';
import { INTERACTIONS } from './interactions';
import type { Narrow } from './narrows';
import type { Point } from './occupancy';
import type { StopRange } from './service-vehicles';
import type { Mover, TileLife } from './simulate';
import { lngLatToTile } from '../raster/tile-space';

export const SERVICE_ROADS = Object.freeze({
  /** What a turn, and turning round at the end of a dead end, cost next to the way itself, m. */
  turn: 15,
  back: 120,
  /** How far apart a street is looked at for where its tile ends, m. */
  look: 2,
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
  /** Along a street, curbs are looked for so far apart, m. */
  step: 3,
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
export type Place = { street: Street; at: number };
export type Way = {
  /** The streets one after another, from the one it starts on, and where each is got on. */
  streets: Place[];
  /** The exits there in the tile it starts in (`VehicleRouting.route`). */
  exits: number[];
  cost: number;
};

const roadWidth = (life: TileLife, line: number) => life.geo.widths[line] || DEFAULT_ROAD_WIDTH_M;
/** Something that looks for its place across a border: as wide as whatever may be sent. */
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
  lives: readonly TileLife[] = [];

  constructor(
    private readonly owns: (life: TileLife, p: Point) => boolean,
    private readonly narrows: () => Iterable<Narrow>,
  ) {}

  /** The tiles there are by now; whether they are others than before. */
  update(lives: Iterable<TileLife>): boolean {
    const now = [...lives];
    if (now.length === this.lives.length && now.every((life) => this.lives.includes(life)))
      return false;
    this.lives = now.sort(
      (a, b) => a.tile.z - b.tile.z || a.tile.x - b.tile.x || a.tile.y - b.tile.y,
    );
    this.borders = new WeakMap();
    return true;
  }

  street(life: TileLife, code: number): Street {
    let streets = this.streets.get(life);
    if (!streets) this.streets.set(life, (streets = new Map()));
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
      if (inside && !owned) borders.push({ at, on: this.across(street, at, p) });
      inside = owned;
    }
    return borders;
  }

  /** The same street in the tile next to its own, from just past the border on. */
  private across({ life, code, length }: Street, at: number, p: Point): Link | undefined {
    const tileUnits = { x: p.x * life.perMeter, y: p.y * life.perMeter };
    const next = this.lives.find((other) => {
      if (other === life) return false;
      const f = frameBetween(life.tile, other.tile);
      const q = { x: f.x + tileUnits.x * f.scale, y: f.y + tileUnits.y * f.scale };
      return inTile(q) && this.owns(other, q);
    });
    if (!next) return;
    const back = !!(code & 1);
    const probe = life.placeSeed(
      { ...PROBE, line: code >> 1, dir: back ? -1 : 1 },
      (back ? length - at : at) * life.perMeter,
    );
    const there = probe && next.projectFrom(probe, life, { insideTile: true });
    if (!there) return;
    const { street, at: entry } = this.placeOf(next, there);
    return { to: street, at: entry, cost: 0 };
  }

  /** The border it comes to next from `at`, if it leaves the tile before it ends. */
  borderAfter(street: Street, at: number): Border | undefined {
    return this.bordersOf(street).find((border) => border.at > at);
  }
  /** How far it can be driven in its tile from `at`, m along. */
  endOf(street: Street, at: number): number {
    return this.borderAfter(street, at)?.at ?? street.length;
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

  /**
   * The cheapest way from a place on, by the exits already `settled` first. `worth` says what it
   * takes to be content on a street that is got on at a place, m, if one can be; `pass`, what
   * driving through it costs for each metre, `Infinity` for not at all.
   */
  way(
    from: Place,
    settled: readonly number[],
    worth: (place: Place) => number | undefined,
    pass: (place: Place) => number = () => 1,
  ): Way | undefined {
    type Node = Place & { cost: number; code?: number; before?: Node };
    let node: Node = { ...from, cost: 0 };
    let best: { cost: number; node: Node } | undefined;
    const consider = (n: Node) => {
      const extra = worth(n);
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
        code: link.code,
        before: node,
      };
      consider(node);
      // What was settled in this tile says nothing about the next.
      if (link.code === undefined) break;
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
        if (!closed.has(link.to))
          open.push({
            street: link.to,
            at: link.at,
            cost: here.cost + across + link.cost,
            code: link.code,
            before: here,
          });
    }
    if (!best) return;
    const nodes: Node[] = [];
    for (let n: Node | undefined = best.node; n; n = n.before) nodes.unshift(n);
    return {
      streets: nodes.map(({ street, at }) => ({ street, at })),
      exits: this.exitsOf(nodes),
      cost: best.cost,
    };
  }

  /**
   * The exits a driver takes on this way, as the tile it starts in knows them. A corner just past
   * the border counts too: it is chosen before the vehicle gets there.
   */
  private exitsOf(nodes: readonly (Place & { code?: number })[]): number[] {
    const exits: number[] = [];
    for (let i = 1; i < nodes.length; i++) {
      const { code } = nodes[i]!;
      if (code !== undefined) {
        exits.push(code);
        continue;
      }
      const before = nodes[i - 1]!.street,
        after = nodes[i + 1];
      if (after?.code === undefined) break;
      const { life } = before,
        line = before.code >> 1,
        dir = before.code & 1 ? -1 : 1;
      const end = dir === 1 ? life.geo.starts[line + 1]! - 1 : life.geo.starts[line]!;
      const way = this.pointAt(after.street, after.at + 1);
      const same = life
        .exitOptions({ kind: 'vehicle', line, dir }, end)
        .map((exit) => ({ exit, heading: life.endHeading(exit, end) }))
        .find(({ heading: [hx, hy] }) => hx * way.hx + hy * way.hy > 0.95);
      if (same) exits.push(same.exit);
      break;
    }
    return exits;
  }

  /**
   * The curb so far along a street, m, if one may stand there for a while: clear of junctions,
   * signals, crossings, parked cars and narrows, on a straight stretch, and with room behind for
   * those who wait.
   */
  curbAt(street: Street, at: number): CurbSpot | undefined {
    const { life, code } = street,
      { perMeter } = life,
      line = code >> 1,
      direction = code & 1 ? -1 : 1;
    const { after, border, signal, stop, narrow } = SERVICE_ROADS;
    const width = roadWidth(life, line),
      lanes = laneLayout(width, life.geo.oneway?.[line] ?? 0);
    // Out of the innermost lane it takes the more road to get to the curb the wider the street is.
    const across = width / 2 - ROAD_MARGIN_M - (lanes.start + lanes.width / 2);
    const before = Math.max(SERVICE_ROADS.before, INTERACTIONS.curbTightest * across);
    const start = at - before;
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
    for (const { at: place, length } of this.narrows()) {
      const p = lngLatToTile(life.tile, ...place);
      if (Math.hypot(p.x - spot.x, p.y - spot.y) < (narrow + length / 2) * perMeter) return;
    }
    return spot;
  }

  /**
   * Where the streets that are wide enough come in over the edge of a part of each tile, m: just
   * outside of it, on the way in.
   */
  waysIn(edge: (life: TileLife) => Rect, width: number): Place[] {
    const found: Place[] = [];
    for (const life of this.lives) {
      const { kinds, starts, coords, oneway } = life.geo,
        rect = edge(life);
      const outside = ({ x, y }: Point) => x < rect.x0 || x > rect.x1 || y < rect.y0 || y > rect.y1;
      for (let line = 0; line < kinds.length; line++) {
        if (!usableLines.vehicle.includes(kinds[line]! as LifeLine)) continue;
        if (roadWidth(life, line) < width) continue;
        // Most streets are nowhere near the edge.
        let x0 = Infinity,
          y0 = Infinity,
          x1 = -Infinity,
          y1 = -Infinity;
        for (let v = starts[line]!; v < starts[line + 1]!; v++) {
          const x = coords[v * 2]! / life.perMeter,
            y = coords[v * 2 + 1]! / life.perMeter;
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
        if (x1 < rect.x0 || x0 > rect.x1 || y1 < rect.y0 || y0 > rect.y1) continue;
        if (x0 >= rect.x0 && x1 <= rect.x1 && y0 >= rect.y0 && y1 <= rect.y1) continue;
        for (const code of [line * 2, line * 2 + 1]) {
          if (oneway?.[line] && oneway[line] !== (code & 1 ? -1 : 1)) continue;
          const street = this.street(life, code);
          let out = false;
          for (let at = 0; at <= street.length; at += SERVICE_ROADS.look) {
            const now = outside(this.pointAt(street, at));
            if (out && !now) found.push({ street, at: at - SERVICE_ROADS.look });
            out = now;
          }
        }
      }
    }
    return found;
  }

  /**
   * The nearest curbs to a place in the city within `reach` m, one to each street and direction, and
   * all of them within a `range` of something, if there is one.
   */
  curbsNear(at: readonly [number, number], reach: number, width: number, range?: StopRange) {
    const found: (Place & { spot: CurbSpot; off: number })[] = [];
    for (const life of this.lives) {
      const { x, y } = lngLatToTile(life.tile, ...at),
        p = { x: x / life.perMeter, y: y / life.perMeter },
        near = range && lngLatToTile(life.tile, ...range.of);
      const inRange = (spot: Point) => {
        if (!near) return true;
        const off = Math.hypot(spot.x - near.x, spot.y - near.y) / life.perMeter;
        return off >= range!.from && off < range!.to;
      };
      const { kinds, oneway } = life.geo;
      for (let line = 0; line < kinds.length; line++) {
        if (!usableLines.vehicle.includes(kinds[line]! as LifeLine)) continue;
        if (roadWidth(life, line) < width) continue;
        const forward = this.street(life, line * 2);
        const nearest = this.nearest(forward, p);
        if (nearest.off > reach) continue;
        for (const code of [line * 2, line * 2 + 1]) {
          if (oneway?.[line] && oneway[line] !== (code & 1 ? -1 : 1)) continue;
          const street = this.street(life, code),
            middle = code & 1 ? forward.length - nearest.at : nearest.at;
          let best: (typeof found)[number] | undefined;
          for (let i = 0; i * SERVICE_ROADS.step <= reach; i++)
            for (const side of i ? [-1, 1] : [1]) {
              const there = middle + i * side * SERVICE_ROADS.step,
                spot = this.curbAt(street, there);
              if (!spot || !inRange(spot)) continue;
              const off = Math.hypot(spot.x - x, spot.y - y) / life.perMeter;
              if (off <= reach && off < (best?.off ?? Infinity))
                best = { street, at: there, spot, off };
              // Farther along, a straight street only gets farther away.
              else if (best) i = Infinity;
            }
          if (best) found.push(best);
        }
      }
    }
    return found.sort((a, b) => a.off - b.off);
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
