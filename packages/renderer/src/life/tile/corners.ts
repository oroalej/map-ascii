/** Corners: the curve that each kind of vehicle takes round one, and where that puts it. */
import {
  DEFAULT_ROAD_WIDTH_M,
  FILLET,
  FILLET_RUN_ON_M,
  isWalker,
  kinematicsOf,
  laneOffset,
  ROAD_MARGIN_M,
} from '../config';
import { type Corner, cornerCurve, cornerPose, cornerReach, type Pose } from '../curves';
import { bendAt, bendClears } from '../lane-clearance';
import { turningFacing } from '../mover-pose';
import type { Body } from '../occupancy';
import { type CraftType, VEHICLES } from '../vehicles';
import { walkerFacing } from '../walking';
import { easeOver, roomLeft, sweepOf, WIDE_TURN, type WideTurn } from '../wide-turns';
import { LONGEST_ROAD_VEHICLE_M, type Mover, VEHICLE_KINDS } from './actors';
import { laneMiddle, laneOf, mergeLane } from './carriageway';
import { directedVertex } from './exits';
import { smooth } from '../../math';
import { easedCarry, type RoadTurn, SETTLE_M, slight, turnNose } from './lane-curves';
import { bendsOf, laneSpec, routeLane } from './lanes';
import { lastVertex, segment, shiftedOffset } from './lines';
import type { TileLife } from './tile-life';

/** The turn from one line into another, by line end codes as on `Mover`, at vertex `shared`. */
export function jointTurn(
  life: TileLife,
  came: number,
  next: number,
  shared: number,
): RoadTurn | undefined {
  const key = came * 2 * life.geo.kinds.length + next;
  const known = life.turns.get(key);
  if (known) return known;
  const inLine = came >> 1,
    outLine = next >> 1,
    inDir: 1 | -1 = came & 1 ? 1 : -1,
    outDir: 1 | -1 = next & 1 ? -1 : 1;
  if (Math.max(inLine, outLine) >= life.geo.kinds.length) return;
  const vertex = directedVertex(life, next, shared);
  const from = (inDir === 1 ? lastVertex(life, inLine) : life.first(inLine)) - inDir;
  return addTurn(life, key, from, vertex, vertex + outDir, inLine, inDir, outLine, outDir);
}

/** The turn a mover takes at a vertex of its line, if it is known where it comes from or goes. */
export function turnAt(life: TileLife, m: Mover, vertex: number): RoadTurn | undefined {
  const first = life.first(m.line),
    last = lastVertex(life, m.line);
  // A recovery trial can advance onto another line before rechecking its old corner.
  if (vertex < first || vertex > last) return;
  const { line, dir, entered } = m;
  if (entered?.vertex === vertex)
    return m.came === undefined
      ? enteredTurn(life, m, entered)
      : jointTurn(life, m.came, line * 2 + (dir === 1 ? 0 : 1), vertex);
  if (vertex === (dir === 1 ? first : last))
    // A line entered further on has nothing before its start, should a vehicle back up to it.
    return m.came === undefined || entered
      ? undefined
      : jointTurn(life, m.came, line * 2 + (dir === 1 ? 0 : 1), vertex);
  if (vertex === (dir === 1 ? last : first)) {
    const next = m.routing?.plan?.exit ?? m.next;
    if (next === undefined || next < 0) return;
    return jointTurn(life, line * 2 + (dir === 1 ? 1 : 0), next, vertex);
  }
  const key = -1 - (vertex * 2 + (dir === 1 ? 0 : 1));
  return (
    life.turns.get(key) ??
    addTurn(life, key, vertex - dir, vertex, vertex + dir, line, dir, line, dir)
  );
}

/** A corner whose first leg is only remembered: the line it came from is in another tile. */
export function enteredTurn(
  life: TileLife,
  m: Mover,
  entered: NonNullable<Mover['entered']>,
): RoadTurn | undefined {
  let turn = life.enteredTurns.get(entered);
  if (!turn) {
    const { vertex, x, y } = entered;
    turn = roadTurn(life, x, y, vertex, vertex + m.dir, m.line, m.dir, m.line, m.dir);
    life.enteredTurns.set(entered, turn);
  }
  return turn;
}

