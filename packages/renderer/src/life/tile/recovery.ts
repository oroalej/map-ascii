/** Getting out of a dead end: turning round, and starting again somewhere else. */
import { JUNCTION, kinematicsOf, MEET, RECOVERY, ROAD_AVOID, WALK_GAP, WALK_TURN } from '../config';
import type { Pose } from '../curves';
import { inTile } from '../geometry';
import type { JunctionTable } from '../junctions';
import { faceGroup, restoreMover, snapshotMover } from '../mover-pose';
import type { Body } from '../occupancy';
import { VEHICLES } from '../vehicles';
import { headingTurn, wrapTurn } from '../walking';
import { type GroundGuard, legOf, type Mover, type StepPass } from './actors';
import { segment } from './lines';
import { comeAbout } from './pets';
import { reverseOnLine } from './steering';
import type { TileLife } from './tile-life';

export function bodyCentresOwned(
  life: TileLife,
  m: Mover,
  owns?: (p: { x: number; y: number }) => boolean,
  bodies = life.groundBodies(m),
) {
  return bodies.every((body) => {
    const p = { x: body.x * life.perMeter, y: body.y * life.perMeter };
    return inTile(p) && (!owns || owns(p));
  });
}

/** Cooldown applies to failed selection only and advances on eligible simulation steps. */
export function recoverySearchReady(life: TileLife, m: Mover, dt: number) {
  const left = (life.recoverySearchRetry.get(m) ?? 0) - dt;
  if (left > 1e-9) {
    life.recoverySearchRetry.set(m, left);
    return false;
  }
  life.recoverySearchRetry.delete(m);
  return true;
}

/** Whether one that fixed ground stops now has tried to get past there for long enough. */
export function stoppedForGood(life: TileLife, m: Mover, owner: Mover): boolean {
  const at = life.travelled(m);
  const stop = life.fixedStops.get(owner);
  if (
    !stop ||
    stop.line !== m.line ||
    stop.dir !== m.dir ||
    Math.abs(at - stop.at) > RECOVERY.sameStopM
  ) {
    life.fixedStops.set(owner, { line: m.line, dir: m.dir, at, since: life.time });
    return false;
  }
  return life.time - stop.since >= RECOVERY.fixedSeconds;
}

/** Whether no body reaches a junction on its way from `before`. */
function offJunctions(life: TileLife, bodies: readonly Body[], before: readonly Body[]): boolean {
  const pm = life.perMeter;
  return bodies.every((b, index) => {
    const old = before[index]!;
    const radius = (Math.hypot(b.length, b.width) * pm) / 2;
    return !life.junctionIndex.junctions.some(
      (j) =>
        Math.min(old.x, b.x) * pm - radius <= j.x + j.radius &&
        Math.max(old.x, b.x) * pm + radius >= j.x - j.radius &&
        Math.min(old.y, b.y) * pm - radius <= j.y + j.radius &&
        Math.max(old.y, b.y) * pm + radius >= j.y - j.radius,
    );
  });
}

/** Turns a vehicle round where it is, and has it forget where it was going. */
export function turnRound(life: TileLife, m: Mover) {
  life.turnBack(m);
  m.curveLengthM = undefined;
  m.curveCorner = undefined;
  m.next = undefined;
  m.came = undefined;
  m.entered = undefined;
  m.junctionRoute = undefined;
  if (m.routing) m.routing = { seed: m.routing.seed, turns: m.routing.turns };
  life.advance(m, 0, false);
}

/**
 * Has a vehicle that nothing lets past, and that can't turn round there, back up along its street
 * to where it can (`turnsAfter`).
 */
export function backUpToTurn(life: TileLife, m: Mover, guard: GroundGuard, owns: StepPass['owns']) {
  // Not again right after something behind it was in the way: steering out may do meanwhile. One
  // that has tried that for long enough has only scraped along.
  const since = m.waiting! < JUNCTION.giveUp ? life.cornered : life.retreated;
  if (life.time - (since.get(m) ?? -Infinity) < MEET.retry) return;
  const before = snapshotMover(m);
  // Each place is compared only with itself: the way there is checked as it goes.
  const fits = () => {
    const bodies = life.groundBodies(m);
    return (
      inTile(m) &&
      (!owns || owns(m)) &&
      bodyCentresOwned(life, m, owns, bodies) &&
      offJunctions(life, bodies, bodies) &&
      guard(m, undefined, false)
    );
  };
  let found: number | undefined;
  for (const metres of RECOVERY.longRetreats) {
    restoreMover(m, before);
    m.roadShift = undefined;
    if (reverseOnLine(life, m, metres * life.perMeter) < metres * life.perMeter - 1e-6) break;
    life.advance(m, 0, false);
    if (!fits()) continue;
    const approached = { ...m };
    turnRound(life, m);
    // It must also have room to swing round, as when it gets there (`recoverVehicle`).
    if (!fits() || !guard(m, approached)) continue;
    found = metres;
    break;
  }
  restoreMover(m, before);
  if (found === undefined) return;
  life.retreated.set(m, life.time);
  m.roadBackoff = found;
  life.turnsAfter.add(m);
}

