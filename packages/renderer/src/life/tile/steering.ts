/** Steering round something in the way, and backing off from it. */
import { FILTER, FOLLOW, HAILING, kinematicsOf, LANE, laneOffset, ROAD_AVOID } from '../config';
import type { CurbSpot, RoadAhead } from '../hailing';
import { squeezeLength, steerLength, steerLimits, steerStep, steerStraight } from '../lane-steer';
import { restoreMover, snapshotMover } from '../mover-pose';
import { VEHICLES } from '../vehicles';
import { crewRoom, type GroundGuard, type Mover } from './actors';
import { plainJoint } from './lane-changes';
import { laneBounds, lastVertex, segment } from './lines';
import type { TileLife } from './tile-life';

export function tickRoadTimers(life: TileLife, m: Mover, dt: number) {
  if (m.laneCooldown !== undefined) m.laneCooldown = Math.max(0, m.laneCooldown - dt);
  if (m.filterRetry !== undefined) m.filterRetry = Math.max(0, m.filterRetry - dt);
  if (m.roadScan !== undefined) m.roadScan = Math.max(0, m.roadScan - dt);
}

/** One steering step from the accepted state; retries start from the same immutable state. */
function steerFrom(life: TileLife, m: Mover, before: Mover, dx: number) {
  const slope = before.latYaw ?? 0;
  const limits = steerLimits(m.vehicle, (before.v ?? before.speed) / life.perMeter);
  const state = before.maneuver;
  if (
    state &&
    !(state.returning && state.kind !== 'return') &&
    !life.onCornerArc(before, m) &&
    !arcWithin(life, before, m, Math.abs(slope) / limits.curvature + dx)
  ) {
    const left = life.maneuverOffset(before) - life.offsetOf(before, m);
    // The last bit back is hardly worth a turn of the wheel: it drifts in.
    if (state.kind === 'return' && Math.abs(left) < LANE.drift.within)
      limits.maxSlope = Math.min(
        limits.maxSlope,
        Math.max(LANE.drift.least, Math.abs(slope), LANE.drift.share * Math.abs(left)),
      );
    return steerStep(slope, left, dx, limits);
  }
  // A held return, any heading left over, and a nose about to take a turn or in it all
  // straighten without seeking the target.
  return steerStraight(slope, dx, limits);
}

/**
 * Whether it goes straight on here, so that it can steer to the side: there is no corner in reach.
 * Whoever has had to back off only must not be in the arc of one. On a short street nothing else is
 * out of reach of a corner, and they would cut the next one into the same wall again and again.
 */
export function goesStraight(life: TileLife, m: Mover): boolean {
  const left = segment(life, m.from, m.from + m.dir) - m.d;
  const behind = life.cornerWithin(m, m.from, m.d),
    ahead = life.cornerWithin(m, m.from + m.dir, left);
  if (!behind && !ahead) return true;
  if (!life.backedOff.has(m)) return false;
  return !(behind && m.d <= behind.after) && !(ahead && left <= ahead.before);
}

/** Whether the arc of the turn ahead begins within `metres`. */
function arcWithin(life: TileLife, m: Mover, identity: Mover, metres: number): boolean {
  if (!life.curvable[m.line]) return false;
  const remaining = segment(life, m.from, m.from + m.dir) - m.d;
  const ahead = life.cornerWithin(m, m.from + m.dir, remaining, identity);
  return !!ahead && remaining - ahead.before <= metres * life.perMeter;
}

/** Forward travel, tile units, that uses `distance` of path at the heading this step holds. */
export function steerForward(life: TileLife, m: Mover, before: Mover, distance: number): number {
  const slope = before.latYaw ?? 0;
  const estimate = steerFrom(life, m, before, distance / life.perMeter / Math.hypot(1, slope));
  return distance / Math.hypot(1, (slope + estimate.slope) / 2);
}

/** Sideways motion is what the accepted heading makes of the forward travel actually taken. */
export function steerMoved(life: TileLife, m: Mover, before: Mover, moved: number) {
  if (moved < 0) {
    m.lat = before.latYaw
      ? (before.lat ?? 0) + (moved / life.perMeter) * before.latYaw
      : before.lat;
    m.latYaw = before.latYaw;
    return;
  }
  const { slope, sideways } = steerFrom(life, m, before, moved / life.perMeter);
  m.lat = sideways === 0 ? before.lat : (before.lat ?? 0) + sideways;
  m.latYaw = Math.abs(slope) > 1e-6 ? slope : undefined;
}