function addTurn(
  life: TileLife,
  key: number,
  from: number,
  vertex: number,
  to: number,
  inLine: number,
  inDir: 1 | -1,
  outLine: number,
  outDir: 1 | -1,
): RoadTurn {
  const c = life.geo.coords;
  const turn = roadTurn(
    life,
    c[from * 2]!,
    c[from * 2 + 1]!,
    vertex,
    to,
    inLine,
    inDir,
    outLine,
    outDir,
    inLine !== outLine || from !== vertex - outDir,
  );
  if (!turn.joint) turn.before = turn.after = bendsOf(life, inLine)[vertex - life.first(inLine)]!; // prettier-ignore
    else turn.before = cornerRoom(life, inLine, from, Math.hypot(turn.x - c[from * 2]!, turn.y - c[from * 2 + 1]!)); // prettier-ignore
  life.turns.set(key, turn);
  return turn;
}

/** How much of a leg a corner at its other end may take: the bend at `vertex` keeps its own. */
function cornerRoom(life: TileLife, line: number, vertex: number, length: number): number {
  const end = vertex === life.first(line) || vertex === lastVertex(life, line);
  return end ? length / 2 : length - bendsOf(life, line)[vertex - life.first(line)]!;
}

function roadTurn(
  life: TileLife,
  fromX: number,
  fromY: number,
  vertex: number,
  to: number,
  inLine: number,
  inDir: 1 | -1,
  outLine: number,
  outDir: 1 | -1,
  joint = inLine !== outLine,
): RoadTurn {
  const c = life.geo.coords;
  const x = c[vertex * 2]!,
    y = c[vertex * 2 + 1]!;
  const li = Math.hypot(x - fromX, y - fromY),
    lo = Math.hypot(c[to * 2]! - x, c[to * 2 + 1]! - y);
  const flat = !li || !lo;
  const ux = flat ? 1 : (x - fromX) / li,
    uy = flat ? 0 : (y - fromY) / li,
    wx = flat ? 1 : (c[to * 2]! - x) / lo,
    wy = flat ? 0 : (c[to * 2 + 1]! - y) / lo;
  const turn = Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy),
    degrees = (Math.abs(turn) * 180) / Math.PI;
  return {
    id: life.turnCount++,
    x,
    y,
    ux,
    uy,
    wx,
    wy,
    before: li / 2,
    after: joint ? cornerRoom(life, outLine, to, lo) : lo / 2,
    out: lo,
    turn,
    joint,
    straight: !joint
      ? degrees < 45
      : vertex === (outDir === 1 ? life.first(outLine) : lastVertex(life, outLine))
        ? life.straightOn(inLine, inDir, outLine, outDir)
        : degrees < FILLET.minAngle,
    back: degrees > FILLET.maxAngle,
    kerb:
      joint &&
      degrees >= FILLET.kerbAngle &&
      (life.roadVertices.get(life.endKey(vertex))?.length ?? 0) > 2,
    halfIn: (life.geo.widths[inLine] || DEFAULT_ROAD_WIDTH_M) / 2,
    halfOut: (life.geo.widths[outLine] || DEFAULT_ROAD_WIDTH_M) / 2,
    entry: life.alongFrom(outLine, outDir, vertex),
    inLine,
    inDir,
    outLine,
    outDir,
    reaches: [],
    corners: new Map(),
  };
}

/**
 * The radius, m, of the widest turn at a junction that keeps the inner side of a vehicle off the
 * kerb, which rounds the corner between the two streets.
 */
function kerbRadius(
  life: TileLife,
  turn: RoadTurn,
  vehicle: CraftType,
  wide = { in: 0, out: 0 },
): number {
  const { width, curb } = VEHICLES[vehicle];
  const right = turn.turn > 0;
  const inner = (line: number) =>
    (right ? 1 : -1) *
    laneOffset(life.roadWidth(line), width, right ? 0.999 : 0, curb, life.geo.oneway?.[line] ?? 0);
  const side =
    Math.max(inner(turn.inLine) - wide.in, inner(turn.outLine) - wide.out) +
    width / 2 +
    FILLET.kerbM;
  const cos = Math.cos(turn.turn),
    sin = Math.sin(turn.turn) ** 2;
  let radius: number = FILLET.maxM / Math.tan(Math.abs(turn.turn) / 2);
  for (; radius > side; radius -= 0.25) {
    // How far the turn's centre lies past the kerb's, off either road.
    const p = Math.max(0, radius - turn.halfIn - FILLET.kerbM),
      q = Math.max(0, radius - turn.halfOut - FILLET.kerbM);
    if (Math.sqrt((p * p + q * q - 2 * p * q * cos) / sin) <= radius - side) break;
  }
  return radius;
}

