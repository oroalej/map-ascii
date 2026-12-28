/** How close a driver may come to what is ahead. */
import { VEHICLE_TYPES } from '@atlas/shared';
import {
  DRIVE,
  DRIVER,
  FILTER,
  FOLLOW,
  isWalker,
  JUNCTION,
  kinematicsOf,
  LANE,
  ROAD_AVOID,
  SWING,
  TERMINAL,
} from '../config';
import { PAIR, rams } from '../crash-pair';
import type { LifeDiagnostics } from '../diagnostics';
import { foggyHeadway } from '../driving';
import { EMERGENCY, isUrgent } from '../emergency';
import type { JunctionTable, Movement } from '../junctions';
import { pullOutPace } from '../lane-steer';
import { marketPace } from '../market-street';
import { approach } from '../motion';
import { PASSING } from '../passing';
import { extraGap, extraHeadway, hasTemperament, moveOffRoom } from '../temperament';
import { VEHICLES } from '../vehicles';
import { crewRoom, type Mover } from './actors';
import { laneAhead, mergeLane, terminalReach } from './carriageway';
import { emergencyPassFits } from './effects';
import { besideOthers, oneWayEndRoom, roomToDeadEnd } from './exits';
import { boxRoom } from './junction-queue';
import { pinned, standOff } from './lane-changes';
import { tightTarget } from './lanes';
import { lastVertex, segment } from './lines';
import { cruiseOf, stopTarget } from './pace';
import { followGap } from './steering';
import type { TileLife } from './tile-life';

let terminalLookaheadM: number | undefined;

/** Room beside itself that a long vehicle's tail takes in a bend it is about to go round, m. */
function tailSwing(life: TileLife, m: Mover): number {
  const { length } = VEHICLES[m.vehicle!];
  if (length < LANE.long || m.kind !== 'vehicle' || life.directionalLanes(m.line).count < 2)
    return 0;
  const vertex = m.from + m.dir,
    left = segment(life, m.from, vertex) - m.d;
  return left <= (length + FOLLOW.laneAheadM) * life.perMeter && life.cornerWithin(m, vertex, left)
    ? length * LANE.swing
    : 0;
}

function mergingOverlap(
  life: TileLife,
  i: number,
  j: number,
  lane: number,
  envelope: (index: number) => { length: number; width: number },
  futureOffset: (index: number) => number,
  varies: (index: number) => boolean,
): boolean {
  const { movers, offsets } = life;
  const a = movers[i]!,
    b = movers[j]!;
  // Terrain recovery can use the clear part of the road and then return to the lane.
  // Keep a following gap throughout that maneuver, including both lateral directions.
  if (a.roadShift !== undefined || b.roadShift !== undefined) return true;
  if (a.maneuver || b.maneuver) {
    // A held return is going nowhere yet; the gap check before it moves protects that lane.
    const seeks = (o: Mover) =>
      !pinned(life, o) && !!o.maneuver && (!o.maneuver.returning || o.maneuver.kind === 'return');
    const futureA = seeks(a) ? futureOffset(i) : lane;
    const futureB = seeks(b) ? futureOffset(j) : offsets[j]!;
    const gap = Math.max(
      Math.min(lane, futureA) - Math.max(offsets[j]!, futureB),
      Math.min(offsets[j]!, futureB) - Math.max(lane, futureA),
    );
    if (gap < envelope(i).width + envelope(j).width + FOLLOW.roadGap) return true;
  }
  const mergingA = life.scenes.merging(a),
    mergingB = life.scenes.merging(b);
  // A lane that bends or meets a narrower road moves sideways: compare where it goes next.
  const bendsA = !mergingA && varies(i) && !pinned(life, a),
    bendsB = !mergingB && varies(j) && !pinned(life, b);
  const width = (VEHICLES[a.vehicle!].width + VEHICLES[b.vehicle!].width) / 2;
  if (!mergingA && !mergingB && !bendsA && !bendsB) return false;
  const futureA =
      mergingA && lane === offsets[i]
        ? mergeLane(life, a)
        : bendsA && lane === offsets[i]
          ? laneAhead(life, a)
          : lane,
    futureB = mergingB ? mergeLane(life, b) : bendsB ? laneAhead(life, b) : offsets[j]!;
  const separation = Math.max(
    Math.min(lane, futureA) - Math.max(offsets[j]!, futureB),
    Math.min(offsets[j]!, futureB) - Math.max(lane, futureA),
  );
  // Riders who are past steering out squeeze by the queue as close as anyone does.
  const settled = (o: Mover) => o.maneuver?.corridor !== undefined && !o.latYaw;
  return separation < width + (settled(a) || settled(b) ? FOLLOW.roadGap : FOLLOW.lateralPad);
}

