/** Choosing a lane, and changing into it. */
import { FOLLOW, LANE } from '../config';
import type { JunctionTable } from '../junctions';
import { homeLane, laneFlow, laneIndex, lanePatience, lanesWanted } from '../lane-choice';
import { steerLength, steerLimits } from '../lane-steer';
import { hasTurnSignals } from '../turn-signals';
import { VEHICLES } from '../vehicles';
import type { Mover, RoadManeuver } from './actors';
import { endpointRoom, plannedExit } from './exits';
import { roadSourceBlocked } from './filtering';
import { lastVertex } from './lines';
import { cruiseOf } from './pace';
import { followGap } from './steering';
import type { TileLife } from './tile-life';

/** Road left to change lanes in, m: on past a plain joint too, where as many go on straight. */
export function laneRoom(life: TileLife, m: Mover, table: JunctionTable): number {
  const room = life.roadProtectedRoom(m, table);
  if (room + 1e-6 < life.lineLength(m.line) / life.perMeter - life.travelled(m)) return room;
  const next = plainJoint(life, m);
  return next ? room + life.lineLength(next.line) / life.perMeter : room;
}

/**
 * The street that a vehicle's own goes on in, near the end of it: straight, with as many lanes and
 * no other to turn into. `left` is the road up to there, `entry` where it comes in, m.
 */
export function plainJoint(
  life: TileLife,
  m: Mover,
): { line: number; dir: 1 | -1; left: number; entry: number } | undefined {
  const exit = m.routing?.plan?.exit ?? m.next;
  if (exit === undefined || exit < 0) return;
  const left = life.lineLength(m.line) / life.perMeter - life.travelled(m);
  if (left > LANE.look) return;
  const line = exit >> 1,
    dir = exit & 1 ? -1 : 1,
    end = endOf(life, m);
  if (
    (life.roadVertices.get(life.endKey(end))?.length ?? 0) !== 2 ||
    life.directionalLanes(line).count !== life.directionalLanes(m.line).count ||
    !life.straightOn(m.line, m.dir, line, dir)
  )
    return;
  const entry = (dir * life.directedExit(exit, end).along) / life.perMeter;
  return { line, dir, left, entry };
}

function endOf(life: TileLife, m: Mover): number {
  return m.dir === 1 ? lastVertex(life, m.line) : life.first(m.line);
}

/**
 * How a vehicle would get on with its body `target` m right of the centre line, m/s: behind the
 * nearest ahead on its street, or at the start of the next one where it goes straight on.
 */
function flowAt(life: TileLife, index: number, target: number, wanted: number): number {
  const m = life.movers[index]!,
    half = VEHICLES[m.vehicle!].width / 2 + FOLLOW.roadGap,
    long = VEHICLES[m.vehicle!].length / 2 + FOLLOW.minGap;
  let flow = wanted;
  const behind = (j: number, ahead: number, at: number) => {
    const o = life.movers[j]!;
    if (o === m || ahead <= 0) return;
    const spec = VEHICLES[o.vehicle!],
      future = o.maneuver && !o.maneuver.returning ? life.maneuverOffset(o) : at;
    if (
      Math.max(Math.min(at, future) - target, target - Math.max(at, future)) >=
      half + spec.width / 2
    )
      return;
    const lead = life.inspected === o ? 0 : Math.max(0, o.v ?? o.speed) / life.perMeter;
    flow = Math.min(flow, laneFlow(wanted, ahead - long - spec.length / 2, lead));
  };
  const here = life.progress[index]!;
  for (const j of life.trafficGroups.get(m.line * 2 + (m.dir === 1 ? 1 : 0)) ?? []) {
    const ahead = life.progress[j]! - here;
    if (ahead > LANE.look) break;
    behind(j, ahead, life.offsets[j]!);
  }
  const exit = m.routing?.plan?.exit ?? m.next;
  const left = life.lineLength(m.line) / life.perMeter - life.travelled(m);
  if (exit === undefined || exit < 0 || left > LANE.look) return flow;
  const line = exit >> 1,
    dir = exit & 1 ? -1 : 1;
  if (!life.straightOn(m.line, m.dir, line, dir)) return flow;
  const entry = (dir * life.directedExit(exit, endOf(life, m)).along) / life.perMeter;
  for (const j of life.trafficGroups.get(line * 2 + (dir === 1 ? 1 : 0)) ?? []) {
    const ahead = left + life.progress[j]! - entry;
    if (ahead > LANE.look) break;
    behind(j, ahead, life.offsets[j]!);
  }
  return flow;
}

/** The lane on the side of the turn that a vehicle takes at the end of its street, if any. */
function turnLane(life: TileLife, m: Mover, count: number): number | undefined {
  const left = life.lineLength(m.line) / life.perMeter - life.travelled(m);
  if (left > LANE.turn || !m.routing || !life.curvable[m.line]) return;
  const end = endOf(life, m),
      { side } =
        m.routing.plan ?? plannedExit(life, m, end, life.exitOptions(m, end), true) ?? ({} as { side?: 'left' }); // prettier-ignore
  return side === 'left' ? 0 : side === 'right' ? count - 1 : undefined;
}