/** How far a turn's curve runs either side of where its two roads meet, tile units. */
function turnReach(
  life: TileLife,
  turn: RoadTurn,
  vehicle: CraftType,
  wide?: { in: number; out: number },
): number {
  if (wide) {
    const need = Math.tan(Math.abs(turn.turn) / 2),
      radius = kerbRadius(life, turn, vehicle, wide);
    return Math.min(
      cornerReach(need, turn.before, turn.after, life.perMeter),
      Math.max(FILLET.leastKerbM, radius * need) * life.perMeter,
    );
  }
  const kind = VEHICLE_KINDS.indexOf(vehicle);
  let reach = turn.reaches[kind];
  if (reach === undefined) {
    const need = Math.tan(Math.abs(turn.turn) / 2);
    reach = cornerReach(need, turn.before, turn.after, life.perMeter);
    if (turn.kerb)
      reach = Math.min(
        reach,
        Math.max(FILLET.leastKerbM, kerbRadius(life, turn, vehicle) * need) * life.perMeter,
      );
    if (turn.kerb && turn.turn < 0) reach = leftReach(life, turn, vehicle, reach, need);
    turn.reaches[kind] = reach;
  }
  return reach;
}

/**
 * A turn to the left cuts across the street it goes into. It is no wider than keeps it out of the
 * lane of whoever comes from there and waits at the corner, as far as the vehicle can turn.
 */
function leftReach(
  life: TileLife,
  turn: RoadTurn,
  vehicle: CraftType,
  reach: number,
  need: number,
): number {
  const { inLine, outLine } = turn,
    { perMeter: pm } = life,
    { length, width } = VEHICLES[vehicle];
  const shared = (line: number) => !life.geo.oneway?.[line];
  const shiftIn = laneMiddle(life, vehicle, inLine, 0),
    shiftOut = laneMiddle(life, vehicle, outLine, 0);
  const least = Math.min(
    reach,
    Math.max(FILLET.leastKerbM, WIDE_TURN.left * kinematicsOf(vehicle).turnRadius * need) * pm,
  );
  for (; reach > least; reach = Math.max(least, reach - 0.5 * pm)) {
    const corner = buildCorner(life, turn, shiftIn * pm, shiftOut * pm, reach);
    const sweep = sweepOf(turn, corner, undefined, length, width, pm);
    if ((!shared(inLine) || sweep.in.least >= 0) && (!shared(outLine) || sweep.out.least >= 0)) break; // prettier-ignore
  }
  return reach;
}

/** How far a vehicle's own curve at a turn runs, tile units. */
export function reachOf(life: TileLife, turn: RoadTurn, m: Mover): number {
  return wideTurn(life, turn, m)?.reach ?? turnReach(life, turn, m.vehicle!);
}

/** How a long vehicle swings out for a tight right turn, if it needs to and can (wide-turns.ts). */
export function wideTurn(life: TileLife, turn: RoadTurn, m: Mover): WideTurn | undefined {
  if (!turn.kerb || turn.back || turn.straight || turn.turn <= 0) return;
  const { length, curb } = VEHICLES[m.vehicle!];
  if (m.kind !== 'vehicle' || length < WIDE_TURN.from) return;
  const lane = (line: number) => {
    const { count } = life.directionalLanes(line);
    return curb ? 0 : Math.min(count - 1, Math.floor(laneOf(life, m, line) * count));
  };
  const key = (VEHICLE_KINDS.indexOf(m.vehicle!) * 8 + lane(turn.inLine)) * 8 + lane(turn.outLine);
  turn.wides ??= new Map();
  let wide = turn.wides.get(key);
  if (wide === undefined) turn.wides.set(key, (wide = swingOut(life, turn, m) ?? null));
  return wide ?? undefined;
}