export function capJunction(life: TileLife, index: number, movement: Movement, dt: number): void {
  const pm = life.perMeter;
  const ahead =
    movement.ahead >= -JUNCTION.insideToleranceM * pm
      ? movement.ahead
      : (movement.boxAhead ?? movement.ahead);
  const m = life.movers[index]!;
  if (ahead < -JUNCTION.insideToleranceM * pm) {
    // Past its stop, but not in the box yet: it brakes hard in what is left, never on the spot.
    const room = movement.line === m.line ? boxRoom(life, m, movement) : -Infinity;
    if (room < -JUNCTION.insideToleranceM * pm) return;
    const v = m.v ?? 0,
      brake = Math.max(JUNCTION.brake * pm, room > 0 ? v ** 2 / (2 * room) : Infinity);
    life.speeds[index] = 0;
    life.caps[index] = Math.min(life.caps[index]!, v > 0 ? Math.max(0, v - brake * dt) : 0);
    return;
  }
  life.speeds[index] = Math.min(life.speeds[index]!, stopTarget(life, m, ahead));
  life.caps[index] = Math.min(life.caps[index]!, Math.max(0, ahead) / dt);
}

/** How far on something is that somebody would drive into (`TileLife.blocks`), beyond the room they leave before it; not what they are beside already. */
function blockedIn(life: TileLife, m: Mover): number {
  const { length, width } = VEHICLES[m.vehicle!],
    { perMeter: pm } = life,
    at = life.pose(m, life.followingPose);
  let room = Infinity;
  for (const blocks of life.blocks.values())
    for (const { x, y, reach } of blocks) {
      const [dx, dy] = [x - at.x, y - at.y];
      const ahead = dx * at.hx + dy * at.hy - reach,
        beside = Math.abs(dy * at.hx - dx * at.hy) - reach - (width / 2 + FOLLOW.blockAside) * pm;
      if (beside < 0 && ahead > 0) room = Math.min(room, ahead - (length / 2 + FOLLOW.blockAhead) * pm); // prettier-ignore
    }
  return Math.max(0, room);
}

