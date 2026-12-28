/** Where the lanes run along a line, bent round what stands in the way. */
import { ROAD_AVOID, TIGHT } from '../config';
import { bendReaches } from '../curves';
import { LifeLine } from '../geometry';
import {
  bendAt,
  bendClears,
  bendSlope,
  type Box,
  giveRoom,
  LANE_BEND,
  laneBend,
  type LaneSpec,
  laneSweep,
} from '../lane-clearance';
import { approach } from '../motion';
import { type CraftType, VEHICLES } from '../vehicles';
import { KIND_INDEX, LONGEST_ROAD_VEHICLE_M, type Mover, NOWHERE, VEHICLE_KINDS } from './actors';
import { laneMiddle, laneOf, mergeLane } from './carriageway';
import { enteredTurn, jointTurn, wideTurn } from './corners';
import {
  acrossVertex,
  acrossVertexSlope,
  CARRY,
  carryLength,
  easedCarry,
  handoffHalf,
  type RoadTurn,
} from './lane-curves';
import { laneBounds, lastVertex, travelPoints } from './lines';
import type { TileLife } from './tile-life';

export function laneSpec(
  life: TileLife,
  vehicle: CraftType,
  line: number,
  dir: 1 | -1,
  preference: number,
): LaneSpec {
  const spec = VEHICLES[vehicle],
    base = laneMiddle(life, vehicle, line, preference);
  const [lo, hi] = laneBounds(life, spec.width, line);
  return {
    points: travelPoints(life, line, dir),
    perMeter: life.perMeter,
    base,
    lo: Math.min(lo, base),
    hi: Math.max(hi, base),
    length: spec.length,
    width: spec.width,
    shared: !life.geo.oneway?.[line],
  };
}

/** All that anyone on a line can touch lies in this box, m. */
function streetBox(life: TileLife, line: number): Box {
  // Any lane of any vehicle reaches at most this far from the centre line.
  const reach = life.roadWidth(line) / 2 + ROAD_AVOID.shoulder + LONGEST_ROAD_VEHICLE_M;
  const c = life.geo.coords,
    pm = life.perMeter;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let v = life.first(line); v <= lastVertex(life, line); v++) {
    x0 = Math.min(x0, c[v * 2]!);
    y0 = Math.min(y0, c[v * 2 + 1]!);
    x1 = Math.max(x1, c[v * 2]!);
    y1 = Math.max(y1, c[v * 2 + 1]!);
  }
  return [x0 / pm - reach, y0 / pm - reach, x1 / pm + reach, y1 / pm + reach];
}

/**
 * What stands along the streets is different in these boxes, m, or anywhere (without them): the
 * lanes there are worked out again when somebody asks. The rest stay, which is nearly all of them
 * when a tile comes or goes beside this one.
 */
export function forgetLanes(life: TileLife, boxes: readonly Box[] | undefined) {
  const { laneNear, laneBends, plainBends, tights, sweeps } = life;
  if (!boxes || laneNear.length !== life.geo.kinds.length) {
    life.laneNear = new Uint8Array(life.geo.kinds.length);
    for (const known of [laneBends, plainBends, tights, sweeps]) known.clear();
    return;
  }
  for (let line = 0; line < laneNear.length; line++) {
    if (!laneNear[line]) continue;
    const [x0, y0, x1, y1] = streetBox(life, line);
    if (boxes.some((b) => b[0] <= x1 && b[2] >= x0 && b[1] <= y1 && b[3] >= y0)) laneNear[line] = 0;
  }
  for (const known of [laneBends, plainBends, tights])
    for (const key of known.keys())
      if (!laneNear[Math.floor(key / LANE_KEYS / VEHICLE_KINDS.length / 2)]) known.delete(key);
  for (const key of sweeps.keys()) if (!laneNear[key >> 1]) sweeps.delete(key);
}

/** How a lane bends around the fixed obstacles along `line`. */
export function fixedBend(
  life: TileLife,
  vehicle: CraftType,
  line: number,
  dir: 1 | -1,
  preference: number,
): Float32Array | undefined {
  if (life.laneNear[line] === 0) {
    life.laneNear[line] = life.laneTerrain!.near(...streetBox(life, line)) ? 2 : 1;
  }
  if (life.laneNear[line] === 1) return;
  const key = laneKey(life, vehicle, line, dir, preference);
  let bend = life.laneBends.get(key);
  if (bend === undefined) {
    const spec = laneSpec(life, vehicle, line, dir, preference),
      round = plainBend(life, key, spec),
      against = life.geo.oneway?.[line] ? undefined : sweepAgainst(life, line, dir);
    bend = (against ? giveRoom(spec, round, against, life.laneTerrain!) : round) ?? null;
    life.laneBends.set(key, bend);
  }
  return bend ?? undefined;
}