/** The lanes a vehicle would change to now, the best first (lane-choice.ts). */
export function lanesFor(life: TileLife, index: number, layout: { count: number }): number[] {
  const m = life.movers[index]!,
    lane = laneIndex(m.chosenLane ?? m.lane, layout.count),
    wanted = cruiseOf(life, m) / life.perMeter;
  const flow: number[] = [];
  for (let to = 0; to < layout.count; to++)
    flow.push(
      Math.abs(to - lane) > 1
        ? 0
        : flowAt(life, index, life.laneTargetOffset(m, (to + 0.5) / layout.count), wanted),
    );
  // Those who turn round at a dead end, or take turns past something, do it one after the other,
  // all out of the same lane.
  if (
    (endpointRoom(life, m) ?? Infinity) < LANE.look * life.perMeter ||
    (life.narrows && !life.geo.oneway?.[m.line] && life.narrows.room(m) < LANE.look)
  )
    return lanesWanted(lane, layout.count - 1, flow, 0);
  // Blind, it passes nobody who drives.
  const leader = life.movers[life.followLeaders[index]!],
    stands = leader && Math.abs(leader.v ?? leader.speed) < LANE.rolling * life.perMeter,
    passes = stands || !life.blind(m);
  return lanesWanted(
    lane,
    homeLane(m.vehicle!, m.lane, layout.count),
    flow,
    passes ? wanted : 0,
    turnLane(life, m, layout.count),
  );
}

/**
 * Whether a vehicle that pulls out now is clear of its leader's side before it gets there. One on its
 * way already may go so much faster than that takes (`pullOutPace`).
 */
function clearsLeader(life: TileLife, m: Mover, leader: Mover, target: number, spare = 1): boolean {
  const v = Math.max(0, m.v ?? m.speed) / life.perMeter / (spare + 1e-6),
    lead = life.inspected === leader ? 0 : Math.max(0, leader.v ?? leader.speed) / life.perMeter;
  if (lead >= v && lead >= LANE.rolling) return true;
  return (
    followGap(life, m, leader) >=
    life.steerOutLength(m, leader, target) * (1 - (v ? Math.min(1, lead / v) : 0))
  );
}

/** Nobody waits for a lane any more, nor shows that they do. */
function settleLane(life: TileLife, m: Mover) {
  if (m.lanePatience === undefined) return;
  m.lanePatience = undefined;
  m.laneSignal = undefined;
}

export function updateLane(
  life: TileLife,
  index: number,
  dt: number,
  table: JunctionTable,
  held: boolean,
) {
  const m = life.movers[index]!;
  if (!m.vehicle || m.kind !== 'vehicle') return;
  const state = m.maneuver;
  if (state) {
    if (state.kind === 'filter' || state.corridor !== undefined || state.shift !== undefined)
      return;
    continueLane(life, index, state, table);
    return;
  }
  // Between two looks there is only something to give up.
  if ((m.laneCooldown ?? 0) > 0 && m.lanePatience === undefined) return;
  const layout = life.directionalLanes(m.line);
  if (
    layout.count < 2 ||
    !hasTurnSignals(m.vehicle) ||
    held ||
    m.roadShift !== undefined ||
    m.curveLengthM !== undefined ||
    (m.guardWait ?? 0) > 0 ||
    life.scenes.merging(m) ||
    life.emergencyOffsets.has(m) ||
    life.zipper.holds(m) ||
    roadSourceBlocked(life, index)
  ) {
    settleLane(life, m);
    return;
  }
  if ((m.laneCooldown ?? 0) > 0) return;
  m.laneCooldown = LANE.every;
  const lanes = lanesFor(life, index, layout);
  if (!lanes.length) {
    settleLane(life, m);
    return;
  }
  const at = life.offsetOf(m),
    lane = laneIndex(m.chosenLane ?? m.lane, layout.count),
    limits = steerLimits(m.vehicle, Math.max(lanePace(life, m), 0)),
    room = laneRoom(life, m, table) - LANE.clear;
  const reachable = lanes
    .map((to) => {
      const preference = (to + 0.5) / layout.count;
      return { to, preference, target: life.laneTargetOffset(m, preference) };
    })
    .filter(({ target }) => steerLength(target - at, 0, limits) <= room + 1e-8);
  if (!reachable.length) {
    settleLane(life, m);
    return;
  }
  const waited = (m.lanePatience ?? 0) + LANE.every;
  m.lanePatience = waited;
  m.laneSignal = reachable[0]!.to < lane ? 'left' : 'right';
  const j = life.followLeaders[index]!,
    line = j >= 0 ? life.movers[j]!.line : undefined,
    leader =
      line === m.line || (line !== undefined && line === plainJoint(life, m)?.line)
        ? life.movers[j]!
        : undefined;
  // Pulling out takes road, so there is no waiting for someone who stands.
  const stands = leader && Math.abs(leader.v ?? leader.speed) < LANE.rolling * life.perMeter;
  if (!stands && waited + 1e-8 < lanePatience(m.vehicle)) return;
  for (const { to, preference, target } of reachable) {
    const clears = leader && clearsLeader(life, m, leader, target);
    if (leader && !clears && sharesWay(life, m, leader, target)) continue;
    if (!life.roadGapSafe(m, target, false, clears ? leader : undefined, true)) continue;
    m.maneuver = { kind: 'lane', target: preference };
    m.laneSignal = to < lane ? 'left' : 'right';
    m.lanePatience = undefined;
    if (to < lane && leader?.line === m.line) life.overtakes.out(m, true);
    return;
  }
}