/** The least it has to swing out for a turn as wide as it likes, or else the most it can. */
function swingOut(life: TileLife, turn: RoadTurn, m: Mover): WideTurn | undefined {
  const { inLine, inDir, outLine, outDir } = turn,
    { perMeter: pm } = life,
    vehicle = m.vehicle!;
  const goal = WIDE_TURN.radius * kinematicsOf(vehicle).turnRadius;
  const leg = (line: number, dir: 1 | -1, over: number) => {
    const lane = mergeLane(life, m, line),
      total = life.lineLength(line) / pm;
    return {
      lane,
      total,
      bend: life.laneBendOf(m, line, dir),
      spec: laneSpec(life, vehicle, line, dir, laneOf(life, m, line)),
      room: roomLeft(lane, VEHICLES[vehicle].width, life.roadWidth(line), !!life.geo.oneway?.[line], over), // prettier-ignore
    };
  };
  const into = leg(inLine, inDir, WIDE_TURN.over.in),
    on = leg(outLine, outDir, WIDE_TURN.over.out);
  const shiftIn = into.lane + (into.bend ? bendAt(into.bend, into.total) : 0),
    shiftOut = on.lane + (on.bend ? bendAt(on.bend, turn.entry) : 0);
  /** Whether something beside the street would be in the way of moving over, and isn't already. */
  const touches = (
    { lane, total, bend, spec }: typeof into,
    by: number,
    hold: number,
    ease: number,
    from: number,
  ) => {
    // prettier-ignore
    const terrain = life.laneTerrain;
    if (!terrain || !by) return false;
    const over = Float32Array.from({ length: Math.floor(total) + 1 }, (_, i) => {
      const u = Math.max(0, Math.abs(i - from) - hold) / ease;
      return (bend ? bendAt(bend, i) : 0) - (u >= 1 ? 0 : easedCarry(by, 0, u));
    });
    const base = { ...spec, base: lane };
    const [lo, hi] = from ? [from - hold - ease, from - hold] : [hold, hold + ease];
    for (let s = Math.max(0, lo); s <= Math.min(total, hi); s++)
      if (!bendClears(base, over, terrain, s, s) && bendClears(base, bend, terrain, s, s))
        return true;
    return false;
  };
  let best: WideTurn | undefined,
      radius = buildCorner(life, turn, shiftIn * pm, shiftOut * pm, turnReach(life, turn, vehicle)).radius; // prettier-ignore
  const { steps, share } = WIDE_TURN;
  for (let step = 1; step <= 2 * steps && radius < goal * pm; step++) {
    const own = Math.min(1, step / steps),
      past = Math.max(0, step / steps - 1);
    const by = {
      in: own * into.room.own + past * into.room.over,
      out: own * on.room.own + past * on.room.over,
    };
    const reach = turnReach(life, turn, vehicle, by),
      corner = buildCorner(life, turn, (shiftIn - by.in) * pm, (shiftOut - by.out) * pm, reach);
    const holdIn = corner.before / pm,
      holdOut = corner.after / pm;
    const easeIn = easeOver(by.in, share * into.total - holdIn),
      easeOut = easeOver(by.out, share * (on.total - turn.entry) - holdOut);
    if (easeIn === undefined || easeOut === undefined) break;
    if (corner.radius <= radius) continue;
    if (
      touches(into, by.in, holdIn, easeIn, into.total) ||
      touches(on, by.out, holdOut, easeOut, turn.entry)
    )
      break;
    radius = corner.radius;
    best = { ...by, holdIn, easeIn, holdOut, easeOut, reach };
  }
  return best;
}

/**
 * The way a vehicle's lane takes at a turn, from where it is on the road in to where it is on the
 * road out. What else moves the vehicle sideways is added beside it (`pose`).
 */
export function cornerOf(
  life: TileLife,
  turn: RoadTurn,
  m: Mover,
  vertex: number,
): Corner | undefined {
  if (turn.back || Math.abs(turn.turn) < (FILLET.leastAngle * Math.PI) / 180) return;
  const { inLine, inDir, outLine, outDir } = turn;
  let shiftIn = 0,
    shiftOut = 0;
  // A boat has no lane of its own.
  if (m.kind === 'vehicle') {
    const end = turn.joint ? life.lineLength(inLine) / life.perMeter : turn.entry;
    shiftIn = m.entered?.vertex === vertex ? m.entered.offset : mergeLane(life, m, inLine);
    shiftIn += life.bendOn(m, inLine, inDir, end);
    shiftOut = mergeLane(life, m, outLine) + life.bendOn(m, outLine, outDir, turn.entry);
    // It moves over gradually where the road runs on, so both sides are alike at the vertex.
    if (turn.straight) shiftIn = shiftOut = (shiftIn + shiftOut) / 2;
    const wide = wideTurn(life, turn, m);
    if (wide) {
      shiftIn -= wide.in;
      shiftOut -= wide.out;
    }
  }
  // Lanes are few and bends planned, so a millimetre tells them apart.
  const key =
    (Math.round(shiftIn * 1e3) * 1e5 + Math.round(shiftOut * 1e3)) * VEHICLE_KINDS.length +
    VEHICLE_KINDS.indexOf(m.vehicle!);
  let corner = turn.corners.get(key);
  if (!corner) {
    const pm = life.perMeter,
      reach = reachOf(life, turn, m);
    corner = buildCorner(life, turn, shiftIn * pm, shiftOut * pm, reach);
    turn.corners.set(key, corner);
  }
  return corner;
}

