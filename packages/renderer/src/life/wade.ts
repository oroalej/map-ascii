/**
 * How whoever is out takes the water in the low streets (SPEC.md §4 "Storms", life/flood.ts). All go
 * slower the deeper it is, and nobody lingers in it. Light vehicles stay out of the deep: they take
 * another street where they have the choice, and one that comes to it on the way stops, looks and
 * turns round. Where that can't be done it creeps through, as the heavy ones do, so nobody ever waits
 * for the water to go. Only while there is water does a tile have a `Wading` at all, and no random
 * stream is drawn from for it.
 */
import { EXTENT, tileToLngLat } from '../raster/tile-space';
import { JUNCTION, kinematicsOf } from './config';
import { share } from './driving';
import {
  depthAt,
  FLOOD,
  lowAt,
  metersFrom,
  pondAt,
  PONDS,
  WADE,
  type Flood,
  type Pond,
} from './flood';
import { approach } from './motion';
import type { Gatherer, GroundAgent, Mover, TileLife } from './simulate';
import { ramp, type Meters } from './sky';
import { VEHICLES } from './vehicles';

const WADING = {
  /** How deep, m, and what share of their speed vehicles keep there. */
  drive: [
    [WADE.wet, 1],
    [0.1, 0.7],
    [0.25, 0.45],
    [0.4, 0.3],
  ],
  /** For the line crew's truck, high as it stands, it counts as so much of that: people wait for it. */
  high: 0.5,
  /** How deep, m, and how fast people and animals get on there at most, m/s. */
  walk: [
    [WADE.wet, 1.2],
    [0.1, 0.75],
    [0.32, 0.45],
  ],
  /** The land is looked at this often along a street, and beside it in squares this wide, m. */
  station: 3,
  square: 1.5,
  /** So far along the next street a light vehicle's driver sees deep water before turning in, m. */
  sight: 90,
  /** Seen from afar, water is braked for with only so much of what the brakes can do. */
  gently: 0.6,
  /** What it leaves between its nose and the deep, m. */
  short: 0.8,
  /** How long it looks, s, and how much longer it tries to turn before it goes through. */
  look: [1, 2],
  lookSalt: 2741.337,
  patience: 2.5,
  /**
   * Turning round takes it so many times as long as where a street ends (life/swing.ts). It goes at
   * this pace meanwhile, m/s, at first and by the end, so that it comes out of its turn on the move.
   */
  round: { slower: 2.2, pace: [0.3, 2.8] },
  /** Nose to nose with somebody in a narrow street under water, a light one soon gives way, s. */
  giveUp: 8,
  /** After so many turns no further than this from each other, m, it is shut in, and goes through. */
  turns: 2,
  about: 120,
} as const;

/** Half a tire deep, their engines are under water (the MMDA's flood gauge). */
const LIGHT: ReadonlySet<string | undefined> = new Set([
  'car',
  'motorcycle',
  'tricycle',
  'bicycle',
  'pedicab',
]);

type Steps = readonly (readonly [depth: number, value: number])[];
/** Between two steps a mix of both, and before the first and past the last as there. */
function between(steps: Steps, depth: number): number {
  for (let i = 1; i < steps.length; i++) {
    const [to, value] = steps[i]!;
    if (depth >= to) continue;
    const [from, was] = steps[i - 1]!;
    return was + (value - was) * ramp(depth, from, to);
  }
  return steps[steps.length - 1]![1];
}
/** The share of its speed a vehicle keeps in water so deep. */
export const drivingShare = (depth: number): number => between(WADING.drive, depth);
/** How fast people and animals get on in it at most, m/s. */
export const wadingPace = (depth: number): number =>
  depth <= WADE.wet ? Infinity : between(WADING.walk, depth);

/** Whether a vehicle has somebody waiting for it somewhere, whatever is on the way. */
export const onCall = ({ routing }: Mover): boolean =>
  !!routing?.route && routing.turns < routing.route.from + routing.route.exits.length;