/** Whether there is road enough to change lanes in, up to `room` m ahead and to whoever is there. */
export function reachesLane(
  life: TileLife,
  m: Mover,
  target: number,
  room: number,
  leader: Mover,
): boolean {
  const limits = steerLimits(m.vehicle, Math.max(lanePace(life, m), 0));
  return (
    steerLength(target - life.offsetOf(m), 0, limits) <= room &&
    (clearsLeader(life, m, leader, target) || !sharesWay(life, m, leader, target))
  );
}

/** Road to keep behind someone who stands at the curb, to get round them in the next lane, m. */
export function standOff(life: TileLife, m: Mover, leader: Mover, table: JunctionTable): number {
  if (m.line !== leader.line || m.dir !== leader.dir || m.maneuver || !hasTurnSignals(m.vehicle))
    return 0;
  const { count } = life.directionalLanes(m.line),
    lane = laneIndex(m.chosenLane ?? m.lane, count);
  if (count < 2 || lane === 0) return 0;
  const out = life.steerOutLength(m, leader, life.laneTargetOffset(m, (lane - 0.5) / count));
  return laneRoom(life, m, table) > out + LANE.clear ? out + 0.5 : 0;
}

/** Speed to reckon a lane change with, m/s: whoever crawls picks up some on the way. */
function lanePace(life: TileLife, m: Mover): number {
  return Math.max((m.v ?? m.speed) / life.perMeter, LANE.pace);
}

/** Whether a vehicle ahead is in the way of one that moves over to `target`. */
function sharesWay(life: TileLife, m: Mover, other: Mover, target: number): boolean {
  const at = life.offsetOf(m),
    there = life.offsetOf(other);
  return (
    Math.max(Math.min(at, target) - there, there - Math.max(at, target)) <
    (VEHICLES[m.vehicle!].width + VEHICLES[other.vehicle!].width) / 2 + FOLLOW.roadGap
  );
}

/** Once under way a lane change is finished, unless that is unsafe, or going back is shorter. */
function continueLane(life: TileLife, index: number, state: RoadManeuver, table: JunctionTable) {
  const m = life.movers[index]!,
    leader = life.movers[life.followLeaders[index]!];
  const at = life.offsetOf(m),
    preference = m.chosenLane ?? m.lane,
    goal = life.laneTargetOffset(m, preference);
  if (!state.returning || (state.kind === 'lane' && state.target !== preference)) {
    const target = life.maneuverOffset(m),
      limits = steerLimits(m.vehicle, (m.v ?? m.speed) / life.perMeter);
    const across =
      Math.abs(target - at) <= Math.abs(goal - at) ||
      steerLength(target - at, m.latYaw ?? 0, limits) <= laneRoom(life, m, table);
    // Out from behind whoever leads in time it drives on, though it couldn't stay behind them.
    const cleared = () =>
      leader && state.kind === 'lane' && clearsLeader(life, m, leader, target, LANE.near)
        ? leader
        : undefined;
    // Hardly any of the way left, there is nothing to go back for.
    const there = Math.abs(target - at) < LANE.settles;
    if (across && (there || life.roadGapSafe(m, target, true, cleared()))) {
      if (state.returning) {
        m.maneuver = { ...state, returning: undefined };
        if (Math.abs(target - at) > LANE.settles) m.laneSignal = target < at ? 'left' : 'right';
      }
      return;
    }
  }
  if (life.roadGapSafe(m, goal, true)) {
    m.maneuver = { ...state, kind: 'return', target: preference, returning: true };
    // Settling may cross the lane's middle by a hair; that is no reason to signal back.
    if (Math.abs(goal - at) > LANE.settles) m.laneSignal = goal < at ? 'left' : 'right';
  } else if (state.kind === 'return' || !state.returning)
    m.maneuver = { ...state, kind: 'lane', returning: true };
}

/**
 * A vehicle between lanes that the guard keeps refusing isn't going anywhere yet. Traffic beside
 * it passes by where it stands, which is often what it is waiting for.
 */
export function pinned(life: TileLife, m: Mover): boolean {
  return !!m.maneuver && (m.guardWait ?? 0) >= LANE.yieldAfter;
}