/**
 * A turn's curve between two lanes, `shiftIn` and `shiftOut` right of the middle of their roads. It
 * runs `reachIn` and `reachOut` either side of where the two meet, where there is room; without
 * those, as far as the middle of the road would, but neither lane gets less than half of that.
 */
export function buildCorner(
  life: TileLife,
  turn: RoadTurn,
  shiftIn: number,
  shiftOut: number,
  reach: number,
  reachIn?: number,
  reachOut?: number,
) {
  const { x, y, ux, uy, wx, wy, kerb } = turn,
    half = Math.tan(turn.turn / 2),
    over = shiftIn === shiftOut ? 0 : (shiftIn - shiftOut) / Math.sin(turn.turn);
  // How far past the vertex the lanes meet, along the way in and back along the way out.
  const past = over - shiftIn * half,
    back = -over - shiftOut * half;
  const wantIn = reachIn ?? Math.max(reach + past, reach / 2),
    wantOut = reachOut ?? Math.max(reach + back, reach / 2);
  const most = FILLET_RUN_ON_M * life.perMeter;
  const span = (want: number, meets: number, room: number) =>
    Math.min(
      most,
      Math.max(Math.min(want, reach) / 2, Math.min(Math.max(room, want), want - meets)),
    );
  const before = span(wantIn, past, turn.before),
    after = span(wantOut, back, turn.after);
  // On the inside of a tight bend there may be no room for that: it turns further out, at most
  // where the middle of the road does, and the vehicle keeps beside it. Different lanes hardly
  // meet where the road hardly turns: there it just swings over from one to the other.
  const lack = Math.max(
    0,
    Math.min(wantIn, reach / 2) - before - past,
    Math.min(wantOut, reach / 2) - after - back,
  );
  const beside =
    shiftIn !== shiftOut && Math.abs(turn.turn) < Math.PI / 4
      ? 0
      : Math.sign(half) *
        Math.min(lack / Math.abs(half), Math.max(Math.abs(shiftIn), Math.abs(shiftOut)));
  const corner = cornerCurve(x, y, ux, uy, wx, wy, before, after, kerb, shiftIn - beside, shiftOut - beside); // prettier-ignore
  corner.radius -= Math.abs(beside);
  corner.beside = beside;
  return corner;
}

/**
 * A corner whose body keeps off fixed obstacles: lane bends only plan the straights, so where the
 * full curve would touch an obstacle near its vertex, the turn starts later or runs on further.
 * Remembered per corner, vehicle and lane while no recovery or curb scene moves the lane.
 */