/**
 * How a lane bends around the fixed obstacles, whoever comes the other way. A jeepney's is asked
 * for twice: for its own lane, and by those it comes against.
 */
function plainBend(life: TileLife, key: number, spec: LaneSpec): Float32Array | undefined {
  let bend = life.plainBends.get(key);
  if (bend === undefined)
    life.plainBends.set(key, (bend = laneBend(spec, life.laneTerrain!) ?? null));
  return bend ?? undefined;
}

/** More than a street has lanes one way, and one for whoever keeps to the curb. */
const LANE_KEYS = 16;

/** One whole number for a lane of a line, a way along it and a craft. */
function laneKey(
  life: TileLife,
  vehicle: CraftType,
  line: number,
  dir: 1 | -1,
  preference: number,
): number {
  const lanes = life.directionalLanes(line).count;
  const index = VEHICLES[vehicle].curb
    ? lanes
    : Math.min(lanes - 1, Math.floor(preference * lanes));
  return (
    ((line * 2 + (dir === 1 ? 1 : 0)) * VEHICLE_KINDS.length + KIND_INDEX[vehicle]) * LANE_KEYS +
    index
  );
}

function tightsOf(
  life: TileLife,
  vehicle: CraftType,
  line: number,
  dir: 1 | -1,
  preference: number,
) {
  const bend = fixedBend(life, vehicle, line, dir, preference);
  if (life.laneNear[line] === 1) return NOWHERE;
  const key = laneKey(life, vehicle, line, dir, preference);
  let spots = life.tights.get(key);
  if (spots === undefined) {
    const spec = laneSpec(life, vehicle, line, dir, preference),
      total = life.lineLength(line) / life.perMeter - TIGHT.end,
      found: number[] = [];
    for (let s = TIGHT.end; s <= total; s += TIGHT.sampleM) {
      if (bendClears(spec, bend, life.laneTerrain!, s, s)) continue;
      if (found.length && s - found[found.length - 1]! <= TIGHT.gap) found[found.length - 1] = s;
      else found.push(s, s);
    }
    life.tights.set(key, (spots = found.length ? found : NOWHERE));
  }
  return spots;
}

/**
 * Nobody drives fast into a gap too tight for it: it slows down, and feels its way through. Once
 * something has stopped it, its recovery sets the pace.
 */
export function tightTarget(life: TileLife, m: Mover, target: number): number {
  if (!life.laneTerrain || life.laneNear[m.line] === 1) return target;
  if (m.terrainWait !== undefined || m.roadBackoff !== undefined || m.roadSteering !== undefined)
    return target;
  if (life.geo.kinds[m.line]! > LifeLine.roadMinor) return target;
  const spots = tightsOf(life, m.vehicle!, m.line, m.dir, m.chosenLane ?? m.lane);
  if (!spots.length) return target;
  const at = life.travelled(m),
    pm = life.perMeter;
  for (let i = 0; i < spots.length; i += 2) {
    if (at > spots[i + 1]!) continue;
    const room = Math.max(0, spots[i]! - at - TIGHT.sampleM) * pm;
    return Math.min(target, approach(room, TIGHT.pace * pm, TIGHT.brake * pm));
  }
  return target;
}

/** The same for whoever comes against `dir`: a jeepney's lane, as wide as most of them get. */
function sweepAgainst(life: TileLife, line: number, dir: 1 | -1): Float32Array | undefined {
  const key = line * 2 + (dir === 1 ? 1 : 0);
  let sweep = life.sweeps.get(key);
  if (sweep === undefined) {
    const way = dir === 1 ? -1 : 1,
      spec = laneSpec(life, 'jeepney', line, way, 0),
      bend = plainBend(life, laneKey(life, 'jeepney', line, way, 0), spec);
    life.sweeps.set(key, (sweep = bend ? laneSweep(spec, bend) : null));
  }
  return sweep ?? undefined;
}

/**
 * How a vehicle's lane on `line` meets its lane on the next line (`code` its exit, `ahead`) or the
 * last one (`code` its arrival) where the road runs on straight. It moves `delta` over to the
 * other's lane across the vertex. The larger of two bends round obstacles holds there, and the
 * other line eases it off, starting at its slope. At a turn the corner takes all that in.
 */