/**
 * Steer the checked road shift over `travel` metres toward `remaining` metres (or straight,
 * if undefined), at most `sideLimit` metres this step. Sets the heading and returns the
 * sideways metres it produced.
 */
export function steerShift(
  life: TileLife,
  m: Mover,
  before: Mover,
  travel: number,
  remaining: number | undefined,
  sideLimit: number,
): number {
  life.shiftSteered = true;
  if (travel <= 0) return 0;
  const limits = steerLimits(m.vehicle, (before.v ?? before.speed) / life.perMeter);
  limits.maxSlope = Math.min(ROAD_AVOID.slope, sideLimit / travel);
  const slope = before.roadYaw ?? 0;
  const step =
    remaining === undefined
      ? steerStraight(slope, travel, limits)
      : steerStep(slope, remaining, travel, limits);
  m.roadYaw = Math.abs(step.slope) > 1e-6 ? step.slope : undefined;
  return step.sideways;
}

/** Whoever queued up right behind a vehicle that can't go on backs off too. */
export function makeRoomBehind(life: TileLife, index: number) {
  const leader = life.movers[index]!;
  for (let j = 0; j < life.movers.length; j++) {
    if (life.followLeaders[j] !== index) continue;
    const m = life.movers[j]!;
    const bodies = (VEHICLES[m.vehicle!].length + VEHICLES[leader.vehicle!].length) / 2;
    const apart = Math.hypot(m.x - leader.x, m.y - leader.y) / life.perMeter - bodies;
    if (apart < ROAD_AVOID.room) m.roadBackoff ??= ROAD_AVOID.room;
  }
}

/** Move a cursor back along its line, across interior vertices. Returns how far it went. */
export function reverseOnLine(life: TileLife, m: Mover, distance: number): number {
  const start = m.dir === 1 ? life.first(m.line) : lastVertex(life, m.line);
  let left = distance;
  while (left > m.d && m.from !== start) {
    left -= m.d;
    m.from -= m.dir;
    m.d = segment(life, m.from, m.from + m.dir);
  }
  const last = Math.min(left, m.d);
  m.d -= last;
  return distance - left + last;
}

export function touchesTerrain(life: TileLife, m: Mover): boolean {
  return !!life.laneTerrain && life.groundBodies(m).some((body) => life.laneTerrain!.hits(body));
}

/** The body stays where it is; its displacement becomes an ordinary road shift to recover. */
export function abandonManeuver(life: TileLife, m: Mover) {
  if (m.lat) m.roadShift = (m.roadShift ?? 0) + m.lat;
  if (m.latYaw) m.roadYaw = (m.roadYaw ?? 0) + m.latYaw;
  m.lat = m.latYaw = m.maneuver = m.laneSignal = undefined;
  m.laneCooldown = LANE.cooldown;
  m.filterRetry = FILTER.retry;
}

/**
 * The road shift after `travel` metres of steering out toward `side`, braking its heading to
 * reach the edge of the road straight. A narrower road can clamp a retained shift well before
 * its stored value, so this starts from the same effective lane, and its first increment moves.
 */
export function steerOut(
  life: TileLife,
  m: Mover,
  before: Mover,
  side: 1 | -1,
  travel: number,
  dt: number,
): number | undefined {
  const spec = VEHICLES[m.vehicle!];
  const [low, high] = laneBounds(life, spec.width, before.line);
  const at = life.offsetOf(before, m);
  // Heading back to its own lane it stops there; otherwise it can use the road to the edge.
  const home = at - life.offsetOf({ ...before, roadShift: undefined }, m);
  const edge = side * home < 0 ? -home : (side > 0 ? high : low) - at;
  const stored = before.roadShift ?? 0;
  const effective =
    life.vehicleLane(before, before.line) -
    laneOffset(
      life.roadWidth(before.line),
      spec.width,
      before.chosenLane ?? before.lane,
      spec.curb,
      life.geo.oneway?.[before.line] ?? 0,
    ) -
    (before.lat ?? 0);
  const behind = life.cornerWithin(before, before.from, before.d, m);
  const remaining = segment(life, before.from, before.from + before.dir) - before.d;
  const ahead = life.cornerWithin(before, before.from + before.dir, remaining, m);
  // Active arcs keep both existing tangent offsets.
  const origin =
    (behind && before.d <= behind.after) || (ahead && remaining <= ahead.before)
      ? stored
      : effective;
  const limit = life.geo.oneway?.[before.line] ? life.roadWidth(before.line) : 1;
  const change = steerShift(life, m, before, travel, edge, ROAD_AVOID.steer * dt);
  return Math.max(-limit, Math.min(limit, origin + change));
}