/** Where a street is entered: how far along its line (tile units), and which way. */
type Entry = { line: number; dir: 1 | -1; along: number };
/** What a light vehicle that has come to deep water is about. */
type Look = {
  waited: number;
  through: boolean;
  entered: boolean;
  /** How often it has turned round hereabouts, and where it did so last, tile units. */
  turned: number;
  x: number;
  y: number;
};

export class Wading {
  private level = 0;
  /** The water over the clogged drains that are on the tile. */
  private ponds: readonly Pond[] = [];
  /** How low the land lies along each line, and in the squares beside; that never changes. */
  private readonly lines = new Map<number, Float32Array>();
  private readonly squares = new Map<number, number>();
  private readonly looks = new WeakMap<Mover, Look>();
  /** The tile's corner, m from the flood's anchor, and how many of those a tile unit is. */
  private readonly origin: readonly [number, number];
  private readonly scale: number;

  constructor(
    private readonly life: TileLife,
    private readonly along: Float64Array,
    private readonly flood: Flood,
  ) {
    const corner = (x: number, y: number) =>
      metersFrom(flood.anchor, ...tileToLngLat(life.tile, { x, y }));
    this.origin = corner(0, 0);
    this.scale = (corner(1024, 0)[0] - this.origin[0]) / 1024;
  }

  /** The water stands like this now. */
  rise({ level, ponds = [] }: Flood) {
    this.level = level;
    const [east, south] = this.placeOf(EXTENT, EXTENT);
    this.ponds = ponds.filter(
      ({ at: [x, y], long }) =>
        x > this.origin[0] - 2 * long &&
        x < east + 2 * long &&
        y > this.origin[1] - 2 * long &&
        y < south + 2 * long,
    );
  }

  /** A place on the tile, m from the flood's anchor. */
  private placeOf(x: number, y: number): Meters {
    const { origin, scale } = this;
    return [origin[0] + x * scale, origin[1] + y * scale];
  }
  private low(x: number, y: number): number {
    return lowAt(this.placeOf(x, y), this.flood.lowlands);
  }
  /** So low as the land lies there, how deep it is under water, with that over a clogged drain. */
  private under(low: number, x: number, y: number): number {
    const deep = depthAt(low, this.level);
    return this.ponds.length ? Math.max(deep, pondAt(this.placeOf(x, y), this.ponds)) : deep;
  }
  /** How deep the street is under water at a place (tile units), m; dry from 0 down. */
  depth(x: number, y: number): number {
    const size = WADING.square * this.life.perMeter;
    const i = Math.round(x / size),
      j = Math.round(y / size),
      key = i * 65536 + j;
    let low = this.squares.get(key);
    if (low === undefined) this.squares.set(key, (low = this.low(i * size, j * size)));
    return this.under(low, x, y);
  }
  /** The same where somebody on foot stands: beside the streets the ground is a kerb higher. */
  afoot(who: GroundAgent): number {
    const street = this.depth(who.x, who.y);
    return street > WADE.wet && this.life.canIdle(who) ? street - FLOOD.kerb : street;
  }
  /** Whether somebody is in the water over a clogged drain, or so near it, m. */
  besidePond({ x, y }: GroundAgent, within = 6): boolean {
    const at = this.placeOf(x, y);
    return this.ponds.some(
      (pond) =>
        Math.hypot(pond.at[0] - at[0], pond.at[1] - at[1]) < within + PONDS.slim * pond.long,
    );
  }
  /** How fast somebody on foot gets on at most, tile units per second. */
  stride(who: GroundAgent): number {
    return wadingPace(this.afoot(who)) * this.life.perMeter;
  }