/** `TileLife.followLimits`. */
export function followLimits(
  life: TileLife,
  dt: number,
  table: JunctionTable,
  diagnostics?: LifeDiagnostics,
): Float64Array {
  const { movers, perMeter: pm, speeds, caps, progress, offsets } = life;
  const epoch = ++life.followingEnvelopeEpoch;
  life.stepSeconds = dt;
  life.coasting = DRIVER.coast * pm * dt;
  const futureOffset = (index: number) => {
    if (life.followingManeuverEpochs[index] !== epoch) {
      life.followingManeuverOffsets[index] = life.maneuverOffset(movers[index]!);
      life.followingManeuverEpochs[index] = epoch;
    }
    return life.followingManeuverOffsets[index]!;
  };
  const envelope = (index: number) => {
    const out = (life.followingEnvelopes[index] ??= { length: 0, width: 0 });
    if (life.followingEnvelopeEpochs[index] !== epoch) {
      const m = movers[index]!;
      life.roadEnvelope(m, out, m.maneuver ? futureOffset(index) : undefined);
      life.followingEnvelopeEpochs[index] = epoch;
    }
    return out;
  };
  const varies = (index: number) => {
    if (life.followingVariesEpochs[index] !== epoch) {
      life.followingVaries[index] = life.offsetVaries(movers[index]!, FOLLOW.laneAheadM);
      life.followingVariesEpochs[index] = epoch;
    }
    return life.followingVaries[index]!;
  };
  const deadEndRoom = (index: number) => {
    if (life.followingEndEpochs[index] !== epoch) {
      life.followingEnds[index] = roomToDeadEnd(life, movers[index]!);
      life.followingEndEpochs[index] = epoch;
    }
    return life.followingEnds[index]!;
  };
  for (let i = 0; i < movers.length; i++) {
    const m = movers[i]!;
    speeds[i] = cruiseOf(life, m);
    life.followLeaders[i] = -1;
    life.followTargets[i] = speeds[i]!;
    caps[i] = Infinity;
    if (life.urgentCount) speeds[i] = Math.min(speeds[i]!, life.makeWay.pace(m) * pm);
    // It only creeps on while it comes about, or the drawing would have to catch up with it.
    if (m.swing) speeds[i] = caps[i] = Math.min(speeds[i]!, SWING.pace * pm);
    if (life.blocks.size && m.kind === 'vehicle') {
      const room = blockedIn(life, m);
      if (room < Infinity) {
        speeds[i] = Math.min(speeds[i]!, approach(room, 0, kinematicsOf(m.vehicle).brake * pm));
        caps[i] = Math.min(caps[i]!, Math.max(room / dt, (m.v ?? 0) - FOLLOW.hard * pm * dt));
      }
    }
    const yielding = life.urgentCount && life.emergencyYielders.get(m);
    if (yielding && yielding.feasible) {
      speeds[i] = Math.min(speeds[i]!, EMERGENCY.yieldMps * pm);
      if (
        yielding.behind <= EMERGENCY.stopBehindM &&
        emergencyPassFits(life, yielding.source, m) &&
        !life.keepsIn(yielding.source, m)
      ) {
        speeds[i] = 0;
        caps[i] = 0;
      }
    }
    const room =
      m.kind === 'vehicle' && life.geo.oneway?.[m.line] ? oneWayEndRoom(life, m) : undefined;
    if (room !== undefined) {
      speeds[i] = Math.min(speeds[i]!, approach(room, 0, kinematicsOf(m.vehicle).brake * pm));
      caps[i] = room / dt;
    }
  }
  life.zipper.prepare(table, dt);
  const limit = (i: number, j: number, separation: number) => {
    const previous = speeds[i]!;
    const m = movers[i]!,
      leader = movers[j]!;
    const spec = VEHICLES[m.vehicle!],
      leaderSpec = VEHICLES[leader.vehicle!];
    let gap = separation - (spec.length + leaderSpec.length) / 2;
    // Whoever brakes too late keeps no distance at all, up to its bumper.
    if (life.rams?.get(m) === leader) {
      speeds[i] = Math.min(previous, rams(gap) * pm);
      caps[i] = Math.min(caps[i]!, (Math.max(0, gap - PAIR.touch / 2) * pm) / dt);
      life.followLeaders[i] = j;
      return;
    }
    if (
      m.chosenLane !== undefined ||
      leader.chosenLane !== undefined ||
      m.maneuver ||
      leader.maneuver ||
      m.lat !== undefined ||
      leader.lat !== undefined
    )
      gap = Math.min(gap, separation - envelope(i).length - envelope(j).length);
    if (
      (m.roadShift !== undefined || leader.roadShift !== undefined || m.latYaw || leader.latYaw) &&
      // Only where they are close and head the same way: round a corner it says nothing.
      gap < FOLLOW.footprint.near &&
      m.hx * leader.hx + m.hy * leader.hy > FOLLOW.footprint.along
    ) {
      // Offset turns compress centreline progress. Leave room behind the actual rear
      // footprint so a following vehicle cannot pin a terrain recovery against its curb.
      const at = life.pose(m, life.followingPose),
        ahead = life.pose(leader, life.leaderPose);
      const front =
        (Math.abs(at.hx * m.hx + at.hy * m.hy) * spec.length +
          Math.abs(-at.hy * m.hx + at.hx * m.hy) * spec.width) /
        2;
      const rear =
        (Math.abs(ahead.hx * m.hx + ahead.hy * m.hy) * leaderSpec.length +
          Math.abs(-ahead.hy * m.hx + ahead.hx * m.hy) * leaderSpec.width) /
        2;
      gap = Math.min(gap, ((ahead.x - at.x) * m.hx + (ahead.y - at.y) * m.hy) / pm - front - rear);
    }
    // A vehicle working its way out of a blockage needs road behind it to back into. Whoever is
    // in that already, or finds itself alongside, brakes hard, but not on the spot.
    const real = gap < 0 ? Infinity : Math.max(0, gap - FOLLOW.least) * pm;
    if (
      leader.roadBackoff !== undefined ||
      leader.roadSteering !== undefined ||
      (leader.terrainWait ?? 0) > 0
    )
      gap -= ROAD_AVOID.room;
    gap -= crewRoom(leader);
    const room = Math.max(0, gap - FOLLOW.minGap) * pm;
    if (room < 0.5 * pm) diagnostics?.following(m, leader);
    const wetRoad = life.scenes.raining && m.kind === 'vehicle' && !!m.vehicle;
    let targetGap: number = wetRoad ? DRIVE.rain.gap : FOLLOW.minGap;
    let headway: number = wetRoad ? DRIVE.rain.headway : FOLLOW.headway;
    const blind = life.sight.of(m);
    if (blind) {
      targetGap += blind * (DRIVE.fog.gap - targetGap);
      headway = foggyHeadway(headway, blind);
    }
    const driver = hasTemperament(m);
    if (driver) {
      targetGap += extraGap(m);
      headway += extraHeadway(m);
    }
    // To pull out past someone, a driver closes up, and behind one who stands it leaves room to.
    // Whoever is on the way out from behind it needn't fall back first, and whoever wants to be
    // keeps the road that takes.
    const pullsOut =
      m.maneuver?.kind === 'lane' &&
      !m.maneuver.returning &&
      Math.abs(
        (leader.line === m.line ? life.laneTargetOffset(m, m.maneuver.target) : futureOffset(i)) -
          offsets[j]!,
      ) >=
        (spec.width + leaderSpec.width) / 2 + FOLLOW.roadGap;
    const closes = life.passing.closesUp(m, leader);
    if (pullsOut || closes) {
      targetGap = FOLLOW.minGap;
      headway = closes ? PASSING.headway : LANE.headway;
    } else {
      targetGap = Math.max(targetGap, life.passing.hangsBack(m, leader));
      if (life.urgentCount) targetGap = Math.max(targetGap, life.makeWay.hangsBack(m, leader));
      if (
        m.kind === 'vehicle' &&
        (life.scenes.held(leader) ||
          (m.lanePatience !== undefined && Math.abs(leader.v ?? leader.speed) < LANE.rolling * pm))
      )
        targetGap = Math.max(targetGap, FOLLOW.minGap + standOff(life, m, leader, table));
    }
    let clearing = false;
    // Admission reserves the physical gap; clear that box before seeking any extra room.
    if ((wetRoad || driver) && !pullsOut && (gap - targetGap) * pm < speeds[i]! * headway)
      for (const r of table.holds(m))
        if (r.inside && r.since !== undefined) {
          targetGap = FOLLOW.minGap;
          clearing = true;
          break;
        }
    let targetRoom = Math.max(0, gap - targetGap) * pm;
    // A standing driver moves off once the road ahead has visibly opened, so queues unfold.
    if (
      driver &&
      !clearing &&
      !closes &&
      targetRoom < moveOffRoom(m) * pm &&
      (m.v ?? m.speed) < DRIVER.standing * pm
    )
      targetRoom = 0;
    const target = Math.min(speeds[i]!, targetRoom / headway);
    const lead = life.inspected === leader ? 0 : (leader.v ?? leader.speed);
    // Comfortable braking cannot lower a target already below the lead speed.
    const behind =
      target <= Math.abs(lead)
        ? target
        : Math.min(
            target,
            // Whoever steers clear of it needn't brake as if it were to stay behind.
            closes || pullsOut
              ? approach(targetRoom, lead, kinematicsOf(m.vehicle).brake * pm)
              : stopTarget(life, m, targetRoom, lead),
          );
    speeds[i] = behind;
    if (closes || pullsOut) {
      // Nor at all if it is out from behind it in time.
      const out = life.steerOutLength(m, leader, futureOffset(i)),
        pace = pullOutPace(
          (m.v ?? m.speed) / pm,
          Math.max(0, lead) / pm,
          followGap(life, m, leader),
          out,
          behind / pm,
        );
      speeds[i] = Math.min(previous, pace * pm);
    }
    // Whoever goes back in before it drives off by itself: it only eases off for them.
    const now = m.v ?? m.speed;
    if (speeds[i] < now && lead >= now && life.passing.letsIn(m, leader))
      speeds[i] = Math.min(previous, Math.max(speeds[i], now - PASSING.ease * pm * dt));
    const braked = Math.min(real / dt, (m.v ?? 0) - FOLLOW.hard * pm * dt);
    caps[i] = Math.min(caps[i]!, Math.max(room / dt, braked));
    life.followLeaders[i] = j;
    if (speeds[i] + 1e-9 < previous) life.followTargets[i] = speeds[i]!;
  };
  const curbScenes = life.scenes.hasCurbScenes || movers.some((_, i) => varies(i));
  const overlaps = (i: number, j: number, lane = offsets[i]!) => {
    const a = movers[i]!,
      b = movers[j]!;
    if (life.zipper.leads(a, b)) return false;
    const behind = a.line === b.line ? life.passing.follows(a, b, lane, offsets[j]!) : undefined;
    if (behind !== undefined) return behind;
    const width =
      a.kind === 'vehicle' &&
      b.kind === 'vehicle' &&
      (a.chosenLane !== undefined ||
        b.chosenLane !== undefined ||
        a.maneuver ||
        b.maneuver ||
        a.lat !== undefined ||
        b.lat !== undefined)
        ? envelope(i).width + envelope(j).width
        : (VEHICLES[a.vehicle!].width + VEHICLES[b.vehicle!].width) / 2;
    return (
      Math.abs(lane - offsets[j]!) <
        width +
          tailSwing(life, b) +
          (a.kind === 'vehicle' && b.kind === 'vehicle' ? FOLLOW.roadGap : -FOLLOW.squeeze) ||
      (curbScenes &&
        !(
          life.urgentCount &&
          ((isUrgent(a) && life.emergencyYielders.get(b)?.source === a) ||
            (isUrgent(b) && life.emergencyYielders.get(a)?.source === b))
        ) &&
        mergingOverlap(life, i, j, lane, envelope, futureOffset, varies))
    );
  };
  for (const group of life.trafficGroups.values())
    for (let k = 0; k < group.length; k++) {
      const i = group[k]!,
        m = movers[i]!;
      // It is still the pace of its own that it was given above.
      const own = life.followTargets[i]!;
      const pace = tightTarget(life, m, life.curveTarget(m, own));
      const slow = life.humps?.target(m, pace) ?? pace;
      speeds[i] = Math.min(speeds[i]!, marketPace(life, m, life.holes?.target(m, slow) ?? slow));
      // Beside a queue, a rider waits short of a dead end while anyone is ahead of it: whoever
      // is at the front turns there, and neither could with the other alongside.
      const room = deadEndRoom(i);
      if (room < FILTER.clear * pm)
        for (let n = k + 1; n < group.length; n++) {
          if (besideOthers(life, movers[group[n]!]!)) continue;
          const brake = kinematicsOf(m.vehicle).brake * pm;
          speeds[i] = Math.min(speeds[i], approach(room, 0, brake));
          caps[i] = Math.min(caps[i]!, room / dt);
          break;
        }
      let found = false;
      for (let n = k + 1; n < group.length; n++) {
        const j = group[n]!;
        // In turn, those behind a rider that got there first leave it room to turn.
        if (!overlaps(i, j) && deadEndRoom(j) > pm) continue;
        limit(i, j, progress[j]! - progress[i]!);
        found = true;
        break;
      }
      if (!found) {
        const code = m.routing?.plan?.exit ?? m.next;
        if (code !== undefined && code >= 0) {
          const line = code >> 1,
            dir = code & 1 ? -1 : 1;
          const end = m.dir === 1 ? lastVertex(life, m.line) : life.first(m.line);
          const remaining = (m.dir * life.along[end]!) / pm - progress[i]!;
          const entry = (dir * life.directedExit(code, end).along) / pm;
          const lane = m.kind === 'vehicle' ? life.vehicleLane(m, line) : 0;
          for (const j of life.trafficGroups.get(line * 2 + (dir === 1 ? 1 : 0)) ?? []) {
            // An interior entry joins ahead of traffic on the through line's
            // preceding segment. That traffic competes for its junction grant;
            // it is not an outgoing leader with negative following room.
            if (j === i || progress[j]! < entry || !overlaps(i, j, lane)) continue;
            limit(i, j, remaining + progress[j]! - entry);
            break;
          }
          // Whoever turns off elsewhere there has its tail in the way for a little longer.
          if (m.kind === 'vehicle' && remaining < FOLLOW.footprint.near)
            for (const arm of life.roadVertices.get(life.endKey(end)) ?? []) {
              if (arm.code === code || arm.code >> 1 === m.line) continue;
              const start = ((arm.code & 1 ? -1 : 1) * life.along[arm.vertex]!) / pm;
              for (const j of life.trafficGroups.get(arm.code ^ 1) ?? []) {
                const out = progress[j]! - start;
                if (out < 0) continue;
                const apart = tailAhead(life, m, movers[j]!);
                if (apart !== undefined) limit(i, j, Math.min(remaining + out, apart));
                break;
              }
            }
        }
      }
      for (const { movement } of table.holds(m)) {
        if (!table.canEnter(m, movement.key)) capJunction(life, i, movement, dt);
      }
      life.zipper.limit(m, speeds, caps, i, dt);
    }
  return speeds;
}