export function clearCorner(
  life: TileLife,
  m: Mover,
  vertex: number,
  turn: RoadTurn,
  curve: Corner,
  identity: Mover,
): Corner {
  const pm = life.perMeter;
  const spec = VEHICLES[m.vehicle!];
  if (life.cornerNear[vertex] === 0) {
    // As far as any corner curve and vehicle reach from it.
    const reach = FILLET_RUN_ON_M + LONGEST_ROAD_VEHICLE_M;
    const x = turn.x / pm,
      y = turn.y / pm;
    life.cornerNear[vertex] = life.laneTerrain!.near(x - reach, y - reach, x + reach, y + reach)
      ? 2
      : 1;
  }
  if (life.cornerNear[vertex] === 1) return curve;
  const { inLine, inDir, outLine, outDir, joint } = turn;
  const site = life.scenes.curbSite(identity);
  // The lane it had when it left the last line can differ from the one it has chosen since.
  const from = m.entered?.vertex === vertex ? m.entered.offset : undefined;
  // A turn out of another tile's line is its own (`enteredTurn`), so nobody else asks for it.
  const steady =
    (joint || from === undefined) &&
    m.roadShift === undefined &&
    m.lat === undefined &&
    !m.maneuver &&
    m.curveLengthM === undefined &&
    site === undefined;
  // On one line, the lanes before and after it matter too. Where two lines meet, only those two
  // do: what follows isn't known yet on the way in, and the way round can't change in the middle.
  const came = joint ? undefined : m.came,
    next = joint ? undefined : (m.routing?.plan?.exit ?? m.next);
  let key = `${turn.id}/${m.vehicle}/${laneOf(life, m, inLine)}/${laneOf(life, m, outLine)}/${from}/${came}/${next}`;
  if (steady) {
    const known = life.clearCorners.get(key);
    if (known) return known;
  } else {
    key += `/${m.lat}/${m.roadShift}/${m.curveLengthM}`;
    if (site) key += `/${site.x}/${site.y}/${m.x}/${m.y}`;
    const cached = life.transientCorners.get(identity)?.find((corner) => corner.key === key);
    if (cached) return cached.curve;
  }
  const curb = curbLane(life, m);
  const length = life.lineLength(inLine) / pm;
  const lane = (metres: number) => {
    const before = joint && metres < 0;
    const value = before
        ? routeLane(life, m, inLine, inDir, length + metres, undefined, outLine * 2 + (outDir === 1 ? 0 : 1)) // prettier-ignore
        : joint
          ? routeLane(life, m, outLine, outDir, turn.entry + metres, inLine * 2 + (inDir === 1 ? 1 : 0), undefined, m.line === outLine ? m.entered : undefined) // prettier-ignore
          : routeLane(life, m, inLine, inDir, life.alongFrom(inLine, inDir, vertex) + metres, came, next, m.entered); // prettier-ignore
    const line = before ? inLine : outLine;
    // A body between lanes turns from where it is: its held offset carries through the arc.
    const scene =
      line !== m.line || !life.scenes.hasCurbScenes
        ? value
        : identity === m
          ? life.scenes.offset(m, value, curb)
          : life.scenes.offsetAt(identity, m, value, curb);
    return shiftedOffset(life, m, scene, line) + (m.lat ?? 0);
  };
  // The guard's own body, with a hair of room so samples between checks stay clear too.
  const body: Body = {
    x: 0,
    y: 0,
    hx: 0,
    hy: 0,
    length: spec.length + 0.1,
    width: spec.width + 0.1,
  };
  const pose: Pose = { x: 0, y: 0, hx: 0, hy: 0 };
  const clear = (c: Corner) => {
    const span = c.before + c.after;
    const steps = Math.max(2, Math.ceil(span / pm / 0.25));
    for (let i = 0; i <= steps; i++) {
      const at = -c.before + (span * i) / steps;
      cornerPose(c, at, lane(at / pm) * pm - (at < 0 ? c.shiftIn : c.shiftOut), pose);
      turnNose(pose, slopeIn(life, c, at));
      body.x = pose.x / pm;
      body.y = pose.y / pm;
      body.hx = pose.hx;
      body.hy = pose.hy;
      if (life.laneTerrain!.hits(body)) return false;
    }
    return true;
  };
  let found = curve;
  if (!clear(curve)) {
    const full = Math.min(reachOf(life, turn, m), (m.curveLengthM ?? Infinity) * pm);
    // A turn may run on past its vertex (a long vehicle's rear clears an island before it
    // swings), leaving the outgoing segment's far end to the next corner.
    const longest = Math.max(full, Math.min(turn.out - FILLET.maxM * pm, FILLET_RUN_ON_M * pm));
    const tries: [number, number][] = [];
    for (const share of [0.75, 0.5, 0.35, 0.25]) tries.push([full * share, full * share]);
    for (const lead of [0.5, 0.25, 0.1])
      for (const run of [1, 1.5, 2]) tries.push([full * lead, Math.min(longest, full * run)]);
    for (const [reachIn, reachOut] of tries) {
      const other = buildCorner(
        life,
        turn,
        curve.shiftIn + curve.beside,
        curve.shiftOut + curve.beside,
        full,
        reachIn,
        reachOut,
      );
      if (clear(other)) {
        found = other;
        break;
      }
    }
  }
  if (steady) life.clearCorners.set(key, found);
  else {
    const recent = life.transientCorners.get(identity) ?? [];
    recent.unshift({ key, curve: found });
    recent.length = Math.min(recent.length, 6);
    life.transientCorners.set(identity, recent);
  }
  return found;
}