  /** How low a street lies every `WADING.station` meters from its line's start. */
  private lowsOf(line: number): Float32Array {
    let lows = this.lines.get(line);
    if (lows) return lows;
    const { coords, starts } = this.life.geo,
      { along } = this;
    const last = starts[line + 1]! - 1,
      step = WADING.station * this.life.perMeter;
    lows = new Float32Array(Math.ceil(along[last]! / step) + 1);
    for (let i = 0, v = starts[line]!; i < lows.length; i++) {
      const at = Math.min(along[last]!, i * step);
      while (v < last - 1 && along[v + 1]! < at) v++;
      const t = (at - along[v]!) / (along[v + 1]! - along[v]! || 1);
      const x = coords[v * 2]!,
        y = coords[v * 2 + 1]!;
      lows[i] = this.low(x + (coords[v * 2 + 2]! - x) * t, y + (coords[v * 2 + 3]! - y) * t);
    }
    this.lines.set(line, lows);
    return lows;
  }
  /**
   * How deep it is so far (tile units) along a line, m; also over a clogged drain, for one that goes so
   * far to the `right` of the line's middle, as it runs, tile units.
   */
  private depthOn(line: number, at: number, right?: number): number {
    const deep = this.floodedOn(line, at);
    if (right === undefined) return deep;
    const { coords, starts } = this.life.geo,
      { along } = this;
    const last = starts[line + 1]! - 1;
    let v = starts[line]!;
    while (v < last - 1 && along[v + 1]! < at) v++;
    const long = along[v + 1]! - along[v]! || 1,
      on = at - along[v]!;
    const hx = (coords[v * 2 + 2]! - coords[v * 2]!) / long,
      hy = (coords[v * 2 + 3]! - coords[v * 2 + 1]!) / long;
    const x = coords[v * 2]! + hx * on - hy * right,
      y = coords[v * 2 + 1]! + hy * on + hx * right;
    return Math.max(deep, pondAt(this.placeOf(x, y), this.ponds));
  }
  private floodedOn(line: number, at: number): number {
    const lows = this.lowsOf(line);
    const i = Math.max(0, Math.min(lows.length - 1, at / (WADING.station * this.life.perMeter)));
    const from = lows[Math.floor(i)]!;
    return depthAt(from + (lows[Math.ceil(i)]! - from) * (i % 1), this.level);
  }
  /** Whether there is water over a clogged drain within so many tile units of somebody. */
  private nearsPond({ x, y }: Mover, within: number): boolean {
    const [east, south] = this.placeOf(x, y);
    return this.ponds.some(
      ({ at, long }) =>
        Math.hypot(at[0] - east, at[1] - south) < within / this.life.perMeter + 1.5 * long,
    );
  }
  private progress(m: Mover): number {
    return this.along[m.from]! + m.dir * m.d;
  }
  /** How far it is to the line's end, tile units. */
  private left({ line, dir, along }: Entry): number {
    return dir === 1 ? this.life.lineLength(line) - along : along;
  }
  /** How far the street goes on until it is too deep for a light vehicle, m, within `reach`. */
  private deepAhead(entry: Entry, reach: number): number | undefined {
    const pm = this.life.perMeter,
      end = Math.min(reach, this.left(entry) / pm);
    let was = 0;
    for (let s = 0; s <= end; s += WADING.station) {
      const depth = this.depthOn(entry.line, entry.along + entry.dir * s * pm);
      if (depth > WADE.light)
        return s && s - (WADING.station * (depth - WADE.light)) / (depth - was);
      was = depth;
    }
    return undefined;
  }

  /**
   * What is ahead of a vehicle on its street, m: where the water is no deeper than `shallow` any more,
   * if that is within `reach`, and how far the street goes on without a junction and with no rails
   * nearer than `more`, so much `more` at most.
   */
  ahead(m: Mover, shallow: number, reach: number, more: number) {
    const { junctionIndex, railCrossings, perMeter: pm } = this.life;
    const at = this.progress(m),
      left = this.left({ line: m.line, dir: m.dir, along: at }) / pm;
    let shore: number | undefined;
    for (let s = 0; s <= reach + more; s += WADING.station) {
      const there = at + m.dir * s * pm;
      if (
        s > left ||
        junctionIndex.near(m.line, there, 0) ||
        railCrossings.near(m.line, there, more * pm)
      )
        return { shore, room: s };
      if (s <= reach && shore === undefined && this.depthOn(m.line, there) <= shallow) shore = s;
    }
    return { shore, room: reach + more };
  }