/**
 * Plan or continue a straight reverse. Steering out needs travel, so a vehicle stopped against
 * something backs up far enough for the shortest way past to clear it: its own lane if that
 * is clear ahead, else whichever side is.
 */
export function commitBackoff(
  life: TileLife,
  m: Mover,
  before: Mover,
  reversed: number,
  fits: GroundGuard,
) {
  if (before.roadBackoff !== undefined) {
    const left = before.roadBackoff - reversed;
    m.roadBackoff = left > 1e-6 ? left : undefined;
    return;
  }
  life.backedOff.add(m);
  const limits = steerLimits(m.vehicle, 0);
  limits.maxSlope = ROAD_AVOID.slope;
  const [low, high] = laneBounds(life, VEHICLES[m.vehicle!].width, before.line);
  const at = life.offsetOf(before, m);
  const home = at - life.offsetOf({ ...before, roadShift: undefined }, m);
  const preferred: 1 | -1 = before.roadSteering ?? (Math.sign(before.roadShift ?? 0) > 0 ? 1 : -1);
  let side: 1 | -1 | undefined;
  let shift = 0;
  if (Math.abs(home) > 0.25 && clearAhead(life, m, before, -home, fits)) {
    side = home > 0 ? -1 : 1;
    shift = Math.abs(home);
  }
  for (let step = 0.5; side === undefined && step <= high - low; step += 0.5)
    for (const candidate of [preferred, -preferred as 1 | -1]) {
      const to = at + candidate * step;
      if (to < low || to > high || !clearAhead(life, m, before, candidate * step, fits)) continue;
      side = candidate;
      shift = step;
      break;
    }
  // No side clears fixed ground: whatever stopped it moves, so try the other way next time.
  side ??= before.roadSteering ? (-preferred as 1 | -1) : preferred;
  shift ||= ROAD_AVOID.backoffShift;
  m.roadSteering = side;
  const needed = steerLength(side * shift, before.roadYaw ?? 0, limits) + ROAD_AVOID.backoffPad;
  m.roadBackoff = Math.max(0, needed - reversed) || undefined;
}

/** Whether the road is clear ahead of a vehicle `shift` metres to its side, without moving it. */
function clearAhead(
  life: TileLife,
  m: Mover,
  before: Mover,
  shift: number,
  fits: GroundGuard,
): boolean {
  const trial = snapshotMover(m);
  let clear = true;
  for (const metres of ROAD_AVOID.backoffLook) {
    const ahead = metres * life.perMeter;
    m.d = before.d + ahead;
    m.x = before.x + before.hx * ahead;
    m.y = before.y + before.hy * ahead;
    m.roadShift = (before.roadShift ?? 0) + shift;
    m.roadYaw = m.lat = m.latYaw = undefined;
    if (!fits(m)) {
      clear = false;
      break;
    }
  }
  restoreMover(m, trial);
  return clear;
}

/**
 * Whether a rider has the road to steer past a leader that isn't opening the way. Steering needs
 * travel, so one already boxed in behind a stopped vehicle keeps its place.
 */
export function roomToSteerOut(life: TileLife, m: Mover, leader: Mover, target: number): boolean {
  if (Math.max(0, (leader.v ?? leader.speed) / life.perMeter) >= LANE.rolling) return true;
  const delta = target - life.offsetOf(m),
    slope = (m.latYaw ?? 0) * (delta < 0 ? -1 : 1),
    v = (m.v ?? m.speed) / life.perMeter;
  // It brakes to the pace it goes past the queue at as it steers out.
  const { brake } = kinematicsOf(m.vehicle),
    out = squeezeLength(m.vehicle, Math.abs(delta), slope, v, FILTER.gain, brake);
  return followGap(life, m, leader) >= out;
}

/** Metres from a vehicle's nose to its minimum following gap behind `leader`, straight. */
export function followGap(life: TileLife, m: Mover, leader: Mover): number {
  const next = leader.line === m.line ? undefined : plainJoint(life, m);
  return (
    (leader.dir * life.along[leader.from]! + leader.d) / life.perMeter +
    (next ? next.left - next.entry : (-m.dir * life.along[m.from]! - m.d) / life.perMeter) -
    (VEHICLES[m.vehicle!].length + VEHICLES[leader.vehicle!].length) / 2 -
    FOLLOW.minGap -
    crewRoom(leader)
  );
}