/** `TileLife.corner`: a vehicle's way round the turn at a vertex, if there is one. */
export function cornerAt(
  life: TileLife,
  m: Mover,
  vertex: number,
  identity: Mover,
): Corner | undefined {
  // Whoever is on the way to a curb has another way round it wherever they are.
  if (m.kind !== 'vehicle' || life.scenes.curbSite(identity))
    return findCorner(life, m, vertex, identity);
  const memo = life.memos.corner(life, m, vertex, m.routing?.plan?.exit ?? m.next);
  if (!memo.known) memo.corner = findCorner(life, m, vertex, identity);
  return memo.corner;
}

function findCorner(life: TileLife, m: Mover, vertex: number, identity: Mover): Corner | undefined {
  const turn = turnAt(life, m, vertex);
  let curve = turn && cornerOf(life, turn, m, vertex);
  if (!turn || !curve) return;
  const pm = life.perMeter;
  const reduced =
    !m.curveCorner || (m.curveCorner.x === turn.x && m.curveCorner.y === turn.y)
      ? m.curveLengthM
      : undefined;
  if (reduced !== undefined && reduced * pm < reachOf(life, turn, m))
    curve = buildCorner(
      life,
      turn,
      curve.shiftIn + curve.beside,
      curve.shiftOut + curve.beside,
      reduced * pm,
    );
  if (m.kind !== 'vehicle' || !life.laneTerrain || slight(curve)) return curve;
  return clearCorner(life, m, vertex, turn, curve, identity);
}

/** How fast a curb stop's approach moves the lane sideways here, m per metre travelled. */
function curbSlope(life: TileLife, m: Mover, identity: Mover): number {
  const pm = life.perMeter,
    normal = mergeLane(life, m),
    curb = curbLane(life, m);
  const at = (metres: number) => ({
    x: m.x + m.hx * metres * pm,
    y: m.y + m.hy * metres * pm,
  });
  return (
    life.scenes.offsetAt(identity, at(0.5), normal, curb) -
    life.scenes.offsetAt(identity, at(-0.5), normal, curb)
  );
}

/** Where a vehicle keeps at a curb, m right of its line's centre. */
export function curbLane(life: TileLife, m: Mover, line = m.line): number {
  return Math.max(0, life.roadWidth(line) / 2 - VEHICLES[m.vehicle!].width / 2 - ROAD_MARGIN_M);
}

/**
 * The corner a mover is going round, if any. `cornerAt` is where it is on it, tile units from the
 * corner's vertex.
 */
function cornerOn(life: TileLife, m: Mover, identity = m): Corner | undefined {
  if (!m.vehicle || m.train || !life.curvable[m.line]) return;
  // A curve can run on past its vertex for up to twice its usual length (`clearCorner`).
  const reach = FILLET_RUN_ON_M * life.perMeter;
  const behind = m.d <= reach ? life.corner(m, m.from, identity) : undefined;
  if (behind && m.d <= behind.after) {
    life.cornerAt = m.d;
    return behind;
  }
  const remaining = segment(life, m.from, m.from + m.dir) - m.d;
  const ahead = remaining <= reach ? life.corner(m, m.from + m.dir, identity) : undefined;
  if (!ahead || remaining > ahead.before) return;
  life.cornerAt = -remaining;
  return ahead;
}

/**
 * How a lane's sideways slope looks in a corner: its curve is shorter or longer than the route, so
 * a vehicle moves over in less or more of its own way. At either end it is as on the road.
 */
function slopeIn(life: TileLife, { before, after, length }: Corner, at: number): number {
  const inside = Math.min(at + before, after - at) / Math.min(SETTLE_M * life.perMeter, (before + after) / 2); // prettier-ignore
  return life.laneRun * (1 + ((before + after) / length - 1) * smooth(inside));
}

