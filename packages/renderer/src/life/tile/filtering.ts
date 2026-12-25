/** Two wheels that go between the lanes, and the room there is beside a queue. */
import { DRIVER, FILTER, FOLLOW, JUNCTION, kinematicsOf, LANE, ROAD_MARGIN_M } from '../config';
import type { JunctionTable } from '../junctions';
import { laneIndex } from '../lane-choice';
import { approach } from '../motion';
import { extraGap, extraHeadway } from '../temperament';
import { VEHICLES } from '../vehicles';
import { type Mover, type RoadManeuver, twoWheels } from './actors';
import { laneRoom, lanesFor, plainJoint, reachesLane } from './lane-changes';
import { lastVertex } from './lines';
import { followGap, roomToSteerOut } from './steering';
import type { TileLife } from './tile-life';

/**
 * Where a rider fits past the queue, the best first: `corridor` as a fraction of its side of the
 * street, for `reach` m. On the lines between the lanes, or where there is only one at the curb; and
 * in the room that those who stand in line really leave there, two abreast if it is wide enough.
 */
function filterCorridors(
  life: TileLife,
  m: Mover,
  group: readonly number[],
  progress: number,
  at: number,
) {
  const { count, start, span, width } = life.directionalLanes(m.line);
  const lines =
    count > 1
      ? Array.from({ length: count - 1 }, (_, n) => start + (n + 1) * width).sort(
          (a, b) => Math.abs(a - at) - Math.abs(b - at) || a - b,
        )
      : [start + span];
  const found: { corridor: number; reach: number }[] = lines.map((line) => ({
    corridor: (line - start) / span,
    reach: FILTER.queue,
  }));
  const rider = VEHICLES[m.vehicle!].width,
    gap = FOLLOW.roadGap;
  const queue = group.flatMap((j) => {
    const peer = life.movers[j]!,
      ahead = progressOf(life, peer) - progress;
    if (twoWheels(peer) || ahead < 0 || ahead > FILTER.queue) return [];
    const middle = life.offsetOf(peer),
      half = VEHICLES[peer.vehicle!].width / 2;
    return [{ middle, from: middle - half, to: middle + half, ahead }];
  });
  if (!queue.length) return found;
  queue.sort((a, b) => a.ahead - b.ahead);
  /** Between `from` and `to`, up to the first of the queue who leaves too little of it. */
  const room = (
    from: number,
    to: number,
    line: number,
    leftOf = (middle: number) => middle < line,
  ) => {
    let reach: number = FILTER.queue;
    for (const [n, peer] of queue.entries()) {
      const left = leftOf(peer.middle) ? Math.max(from, peer.to) : from,
        right = leftOf(peer.middle) ? to : Math.min(to, peer.from);
      if (right - left < rider + 2 * gap + FILTER.slack) {
        if (!n) return [];
        reach = (queue[n - 1]!.ahead + peer.ahead) / 2;
        break;
      }
      from = left;
      to = right;
    }
    // Close to the line, and to each other.
    const wide = to - from,
      abreast = wide >= 2 * rider + 3 * gap + FILTER.slack ? 2 : 1,
      apart = Math.min((wide - abreast * rider) / (abreast + 1), 2 * gap),
      half = (abreast * rider + (abreast - 1) * apart) / 2,
      middle = Math.max(from + apart + half, Math.min(to - apart - half, line));
    // Where fewer of them are before it.
    const taken = (slot: number) =>
      group.filter((j) => {
        const peer = life.movers[j]!;
        return (
          peer !== m &&
          twoWheels(peer) &&
          progressOf(life, peer) > progress &&
          Math.abs(life.maneuverOffset(peer) - slot) < rider
        );
      }).length;
    return Array.from(
      { length: abreast },
      (_, n) => middle + (n - (abreast - 1) / 2) * (rider + apart),
    )
      .map((slot) => ({ slot, taken: taken(slot) }))
      .sort((a, b) => a.taken - b.taken || Math.abs(a.slot - at) - Math.abs(b.slot - at))
      .map(({ slot }) => ({ corridor: (slot - start) / span, reach }));
  };
  if (count > 1) for (const line of lines) found.unshift(...room(line - width, line + width, line));
  else {
    const edge = gap - FILTER.margin;
    found.push(
      ...room(start, start + span + edge, start + span, () => true),
      ...room(start - edge, start + span, start, () => false),
    );
  }
  return found;
}

/** How far a vehicle is along its line, the way it goes, m. */
export function progressOf(life: TileLife, m: Mover) {
  return (m.dir * life.along[m.from]! + m.d) / life.perMeter;
}