/** How far `other`, who turns off ahead, is along the lane of `m` while its rear end is in it, m. */
function tailAhead(life: TileLife, m: Mover, other: Mover): number | undefined {
  const { length, width } = VEHICLES[other.vehicle!],
    at = life.pose(m, life.followingPose),
    ahead = life.pose(other, life.leaderPose);
  const along = ahead.hx * m.hx + ahead.hy * m.hy,
    across = Math.abs(ahead.hy * m.hx - ahead.hx * m.hy);
  const x = (ahead.x - at.x) / life.perMeter - (ahead.hx * length) / 2,
    y = (ahead.y - at.y) / life.perMeter - (ahead.hy * length) / 2;
  const rear = x * m.hx + y * m.hy - (across * width) / 2;
  if (rear <= 0 || along < 0.1) return;
  const side = (VEHICLES[m.vehicle!].width + along * width) / 2 + FOLLOW.roadGap;
  return Math.abs(y * m.hx - x * m.hy) < side ? rear + length / 2 : undefined;
}

export function terminalLimits(life: TileLife, speeds: Float64Array) {
  const pm = life.perMeter;
  const lookahead = (terminalLookaheadM ??= Math.max(
    ...VEHICLE_TYPES.map((type) =>
      terminalReach(TERMINAL.cruise, VEHICLES[type].length, kinematicsOf(type).brake),
    ),
  ));
  for (const group of life.trafficGroups.values())
    for (const i of group) {
      const m = life.movers[i]!;
      if (m.kind !== 'vehicle' || !m.vehicle) continue;
      const remaining =
        (m.dir === 1 ? life.along[lastVertex(life, m.line)]! / pm : 0) - life.progress[i]!;
      if (remaining <= lookahead || (m.v ?? m.speed) > TERMINAL.cruise * pm)
        speeds[i] = life.terminalTarget(m, speeds[i]!, remaining * pm);
    }
}