/** `TileLife.pose`. */
export function pose(
  life: TileLife,
  m: Mover,
  out: Pose = { x: 0, y: 0, hx: 0, hy: 0 },
  identity = m,
): Pose {
  if (m.offRoad) return Object.assign(out, m.offRoad);
  const corner = cornerOn(life, m, identity),
    at = life.cornerAt;
  const offset = life.offsetOf(m, identity) * life.perMeter;
  if (corner) cornerPose(corner, at, offset - (at < 0 ? corner.shiftIn : corner.shiftOut), out);
  else {
    out.x = m.x - m.hy * offset;
    out.y = m.y + m.hx * offset;
    out.hx = m.hx;
    out.hy = m.hy;
  }
  // Where the lane moves sideways, the nose points along the way the body actually goes.
  if (m.kind === 'vehicle' && m.vehicle && !m.train)
    turnNose(
      out,
      (corner ? slopeIn(life, corner, at) : life.laneRun) +
        (m.roadYaw ?? 0) +
        (m.latYaw ?? 0) +
        (life.scenes.hasCurbScenes && life.scenes.merging(identity)
          ? curbSlope(life, m, identity)
          : 0),
    );
  if (corner) return out;
  if (m.momentFacing) Object.assign(out, m.momentFacing);
  else if (m.turning) Object.assign(out, turningFacing(m.turning, m));
  else if (isWalker(m.kind) && (m.roadYaw || m.bend)) {
    const facing = walkerFacing(m),
      yaw = m.roadYaw ?? 0;
    const hx = facing.hx - facing.hy * yaw,
      hy = facing.hy + facing.hx * yaw;
    const norm = Math.hypot(hx, hy);
    out.hx = hx / norm;
    out.hy = hy / norm;
  }
  const wait = m.crossingWait?.waiting;
  if (wait) {
    const facing = wait.poses[0];
    if (facing) {
      out.hx = facing.hx;
      out.hy = facing.hy;
    }
    if (m.kind === 'dog' || m.kind === 'cat') {
      if (facing) {
        out.x = m.x + facing.x * life.perMeter;
        out.y = m.y + facing.y * life.perMeter;
      }
    }
  }
  return out;
}

/**
 * The pace at which a vehicle takes a corner in comfort. On the outside of a turn its lane is
 * longer than the route, which it follows that much slower.
 */
export function cornerPace(life: TileLife, corner: Corner, lateral: number): number {
  const pace = Math.sqrt(lateral * life.perMeter * Math.max(corner.radius, life.perMeter / 2));
  return pace * Math.min(1, (corner.before + corner.after) / corner.length || 1);
}

/**
 * How much further along the route a vehicle gets inside a turn than it drives; at most `most`. A turn
 * tighter than its lane lies inside it swings the whole body back round, which is a longer way than
 * the route's, so there it gets less far.
 */
function paceIn({ before, after, length, radius, beside, turn }: Corner, most: number): number {
  const swung = radius < 0 ? Math.abs(beside * turn) - length : 0;
  if (swung > before + after) return Math.min(most, (before + after) / swung);
  return Math.max(1, Math.min(FILLET.innerPace, most, (before + after) / length || 1));
}

/**
 * The same for a whole step of `distance`, of which only a part may be in the turn: so whoever
 * watches sees it go in, round and out as fast as it drives.
 */
export function innerPace(life: TileLife, m: Mover, distance: number, most: number): number {
  const corner = cornerOn(life, m);
  if (corner) {
    if (slight(corner)) return 1;
    const pace = paceIn(corner, most),
      left = corner.after - life.cornerAt;
    return distance * pace > left ? 1 + (left * (1 - 1 / pace)) / distance : pace;
  }
  if (!m.vehicle || m.train || !life.curvable[m.line]) return 1;
  const remaining = segment(life, m.from, m.from + m.dir) - m.d;
  const ahead = life.cornerWithin(m, m.from + m.dir, remaining);
  const until = ahead ? remaining - ahead.before : Infinity;
  return ahead && until < distance ? 1 + (1 - until / distance) * (paceIn(ahead, most) - 1) : 1;
}

export function matchesCurve(life: TileLife, m: Mover, vertex: number) {
  return (
    !!m.curveCorner &&
    life.geo.coords[vertex * 2] === m.curveCorner.x &&
    life.geo.coords[vertex * 2 + 1] === m.curveCorner.y
  );
}

export function clearPastCurve(life: TileLife, m: Mover) {
  const corner = m.curveCorner;
  if (!corner) return;
  // Keep the shortened shape until even the default outgoing arc is behind us;
  // clearing at the smaller arc's end would re-enter the wider default curve.
  const reach = FILLET.maxM * life.perMeter;
  if (matchesCurve(life, m, m.from) && m.d <= reach) return;
  if (matchesCurve(life, m, m.from + m.dir) && segment(life, m.from, m.from + m.dir) - m.d <= reach)
    return;
  m.curveLengthM = undefined;
  m.curveCorner = undefined;
}