/** `TileLife.roadGapSafe`. */
export function roadGapSafe(
  life: TileLife,
  m: Mover,
  target: number,
  continuing = false,
  /** Someone ahead whose side it is past by the time it gets there (`clearsLeader`). */
  cleared?: Mover,
  /** It isn't turned yet, but would be all the way over. */
  turned = false,
): boolean {
  const at = life.offsetOf(m),
    body = life.roadEnvelope(m, undefined, turned ? target : undefined);
  const progress = (m.dir * life.along[m.from]! + m.d) / life.perMeter;
  const velocity = Math.max(0, (m.v ?? m.speed) / life.perMeter);
  // The groups are this step's from its start, and whoever leads may have gone over since.
  const next = plainJoint(life, m);
  for (const code of next
    ? [m.line * 2 + (m.dir === 1 ? 1 : 0), next.line * 2 + (next.dir === 1 ? 1 : 0)]
    : [m.line * 2 + (m.dir === 1 ? 1 : 0)])
    for (const index of life.trafficGroups.get(code) ?? []) {
      const other = life.movers[index]!;
      if (other === m || other === cleared) continue;
      const along = (other.dir * life.along[other.from]! + other.d) / life.perMeter;
      let separation;
      if (other.line === m.line && other.dir === m.dir) separation = along - progress;
      else if (next && other.line === next.line && other.dir === next.dir)
        separation = next.left + along - next.entry;
      else continue;
      if (!roadGapClear(life, m, other, separation, at, target, body, velocity, continuing))
        return false;
    }
  // All passed junctions matter, including interior vertices and routes the mover did not take.
  // The road population's stopping/body bound excludes distant approaches before pose queries.
  const exit = m.line * 2 + (m.dir === 1 ? 0 : 1);
  const start = m.dir === 1 ? life.first(m.line) : lastVertex(life, m.line);
  for (let vertex = m.from; m.dir === 1 ? vertex >= start : vertex <= start; vertex -= m.dir) {
    const travelled = (m.dir * (life.along[m.from]! - life.along[vertex]!) + m.d) / life.perMeter;
    if (travelled > body.length + life.roadRearReachM + 1e-6) break;
    for (const arm of life.roadVertices.get(life.endKey(vertex)) ?? []) {
      if (arm.code >> 1 === m.line) continue;
      for (const index of life.trafficGroups.get(arm.code) ?? []) {
        const other = life.movers[index]!;
        if ((other.routing?.plan?.exit ?? other.next) !== exit) continue;
        const remaining =
          (other.dir * (life.along[arm.vertex]! - life.along[other.from]!) - other.d) /
          life.perMeter;
        if (remaining < -JUNCTION.insideToleranceM) continue;
        if (
          !roadGapClear(
            life,
            m,
            other,
            -remaining - travelled,
            at,
            target,
            body,
            velocity,
            continuing,
            true,
          )
        )
          return false;
      }
    }
  }
  return true;
}