/** `TileLife.recoverVehicle`. */
export function recoverVehicle(
  life: TileLife,
  m: Mover,
  guard: GroundGuard,
  table: JunctionTable,
  lines: Set<number>,
  owns: ((p: { x: number; y: number }) => boolean) | undefined,
  dt: number,
): boolean {
  if (
    dt <= 0 ||
    m.kind !== 'vehicle' ||
    !m.vehicle ||
    life.geo.oneway?.[m.line] ||
    (lines.has(m.line) && !life.recoveryApproaches.has(m)) ||
    (life.recoveryLeaders.has(m.line) && life.recoveryLeaders.get(m.line) !== m) ||
    life.recoveryProgress.has(m)
  )
    return false;
  // At the line it is at the junction's edge: it backs up from there before it turns.
  const leaves =
    life.recoveryApproaches.get(m)?.leaves ??
    (life.oncoming.turnsBack(m) &&
      ![...(life.junctionTable?.holds(m) ?? [])].some(({ inside }) => inside));
  if (!leaves && life.junctionFootprint(m)) return false;
  if (life.narrows?.keeps(m) && !life.detours?.turnsBack(m)) return false;
  const before = { ...m };
  const sourceOwned = (previous = m, leaving = false) => {
    const bodies = life.groundBodies(m);
    return (
      inTile(m) &&
      (!owns || owns(m)) &&
      bodyCentresOwned(life, m, owns, bodies) &&
      (leaving || offJunctions(life, bodies, life.groundBodies(previous)))
    );
  };
  let candidate = life.recoveryApproaches.get(m);
  if (
    candidate &&
    (candidate.line !== m.line || candidate.from !== m.from || candidate.dir !== m.dir)
  ) {
    life.recoveryApproaches.delete(m);
    if (life.recoveryLeaders.get(candidate.line) === m) life.recoveryLeaders.delete(candidate.line);
    return false;
  }
  if (!candidate) {
    if (!recoverySearchReady(life, m, dt)) return false;
    // Reject-only whole-corridor inspection, including usable departure space.
    // The actual translation is executed in subsequent speed-bounded steps.
    for (const retreat of RECOVERY.retreats) {
      for (const shift of [...new Set([before.roadShift ?? 0, 0])]) {
        restoreMover(m, before);
        if (retreat * life.perMeter > m.d) continue;
        m.d -= retreat * life.perMeter;
        m.roadShift = shift;
        life.advance(m, 0, false);
        if (!sourceOwned(leaves ? m : before) || !guard(m, before, false)) continue;
        const approach = { ...m };
        turnRound(life, m);
        if (!sourceOwned(approach) || !guard(m, approach, false)) continue;
        const reversed = { ...m };
        const { length } = VEHICLES[m.vehicle];
        if (life.lineLength(m.line) / life.perMeter - life.travelled(m) < length) continue;
        life.advance(m, length * life.perMeter, false);
        // It may drive on over the edge of the tile, like anyone.
        if (!offJunctions(life, life.groundBodies(m), life.groundBodies(reversed))) continue;
        if (!guard(m, reversed, false)) continue;
        candidate = {
          line: before.line,
          from: before.from,
          dir: before.dir,
          d: approach.d,
          shift,
          leaves,
        };
        break;
      }
      if (candidate) break;
    }
    restoreMover(m, before);
    if (!candidate) {
      life.recoverySearchRetry.set(m, RECOVERY.contactRetrySeconds);
      return false;
    }
    life.recoveryApproaches.set(m, candidate);
  }
  if (life.recoveryLeaders.get(m.line) !== m) life.recoveryLeaders.set(m.line, m);
  lines.add(m.line);
  const rejected = () => {
    candidate.blocked = (candidate.blocked ?? 0) + dt;
    if (candidate.blocked >= RECOVERY.vehicleApproachSeconds - 1e-9) {
      life.recoveryApproaches.delete(m);
      if (life.recoveryLeaders.get(candidate.line) === m)
        life.recoveryLeaders.delete(candidate.line);
      // The road ahead may be free by now, so it tries that for as long.
      life.recoverySearchRetry.set(m, RECOVERY.vehicleApproachSeconds);
    }
    restoreMover(m, before);
    return false;
  };
  const dx = (candidate.d - m.d) / life.perMeter,
    dy = candidate.shift - (m.roadShift ?? 0);
  const distance = Math.hypot(dx, dy);
  const share = distance
    ? Math.min(1, (dt * Math.min(ROAD_AVOID.steer, m.speed / life.perMeter)) / distance)
    : 1;
  m.d += dx * life.perMeter * share;
  m.roadShift = (m.roadShift ?? 0) + dy * share;
  life.advance(m, 0, false);
  if (!sourceOwned(before, leaves) || !guard(m, before, false)) {
    return rejected();
  }
  if (share < 1) {
    candidate.blocked = 0;
    m.guardWait = undefined;
    m.terrainWait = undefined;
    guard(m, m);
    return false;
  }
  const approached = { ...m };
  turnRound(life, m);
  if (!sourceOwned(approached) || !guard(m, approached)) {
    return rejected();
  }
  life.recoveryApproaches.delete(m);
  life.recoveryLeaders.delete(m.line);
  m.roadSteering = undefined;
  m.roadBackoff = undefined;
  m.guardWait = undefined;
  m.terrainWait = undefined;
  table.release(m);
  lines.add(m.line);
  m.v = 0;
  m.waiting = before.waiting ?? 0;
  // Rearm only after sustained accepted travel clears the previous vehicle footprint.
  life.recoveryProgress.set(m, 0);
  comeAbout(life, m, { ...life.pose(approached, undefined, m) });
  const pose = life.pose(m);
  life.blockedProgress.set(m, { x: pose.x, y: pose.y, hx: m.hx, hy: m.hy, leg: legOf(m) });
  return true;
}