/** Walkers first, then vehicles, of each those who have waited longest: hardly anybody waits. */
function byTurn(movers: readonly Mover[]): number[] {
  const order: number[] = [];
  for (const walkers of [true, false]) {
    const from = order.length;
    for (let i = 0; i < movers.length; i++)
      if (isWalker(movers[i]!.kind) === walkers && (movers[i]!.waiting ?? 0) > 0) order.push(i);
    if (order.length - from > 1) {
      const waiting = order.splice(from);
      waiting.sort((a, b) => movers[b]!.waiting! - movers[a]!.waiting! || a - b);
      for (const i of waiting) order.push(i);
    }
    for (let i = 0; i < movers.length; i++)
      if (isWalker(movers[i]!.kind) === walkers && !((movers[i]!.waiting ?? 0) > 0)) order.push(i);
  }
  return order;
}

/** Already ordered actors need neither wrapper objects nor another stable sort. */
export function movementOrder(life: TileLife): number[] | undefined {
  const { movers } = life;
  let previousWalker = 1,
    previousWait = Infinity;
  for (const m of movers) {
    const walker = Number(isWalker(m.kind)),
      waiting = m.waiting ?? 0;
    if (walker > previousWalker || (walker === previousWalker && waiting > previousWait)) {
      return byTurn(movers);
    }
    previousWalker = walker;
    previousWait = waiting;
  }
}