function joinLanes(
  life: TileLife,
  m: Mover,
  line: number,
  dir: 1 | -1,
  code: number | undefined,
  ahead: boolean,
  entered?: Mover['entered'],
) {
  const out = life.joined;
  out.delta = out.half = out.carry = out.run = out.length = out.hold = 0;
  const start = dir === 1 ? life.first(line) : lastVertex(life, line),
    vertex = ahead ? lastVertex(life, line) + life.first(line) - start : (entered?.vertex ?? start);
  const turn =
    code === undefined
      ? entered && enteredTurn(life, m, entered)
      : ahead
        ? jointTurn(life, line * 2 + (dir === 1 ? 1 : 0), code, vertex)
        : jointTurn(life, code, line * 2 + (dir === 1 ? 0 : 1), vertex);
  const wide = turn && wideTurn(life, turn, m);
  if (wide) {
    out.carry = ahead ? -wide.in : -wide.out;
    out.length = ahead ? wide.easeIn : wide.easeOut;
    out.hold = ahead ? wide.holdIn : wide.holdOut;
  }
  if (!turn?.straight) return out;
  const other = ahead ? turn.outLine : turn.inLine,
    otherDir = ahead ? turn.outDir : turn.inDir;
  const length = life.lineLength(line) / life.perMeter,
    their = life.lineLength(other) / life.perMeter,
    lane = mergeLane(life, m, line);
  out.delta = (entered && !ahead ? entered.offset : mergeLane(life, m, other)) - lane;
  out.half = handoffHalf(out.delta, Math.min(length, their));
  // Only a point is left of a line in another tile (`enteredTurn`).
  if (!turn.joint) return out;
  const own = life.laneBendOf(m, line, dir),
    theirs = life.laneBendOf(m, other, otherDir);
  if (!own && !theirs) return out;
  const at = ahead ? length : turn.entry,
    there = ahead ? turn.entry : their;
  const a = own ? bendAt(own, at) : 0,
    b = theirs ? bendAt(theirs, there) : 0;
  // Of two that are alike, to either side, both lines keep to the right one.
  if (Math.abs(b) > Math.abs(a) || (b > a && b === -a)) {
    out.carry = b - a;
    const run = (theirs ? bendSlope(theirs, there) : 0) - (own ? bendSlope(own, at) : 0);
    // Away from the vertex, whichever way that is.
    out.run = ahead ? -run : run;
    out.length = carriedOver(life, m, line, dir, turn, ahead, lane, own, carryLength(out.carry, length)); // prettier-ignore
  }
  return out;
}

/**
 * The length over which a line eases off its neighbour's bend (`joined`): as gentle as `gentlest`,
 * m, unless that runs into something beside the road there and a shorter one doesn't.
 */
function carriedOver(
  life: TileLife,
  m: Mover,
  line: number,
  dir: 1 | -1,
  turn: RoadTurn,
  ahead: boolean,
  lane: number,
  own: Float32Array | undefined,
  gentlest: number,
): number {
  const vehicle = m.vehicle!,
    lanes = (l: number) => (VEHICLES[vehicle].curb ? 1 : life.directionalLanes(l).count),
    other = ahead ? turn.outLine : turn.inLine,
    index = (l: number) => Math.min(lanes(l) - 1, Math.floor(laneOf(life, m, l) * lanes(l)));
  const key =
    ((line * 2 + (dir === 1 ? 1 : 0)) * VEHICLE_KINDS.length + KIND_INDEX[vehicle]) * 8 +
    index(line);
  let known = life.carries.get(key);
  if (!known) life.carries.set(key, (known = new Map<number, number>()));
  const from = (turn.id * 8 + index(other)) * 2 + Number(ahead);
  let length = known.get(from);
  if (length !== undefined) return length;
  const { carry, run } = life.joined,
    total = life.lineLength(line) / life.perMeter,
    spec = laneSpec(life, vehicle, line, dir, laneOf(life, m, line));
  /** On how much of the way, m, it would touch something. */
  const terrain = life.laneTerrain;
  const touches = (over: number) => {
    if (!terrain) return 0;
    const bend = Float32Array.from({ length: Math.floor(total) + 1 }, (_, i) => {
      const u = (ahead ? total - i : i - turn.entry) / over;
      return (
        (own ? bendAt(own, i) : 0) + (u >= 1 ? 0 : easedCarry(carry, run * over, Math.max(0, u)))
      );
    });
    const from = ahead ? total - gentlest : turn.entry;
    let sum = 0;
    for (let s = from; s <= from + gentlest; s++)
      if (!bendClears({ ...spec, base: lane }, bend, terrain, s, s)) sum++;
    return sum;
  };
  length = gentlest;
  const steepest = (1.5 * Math.abs(carry)) / CARRY.slope;
  let least = touches(gentlest);
  for (let over = gentlest * CARRY.shorter; least && over >= steepest; over *= CARRY.shorter) {
    const sum = touches(over);
    if (sum >= least) continue;
    least = sum;
    length = over;
  }
  known.set(from, length);
  return length;
}