  /** The street a vehicle has chosen to go on by. */
  private next(m: Mover): Entry | undefined {
    const exit = m.routing?.plan?.exit ?? m.next;
    if (exit === undefined || exit < 0) return undefined;
    const { starts } = this.life.geo;
    return this.life.directedExit(exit, m.dir === 1 ? starts[m.line + 1]! - 1 : starts[m.line]!);
  }
  /** The speed a vehicle that would go at `speed` has for the water it is in and comes to. */
  drive(m: Mover, speed: number): number {
    if (m.kind !== 'vehicle' || !m.vehicle) return speed;
    const pm = this.life.perMeter,
      brake = kinematicsOf(m.vehicle).brake * WADING.gently,
      half = VEHICLES[m.vehicle].length / 2;
    const at = this.progress(m),
      left = this.left({ line: m.line, dir: m.dir, along: at });
    const reach = ((m.v ?? m.speed) / pm) ** 2 / (2 * brake) + half + WADING.station;
    const next = reach * pm > left ? this.next(m) : undefined;
    // Only the lane that it covers is slowed down by it.
    const right = this.nearsPond(m, reach * pm) ? this.life.offsetOf(m) * pm : undefined;
    const onto = (dir: number) => right && right * dir;
    // Nobody rushes through water.
    const own = Math.min(speed, m.speed);
    const counts = m.vehicle === 'linetruck' ? WADING.high : 1;
    const [from, to] = WADING.round.pace;
    const turned = m.swing ? 1 - m.swing.left / m.swing.seconds : 1;
    let pace = m.swing ? Math.min(speed, (from + (to - from) * turned ** 2) * pm) : speed;
    for (let s = 0; s <= reach; s += WADING.station) {
      const over = s * pm - left;
      if (over > 0 && !next) break;
      const depth =
        over > 0
          ? this.depthOn(next!.line, next!.along + next!.dir * over, onto(next!.dir))
          : this.depthOn(m.line, at + m.dir * s * pm, onto(m.dir));
      if (depth > WADE.wet)
        pace = Math.min(
          pace,
          approach(Math.max(0, s - half) * pm, own * drivingShare(depth * counts), brake * pm),
        );
    }
    return pace;
  }

  /** How fast somebody goes through the water, m/s, for the wake they leave; undefined out of it. */
  pace(who: Mover | Gatherer, still: boolean): number | undefined {
    const drives = 'kind' in who && who.kind === 'vehicle';
    if ((drives ? this.depth(who.x, who.y) : this.afoot(who)) <= WADE.wet) return undefined;
    if (still || who.pause > 0) return 0;
    const { perMeter: pm, scenes } = this.life;
    if (!('kind' in who)) return (who.pace ?? 0) / pm;
    // On a visit nobody counts their speed.
    const speed = scenes.visits.has(who)
      ? scenes.still(who)
        ? 0
        : Math.min(who.speed, this.stride(who))
      : (who.v ?? who.speed);
    return speed / pm;
  }
  /** Whether water stands here in which a light vehicle isn't to be found. */
  floods(m: Mover): boolean {
    return LIGHT.has(m.vehicle) && this.depthOn(m.line, this.progress(m)) > WADE.light;
  }
  /** Whether deep water is in sight along the way on that a light vehicle has chosen. */
  shut(m: Mover, exit: number, vertex: number): boolean {
    return (
      LIGHT.has(m.vehicle) &&
      this.deepAhead(this.life.directedExit(exit, vertex), WADING.sight) !== undefined
    );
  }
  /** Of the ways on, those without deep water in sight; all of them if there is none, or it is no matter. */
  open(m: Mover, exits: readonly number[], vertex: number): readonly number[] {
    if (exits.length < 2 || !LIGHT.has(m.vehicle)) return exits;
    const dry = exits.filter(
      (code) => this.deepAhead(this.life.directedExit(code, vertex), WADING.sight) === undefined,
    );
    return dry.length ? dry : exits;
  }