function roadGapClear(
  life: TileLife,
  m: Mover,
  other: Mover,
  separation: number,
  at: number,
  target: number,
  body: { length: number; width: number },
  velocity: number,
  continuing: boolean,
  incoming = false,
): boolean {
  const peerVelocity =
    life.inspected === other ? 0 : Math.max(0, (other.v ?? other.speed) / life.perMeter);
  const required =
    FOLLOW.minGap +
    (separation >= 0
      ? continuing
        ? Math.max(0, (velocity ** 2 - peerVelocity ** 2) / (2 * kinematicsOf(m.vehicle).brake))
        : FOLLOW.headway * velocity
      : Math.max(0, (peerVelocity ** 2 - velocity ** 2) / (2 * kinematicsOf(other.vehicle).brake)));
  const spec = VEHICLES[other.vehicle!];
  // A projected half-length cannot exceed half the sum of the physical sides at any yaw.
  // This bounds the exact gap inequalities before constructing a distant actor's pose.
  if (Math.abs(separation) > required + body.length + (spec.length + spec.width) / 2 + 1e-6)
    return true;
  const peerPose = incoming ? life.pose(other, life.leaderPose) : undefined;
  const offset = peerPose
      ? ((peerPose.x - m.x) * -m.hy + (peerPose.y - m.y) * m.hx) / life.perMeter
      : life.offsetOf(other),
    peer = life.roadEnvelope(other);
  let future = other.maneuver ? life.maneuverOffset(other) : offset;
  if (incoming) {
    const state = other.maneuver;
    future = state
      ? life.vehicleLane({ ...other, chosenLane: state.target }, m.line)
      : life.vehicleLane(other, m.line) + (other.lat ?? 0);
    if (state?.kind === 'filter' && state.corridor !== undefined) {
      const layout = life.directionalLanes(m.line);
      future =
        layout.count === 1
          ? layout.start + layout.span - spec.width / 2 - ROAD_MARGIN_M
          : layout.start + layout.span * state.corridor;
    }
    future += other.roadShift ?? 0;
    const along = Math.abs(other.hx * m.hx + other.hy * m.hy),
      across = Math.abs(other.hy * m.hx - other.hx * m.hy);
    const length = peer.length,
      width = peer.width;
    peer.length = Math.max(length, along * length + across * width);
    peer.width = Math.max(width, along * width + across * length);
  }
  const lateral = Math.max(
    Math.min(at, target) - Math.max(offset, future),
    Math.min(offset, future) - Math.max(at, target),
  );
  if (lateral >= body.width + peer.width + FOLLOW.roadGap) return true;
  const gap = Math.abs(separation) - body.length - peer.length;
  if (gap < FOLLOW.minGap) return false;
  if (separation >= 0) {
    if (!continuing && gap + 1e-8 < FOLLOW.minGap + FOLLOW.headway * velocity) return false;
    const lead =
      life.inspected === other ? 0 : Math.max(0, (other.v ?? other.speed) / life.perMeter);
    if (
      continuing &&
      approach(gap - FOLLOW.minGap, lead, kinematicsOf(m.vehicle).brake) + 1e-8 < velocity
    )
      return false;
  } else {
    const rearSpeed =
      life.inspected === other ? 0 : Math.max(0, (other.v ?? other.speed) / life.perMeter);
    if (
      approach(gap - FOLLOW.minGap, velocity, kinematicsOf(other.vehicle).brake) + 1e-8 <
      rearSpeed
    )
      return false;
  }
  return true;
}

export function filterCap(life: TileLife, m: Mover, clock: number): number {
  const queue = m.maneuver?.queueSpeed ?? 0;
  // With nobody beside it any more, and no light to stop at, it goes as fast as it likes.
  if (queue === Infinity && !life.signals.redAhead(m, clock)) return m.speed;
  return Math.min(m.speed / life.perMeter, queue + FILTER.gain, FILTER.max) * life.perMeter;
}

/** An inherited too-small source gap already fails every full-sweep entry check. */
export function roadSourceBlocked(life: TileLife, index: number): boolean {
  if (life.caps[index] !== 0) return false;
  const m = life.movers[index]!,
    j = life.followLeaders[index]!;
  if (j < 0) return false;
  const leader = life.movers[j]!;
  if (leader.line !== m.line || leader.dir !== m.dir) return false;
  // This cheap branch is only for straight accepted poses. Curves and existing maneuvers
  // retain the full projection/sweep query, including every source and rear follower.
  if (
    m.maneuver ||
    leader.maneuver ||
    m.roadYaw ||
    leader.roadYaw ||
    m.latYaw ||
    leader.latYaw ||
    m.came !== undefined ||
    leader.came !== undefined ||
    m.routing?.plan ||
    leader.routing?.plan ||
    m.next !== undefined ||
    leader.next !== undefined ||
    lastVertex(life, m.line) - life.first(m.line) !== 1
  )
    return false;
  const gap =
    (leader.dir * life.along[leader.from]! + leader.d - m.dir * life.along[m.from]! - m.d) /
      life.perMeter -
    (VEHICLES[m.vehicle!].length + VEHICLES[leader.vehicle!].length) / 2;
  return gap < FOLLOW.minGap - 1e-6;
}

/** Queue identity can change as the rider passes; its velocity remains meaningful meanwhile. */
/** Whether nobody would have to brake for a rider who goes back in before them. */
function wellAhead(
  life: TileLife,
  m: Mover,
  group: readonly number[],
  lane: number,
  progress: number,
): boolean {
  return group.every((index) => {
    const peer = life.movers[index]!,
      behind = progress - progressOf(life, peer),
      gap = behind - (VEHICLES[m.vehicle!].length + VEHICLES[peer.vehicle!].length) / 2;
    const velocity = Math.max(0, (peer.v ?? peer.speed) / life.perMeter);
    return (
      behind <= 0 ||
      velocity < LANE.rolling ||
      gap > FOLLOW.minGap + extraGap(peer) + (FOLLOW.headway + extraHeadway(peer)) * velocity ||
      Math.abs(life.offsetOf(peer) - lane) >=
        (VEHICLES[m.vehicle!].width + VEHICLES[peer.vehicle!].width) / 2 + FOLLOW.roadGap
    );
  });
}