/**
 * A vehicle's lane `travelled` metres along `line`, m right of centre; `laneRun` is how fast it
 * moves sideways there. Its bend keeps clear of fixed obstacles, and it meets the lanes of the
 * lines before and after it (`joinLanes`). `came` and `next` are line end codes as on `Mover`.
 */
export function routeLane(
  life: TileLife,
  m: Mover,
  line: number,
  dir: 1 | -1,
  travelled: number,
  came: number | undefined,
  next: number | undefined,
  entered?: Mover['entered'],
): number {
  const bend = life.laneBendOf(m, line, dir);
  let at = mergeLane(life, m, line),
    run = 0;
  if (bend) {
    at += bendAt(bend, travelled);
    run = bendSlope(bend, travelled);
  }
  const eased = (distance: number, way: 1 | -1) => {
    const { carry, run: slope, length, hold } = life.joined;
    if (!length || distance >= hold + length) return;
    const u = Math.max(0, distance - hold) / length;
    at += easedCarry(carry, slope * length, u);
    run += way * ((carry * 6 * u * (u - 1)) / length + slope * (1 - u) * (1 - 3 * u));
  };
  if (next !== undefined && next >= 0) {
    const ahead = life.lineLength(line) / life.perMeter - travelled;
    const { delta, half } = joinLanes(life, m, line, dir, next, true);
    at += acrossVertex(delta, -ahead, half);
    run += acrossVertexSlope(delta, -ahead, half);
    eased(ahead, -1);
  }
  if (came !== undefined || entered) {
    const since = entered ? travelled - life.alongFrom(line, dir, entered.vertex) : travelled;
    const { delta, half } = joinLanes(life, m, line, dir, came, false, entered);
    at += delta - acrossVertex(delta, since, half);
    run -= acrossVertexSlope(delta, since, half);
    eased(since, 1);
  }
  life.laneRun = run;
  return at;
}

/** `TileLife.offsetVaries`. */
export function offsetVaries(life: TileLife, m: Mover, ahead = 0, behind = 0): boolean {
  if (m.kind !== 'vehicle' || !m.vehicle || m.train) return false;
  if (m.roadShift !== undefined || m.lat !== undefined || m.latYaw !== undefined || m.maneuver)
    return true;
  const profile = life.laneTerrain ? life.laneBendOf(m, m.line, m.dir) : undefined;
  const next = m.routing?.plan?.exit ?? m.next;
  if (!profile && (next === undefined || next < 0) && m.came === undefined && !m.entered)
    return false;
  const length = life.lineLength(m.line) / life.perMeter,
    travelled = life.travelled(m),
    low = Math.max(0, travelled - behind),
    high = Math.min(length, travelled + ahead);
  if (profile) {
    let interval = life.bendIntervals.get(profile);
    if (!interval) {
      let first = Infinity,
        last = -Infinity;
      for (let i = 0; i < profile.length; i++)
        if (profile[i] !== 0) {
          first = Math.min(first, (i - 1) * LANE_BEND.sampleM);
          last = (i + 1) * LANE_BEND.sampleM;
        }
      life.bendIntervals.set(profile, (interval = [first, last]));
    }
    if (high >= interval[0] && low <= interval[1]) return true;
  }
  if (next !== undefined && next >= 0) {
    const { half, length: carried, hold } = joinLanes(life, m, m.line, m.dir, next, true);
    const reach = Math.max(half, hold + carried);
    if (reach > 0 && high >= length - reach) return true;
  }
  if (m.came === undefined && !m.entered) return false;
  const since = m.entered ? life.alongFrom(m.line, m.dir, m.entered.vertex) : 0;
  const { half, length: carried, hold } = joinLanes(life, m, m.line, m.dir, m.came, false, m.entered); // prettier-ignore
  const reach = Math.max(half, hold + carried);
  return reach > 0 && low - since <= reach;
}

/** Where a vehicle's lane runs beside it, m right of centre, but for what moves it off that. */
export function laneBeside(life: TileLife, m: Mover): number {
  const next = m.routing?.plan?.exit ?? m.next;
  if (!life.laneTerrain && m.came === undefined && !m.entered && (next === undefined || next < 0))
    return mergeLane(life, m);
  const memo = life.memos.lane(life, m, next);
  if (memo.known) life.laneRun = memo.run;
  else {
    memo.offset = routeLane(life, m, m.line, m.dir, life.travelled(m), m.came, next, m.entered);
    memo.run = life.laneRun;
  }
  return memo.offset;
}

/** How far each bend of a line runs, tile units, by its place on the line. */
export function bendsOf(life: TileLife, line: number): Float64Array {
  return (life.reaches[line] ??= bendReaches(
    life.geo.coords.subarray(life.first(line) * 2, lastVertex(life, line) * 2 + 2),
    life.perMeter,
  ));
}