  /** How far ahead a light vehicle stops for deep water, m, so that it can turn round there. */
  private room(m: Mover, deep: number): number | undefined {
    const { geo, junctionIndex, railCrossings, perMeter: pm } = this.life;
    const length = VEHICLES[m.vehicle!].length,
      at = this.progress(m);
    // A meter back each time: off a junction or the rails, and with its own length of straight
    // street behind it, which `recoverVehicle` asks for.
    for (let room = deep - length / 2 - WADING.short; room > -WADING.short; room--) {
      const stop = at + m.dir * room * pm;
      let v = m.from;
      while (
        m.dir * (stop - this.along[v + m.dir]!) > 0 &&
        v + m.dir > geo.starts[m.line]! &&
        v + m.dir < geo.starts[m.line + 1]! - 1
      )
        v += m.dir;
      if (
        m.dir * (stop - this.along[v]!) > (length + 0.1) * pm &&
        !junctionIndex.near(m.line, stop, (length / 2 + 0.5) * pm) &&
        !railCrossings.near(m.line, stop, length * 1.5 * pm)
      )
        return Math.max(0, room);
    }
    return undefined;
  }
  /** Where turning round is out of the question from the start. */
  private bound(m: Mover): boolean {
    return (
      !!this.life.geo.oneway?.[m.line] ||
      !!m.emergency ||
      onCall(m) ||
      this.life.scenes.services.has(m)
    );
  }
  /**
   * Stop a light vehicle short of deep water. Whether it has looked long enough to turn round now;
   * one that is already in it, or can't turn, goes through.
   */
  halt(m: Mover, dt: number, out: { target: number }): boolean {
    if (!LIGHT.has(m.vehicle)) return false;
    const pm = this.life.perMeter,
      brake = kinematicsOf(m.vehicle).brake * WADING.gently,
      { length } = VEHICLES[m.vehicle!];
    const deep = this.deepAhead(
      { line: m.line, dir: m.dir, along: this.progress(m) },
      ((m.v ?? m.speed) / pm) ** 2 / (2 * brake) + 1.5 * length + 2 * WADING.station,
    );
    let look = this.looks.get(m);
    if (!deep) {
      // Once it has been through it, the next water is a new one.
      if (look?.entered && deep === undefined) this.looks.delete(m);
      else if (look) Object.assign(look, { waited: 0, entered: deep === 0 });
      return false;
    }
    if (!look || Math.hypot(m.x - look.x, m.y - look.y) > WADING.about * pm)
      this.looks.set(
        m,
        (look = { waited: 0, through: false, entered: false, turned: 0, x: m.x, y: m.y }),
      );
    const room =
      look.through || look.turned >= WADING.turns || this.bound(m) ? undefined : this.room(m, deep);
    if (room === undefined) {
      look.through = true;
      return false;
    }
    out.target = Math.min(out.target, approach(room * pm, 0, brake * pm));
    if (room > WADING.short || (m.v ?? 0) > 0.3 * pm) return false;
    look.waited += dt;
    const seen = share(m, WADING.look, WADING.lookSalt);
    look.through = look.waited > seen + WADING.patience;
    return look.waited >= seen;
  }
  /** How long it stands blocked before it turns back, s. */
  giveUp(m: Mover): number {
    return LIGHT.has(m.vehicle) && this.depth(m.x, m.y) > WADE.wet
      ? WADING.giveUp
      : JUNCTION.giveUp;
  }
  /** It has turned round: seen to do so with care, and not as if it flipped. */
  turned(m: Mover) {
    if (m.swing) m.swing.left = m.swing.seconds *= WADING.round.slower;
    const look = this.looks.get(m);
    if (look) Object.assign(look, { waited: 0, turned: look.turned + 1, x: m.x, y: m.y });
  }
}