/** How much road a rider needs before the next stop to set out past the queue, m: less at a red light. */
function filterRoom(life: TileLife, m: Mover, clock: number) {
  return life.signals.redAhead(m, clock) ? FILTER.least : FILTER.clear;
}

/** `TileLife.updateFilter`. */
export function updateFilter(life: TileLife, index: number, table: JunctionTable, clock: number) {
  const m = life.movers[index]!;
  if (m.kind !== 'vehicle' || !twoWheels(m)) return;
  let state = m.maneuver;
  if (state && state.corridor === undefined && state.kind !== 'filter') {
    // Whoever has given up a change of lanes before a red light can still go in between.
    if (!state.returning || !life.signals.redAhead(m, clock)) return;
    state = undefined;
  }
  if (
    !state &&
    (life.followLeaders[index]! < 0 ||
      // Blind, it only goes round whoever has stopped at the roadside.
      (life.blind(m) && !life.scenes.held(life.movers[life.followLeaders[index]!]!)) ||
      (m.filterRetry ?? 0) > 0 ||
      (m.roadScan ?? 0) > 0 ||
      // A rider commits while there is still road left to steer out in.
      ((m.v ?? m.speed) / life.perMeter > FILTER.max &&
        followGap(life, m, life.movers[life.followLeaders[index]!]!) > FILTER.reach) ||
      m.roadShift !== undefined ||
      m.curveLengthM !== undefined ||
      life.scenes.merging(m) ||
      roadSourceBlocked(life, index) ||
      life.roadProtectedRoom(m, table) <= filterRoom(life, m, clock))
  )
    return;
  const refresh = !state || (m.roadScan ?? 0) <= 0;
  if (refresh) m.roadScan = 0.5;
  const group = life.trafficGroups.get(m.line * 2 + (m.dir === 1 ? 1 : 0)) ?? [];
  const at = life.offsetOf(m),
    layout = life.directionalLanes(m.line);
  const original = life.laneTargetOffset(m, m.chosenLane ?? m.lane);
  const progress = (m.dir * life.along[m.from]! + m.d) / life.perMeter;
  let queue: Mover | undefined,
    nearest = Infinity,
    passed = true;
  const reference = state ? original : at;
  if (refresh)
    for (const j of group) {
      const peer = life.movers[j]!;
      if (peer === m || peer.line !== m.line || peer.dir !== m.dir || twoWheels(peer)) continue;
      const ahead = progressOf(life, peer) - progress,
        separation = Math.abs(ahead);
      if (
        ahead < FILTER.queue &&
        ahead > -(VEHICLES[m.vehicle!].length + VEHICLES[peer.vehicle!].length) / 2
      )
        passed = false;
      if (
        separation > 60 ||
        separation >= nearest ||
        Math.abs(reference - life.offsetOf(peer)) >=
          (VEHICLES[m.vehicle!].width + VEHICLES[peer.vehicle!].width) / 2 + FOLLOW.roadGap
      )
        continue;
      nearest = separation;
      queue = peer;
    }
  const velocity =
    state && refresh && passed
      ? Infinity
      : queue
        ? life.inspected === queue
          ? 0
          : Math.max(0, (queue.v ?? queue.speed) / life.perMeter)
        : state?.queueSpeed;
  if (state) {
    if (velocity !== undefined && velocity !== state.queueSpeed) {
      state = { ...state, queueSpeed: velocity };
      m.maneuver = state;
    }
    // Before a red light it is as far as it gets.
    if (refresh && state.front !== undefined && (m.v ?? 0) < DRIVER.standing * life.perMeter)
      life.overtakes.front(m, queue);
    const transit = life.scenes.services.get(m)?.site;
    const request =
      state.returning ||
      (velocity ?? 0) > FILTER.leave ||
      life.narrows?.room(m) === 0 ||
      (transit?.road === m.line && life.roadProtectedRoom(m, table) < FILTER.clear);
    if (request && state.kind === 'filter') {
      if (
        // Not with a junction right ahead or in it.
        life.roadProtectedRoom(m, table) > FILTER.least &&
        wellAhead(life, m, group, original, progress) &&
        life.roadGapSafe(m, original)
      ) {
        m.maneuver = {
          ...state,
          kind: 'return',
          target: m.chosenLane ?? m.lane,
          returning: true,
        };
        if (Math.abs(original - at) > 1e-6) m.laneSignal = original < at ? 'left' : 'right';
      } else if (!state.returning) m.maneuver = { ...state, returning: true };
    } else if (state.kind === 'return' && !life.roadGapSafe(m, original, true)) {
      m.maneuver = { ...state, kind: 'filter', returning: true };
    }
    return;
  }
  const leaderIndex = life.followLeaders[index]!,
    red = life.signals.redAhead(m, clock);
  if (
    leaderIndex < 0 ||
    !queue ||
    // Behind riders alone there is no queue to pass.
    passed ||
    velocity === undefined ||
    velocity >= (red ? FILTER.leave : FILTER.enter) ||
    ((m.v ?? m.speed) / life.perMeter > FILTER.max &&
      followGap(life, m, life.movers[leaderIndex]!) > FILTER.reach) ||
    (m.filterRetry ?? 0) > 0 ||
    m.roadShift !== undefined ||
    m.curveLengthM !== undefined ||
    life.scenes.merging(m) ||
    life.roadProtectedRoom(m, table) <= filterRoom(life, m, clock)
  )
    return;
  // Where the next lane is free it takes that instead (`updateLane`).
  if (layout.count > 1) {
    const lanes = lanesFor(life, index, layout);
    // At a red light only one that nobody stands in up to the line.
    const taken = (lane: number) =>
      group.some((j) => {
        const peer = life.movers[j]!,
          ahead = progressOf(life, peer) - progress;
        return (
          ahead > 0 &&
          ahead < FILTER.queue &&
          !twoWheels(peer) &&
          laneIndex(peer.chosenLane ?? peer.lane, layout.count) === lane
        );
      });
    // And only while there is road left to change lanes in: later it goes in between.
    const leader = life.movers[leaderIndex]!;
    const free = (lane: number) =>
      !taken(lane) &&
      reachesLane(
        life,
        m,
        life.laneTargetOffset(m, (lane + 0.5) / layout.count),
        laneRoom(life, m, table) - LANE.clear,
        leader,
      );
    if (red ? lanes.some(free) : lanes.length) return;
  }
  const leaderAhead = progressOf(life, life.movers[leaderIndex]!) - progress;
  for (const { corridor, reach } of filterCorridors(life, m, group, progress, at)) {
    // Not to stand behind the same one again.
    if (reach < leaderAhead) continue;
    const candidate: RoadManeuver = {
      kind: 'filter',
      target: m.chosenLane ?? m.lane,
      corridor,
      queueSpeed: velocity,
    };
    const fit = life.filterCorridor(m, candidate);
    if (!fit) continue;
    const half = VEHICLES[m.vehicle!].width / 2;
    const { offset, maneuver: chosen } = fit;
    let clear = true;
    for (const j of group) {
      const peer = life.movers[j]!;
      const ahead = progressOf(life, peer) - progress;
      if (
        peer === m ||
        ahead > reach ||
        // They go one behind the other, and those they have passed are no matter.
        (twoWheels(peer) && peer.maneuver?.corridor !== undefined) ||
        ahead < -VEHICLES[peer.vehicle!].length
      )
        continue;
      if (
        Math.abs(offset - life.offsetOf(peer)) <
        half + life.roadEnvelope(peer).width + FOLLOW.roadGap
      ) {
        clear = false;
        break;
      }
    }
    if (
      !clear ||
      !life.roadGapSafe(m, offset) ||
      !roomToSteerOut(life, m, life.movers[leaderIndex]!, offset)
    )
      continue;
    m.maneuver = chosen;
    m.laneSignal = offset < at ? 'left' : 'right';
    m.lanePatience = undefined;
    return;
  }
}

/** Count final simulation outcomes once, including a step whose every guard trial failed. */
export function recordFilterStep(life: TileLife, m: Mover, before: Mover) {
  const state = m.maneuver;
  if (state?.kind !== 'filter') return;
  const displaced =
    Math.abs((m.lat ?? 0) - (before.lat ?? 0)) > 1e-8 ||
    Math.hypot(m.x - before.x, m.y - before.y) > 1e-8 * life.perMeter;
  const blocked = displaced ? 0 : (state.blocked ?? 0) + 1;
  if (blocked !== (state.blocked ?? 0) || (blocked >= 2 && !state.returning))
    m.maneuver = { ...state, blocked, returning: state.returning || blocked >= 2 };
  if (blocked >= 2) m.filterRetry = FILTER.retry;
}