export function finishLateral(life: TileLife, m: Mover, _before: Mover) {
  const state = m.maneuver;
  if (!state) return;
  if (state.kind === 'filter' || state.kind === 'pass') return;
  // Completion and retained displacement share the continuity numerical-noise tolerance.
  if (Math.abs(life.maneuverOffset(m) - life.offsetOf(m)) > 1e-8 || m.latYaw !== undefined) return;
  const accepted = life.offsetOf(m);
  m.chosenLane = state.target;
  m.lat = undefined;
  const residual = accepted - life.offsetOf(m);
  m.lat = Math.abs(residual) > 1e-8 ? residual : undefined;
  m.maneuver = undefined;
  m.laneSignal = undefined;
  m.laneCooldown = LANE.cooldown;
}

/** The roads a vehicle can get to within `metres`, its own first, then nearest first. */
export function roadsAhead(life: TileLife, m: Mover, metres: number): RoadAhead[] {
  const own = m.line * 2 + (m.dir === 1 ? 0 : 1);
  const roads: RoadAhead[] = [
    { code: own, along: life.along[m.from]! + m.dir * m.d, at: 0, route: [] },
  ];
  for (let i = 0; i < roads.length && roads.length < 40; i++) {
    const { code, along, at, route } = roads[i]!,
      line = code >> 1,
      vertex = code & 1 ? life.first(line) : lastVertex(life, line);
    const there = at + Math.abs(life.along[vertex]! - along) / life.perMeter;
    if (there >= metres) continue;
    const options = life.exitOptions({ kind: 'vehicle', line, dir: code & 1 ? -1 : 1 }, vertex);
    const settled = i === 0 ? (m.routing?.plan?.exit ?? m.next) : undefined;
    for (const exit of options)
      if (settled === undefined || exit === settled)
        roads.push({
          code: exit,
          along: life.directedExit(exit, vertex).along,
          at: there,
          route: [...route, exit],
        });
  }
  return roads.sort((a, b) => a.at - b.at);
}

/** Someone who stands elsewhere now has nothing to do with what was in their way before. */
export function relocated(life: TileLife, m: Mover) {
  m.waiting = 0;
  life.blockedProgress.delete(m);
  life.walkerRecoveryProgress.delete(m);
  life.recoverySearchRetry.delete(m);
  life.overtaking.forget(m);
}

/** Whether a curb is clear of junctions, lights, crossings, road ends and parked vehicles. */
export function curbside(life: TileLife, { road: line, along, x, y }: CurbSpot): boolean {
  const pm = life.perMeter;
  return (
    life.quietStreet(line, along, HAILING.clear) &&
    !life.parked.some(
      (p) => Math.hypot(p.x - x, p.y - y) / pm < VEHICLES[p.vehicle].length / 2 + HAILING.parked,
    )
  );
}

/** The same, and on round the corner into the street it came from. Returns how far it went. */
export function reverse(life: TileLife, m: Mover, distance: number): number {
  const gone = reverseOnLine(life, m, distance),
    left = distance - gone;
  return left > 1e-8 * life.perMeter && backRound(life, m)
    ? gone + reverseOnLine(life, m, left)
    : gone;
}

/** Puts a vehicle at the very start of its street back at the end of the one before, if it can. */
function backRound(life: TileLife, m: Mover): boolean {
  const { came, line, dir } = m;
  if (came === undefined || m.entered || life.junctionIndex.linkedOn(came >> 1)) return false;
  // Whoever is sent somewhere goes by the turns it has made (`ServiceVehicles`).
  if (m.routing?.route && m.routing.turns <= m.routing.route.from) return false;
  const exit = line * 2 + (dir === 1 ? 0 : 1);
  m.line = came >> 1;
  m.dir = came & 1 ? 1 : -1;
  m.from = (m.dir === 1 ? lastVertex(life, m.line) : life.first(m.line)) - m.dir;
  m.d = segment(life, m.from, m.from + m.dir);
  // It means to take the same turn again.
  m.next = exit;
  m.junctionRoute = {
    key: m.junctionRoute?.key ?? '',
    exits: [exit, ...(m.junctionRoute?.exits ?? [])],
  };
  if (m.routing) m.routing = { ...m.routing, turns: m.routing.turns - 1, plan: undefined };
  m.chosenLane = m.laneBefore ?? m.chosenLane;
  m.laneBefore = undefined;
  m.came = undefined;
  return true;
}