/**
 * Whether a step would take someone off the curb onto a crossing in front of a vehicle that
 * couldn't stop for them. One that can stop yields (pedestrians.ts), and they cross.
 */
export function trafficTooClose(life: TileLife, m: Mover, distance: number): boolean {
  if (life.pedestrianCrossings.empty) return false;
  const pm = life.perMeter;
  const from = life.pose(m, life.pedestrianPose);
  const fx = from.x / pm,
    fy = from.y / pm;
  const crossings = life.pedestrianCrossings.entered(
    { x: fx, y: fy },
    { x: fx + (m.hx * distance) / pm, y: fy + (m.hy * distance) / pm },
  );
  if (!crossings.length) return false;
  const at: Pose = { x: 0, y: 0, hx: 0, hy: 0 };
  for (const c of crossings)
    for (const v of life.movers) {
      if (v.kind !== 'vehicle' || !v.vehicle || v.line !== c.line) continue;
      const speed = (v.v ?? v.speed) / pm;
      if (speed < WALK_GAP.movingMs) continue;
      life.pose(v, at);
      const ahead = (c.body.x - at.x / pm) * at.hx + (c.body.y - at.y / pm) * at.hy;
      const { length } = VEHICLES[v.vehicle];
      const stopping =
        (speed * speed) / (2 * kinematicsOf(v.vehicle).brake) +
        length / 2 +
        WALK_GAP.marginM +
        WALK_GAP.fogM * life.sight.of(v);
      if (ahead > -length / 2 - c.body.length / 2 && ahead < stopping) return true;
    }
  return false;
}

/**
 * A walker passing a vertex keeps its body where it is: `past` (tile units beyond the vertex) and
 * its offset, both along the old segment, become a place along the new one. On the inside of a
 * corner that is a little way in; on the outside, a little short of its start.
 */
export function roundCorner(life: TileLife, m: Mover, past: number, turned: boolean, left: number) {
  const { coords } = life.geo;
  const to = m.from + m.dir;
  const length = segment(life, m.from, to);
  m.d = past;
  if (length <= 0) return;
  const hx = (coords[to * 2]! - coords[m.from * 2]!) / length,
    hy = (coords[to * 2 + 1]! - coords[m.from * 2 + 1]!) / length;
  const cos = m.hx * hx + m.hy * hy,
    sin = m.hx * hy - m.hy * hx;
  if (past || m.avoid) {
    const lane = (m.avoid ?? 0) * life.perMeter;
    m.d = past * cos + lane * sin;
    m.avoid = (lane * cos - past * sin) / life.perMeter;
  }
  // At a dead end walkers turn on the spot (`beginTurn`), each where they stand.
  if (turned && m.turning) {
    faceGroup(m, hx, hy);
    if (m.kind !== 'person') m.bend = undefined;
  }
  // A step long enough to be well past the corner has already come round it.
  else if (left * WALK_TURN.perM > 5 * life.perMeter) m.bend = undefined;
  else if (m.bend || cos < 1 - 1e-9)
    m.bend = wrapTurn((m.bend ?? 0) + headingTurn(hx, hy, m.hx, m.hy));
  m.hx = hx;
  m.hy = hy;
}

/** A dog or cat turns back on the spot, if it has the room to. */
export function turnAnimal(life: TileLife, m: Mover, guard: GroundGuard): boolean {
  const before = snapshotMover(m);
  life.beginTurn(m);
  life.turnBack(m);
  life.advance(m, 0, false);
  if (guard(m, before)) return true;
  restoreMover(m, before);
  return false;
}

/** Whether the one who means to turn round in a street is getting anywhere with that. */
export function makesRoom(life: TileLife, leader: Mover): boolean {
  const approach = life.recoveryApproaches.get(leader);
  return !approach?.held && (approach?.blocked ?? 0) < RECOVERY.contactRetrySeconds;
}
