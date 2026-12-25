/** Who asks to cross a junction, and who may. */
import { DRIVE, FILTER, FOLLOW, JUNCTION, kinematicsOf, WAY_ROUND } from '../config';
import { EMERGENCY, isUrgent } from '../emergency';
import type { Flood } from '../flood';
import type { JunctionTraffic } from '../junction-traffic';
import { boxAhead, type JunctionRequest, type JunctionTable, type Movement } from '../junctions';
import { comesThrough } from '../make-way';
import { EMPTY_PEDESTRIANS, type PedestrianView } from '../pedestrians';
import { stripesFrom } from '../unlit-junctions';
import { VEHICLES } from '../vehicles';
import type { Mover } from './actors';
import { prepareChain } from './exit-chains';
import { forgetWay, hasExit, prepareTurn, replan } from './exits';
import { progressOf } from './filtering';
import { lastVertex } from './lines';
import type { TileLife } from './tile-life';

const compareJunctionRequests = (a: JunctionRequest, b: JunctionRequest) =>
  Number(b.inside) - Number(a.inside) ||
  (a.movement.boxAhead ?? a.movement.ahead) - (b.movement.boxAhead ?? b.movement.ahead);

/** `TileLife.prepareTraffic`. */
export function prepareTraffic(life: TileLife, active: (m: Mover) => boolean, flood?: Flood) {
  life.roundsLeft = WAY_ROUND.tries;
  const { movers, perMeter: pm } = life;
  life.comesUnder(flood);
  if (life.speeds.length < movers.length) {
    const size = Math.max(movers.length, 2 * life.speeds.length);
    life.speeds = new Float64Array(size);
    life.caps = new Float64Array(size);
    life.progress = new Float64Array(size);
    life.offsets = new Float64Array(size);
    life.followLeaders = new Int32Array(size);
    life.followTargets = new Float64Array(size);
  }
  for (const group of life.trafficGroups.values()) group.length = 0;
  life.roadRearReachM = 0;
  life.urgentCount = 0;
  life.emergencyYielders.clear();
  life.emergencyOffsets.clear();
  for (let i = 0; i < movers.length; i++) {
    const m = movers[i]!;
    if (!m.vehicle || !active(m)) continue;
    if (m.kind === 'vehicle') {
      // Include a possible burst/call start and residual accepted speed before later movers step.
      const velocity = Math.max(m.speed * DRIVE.rush.pace[1], m.v ?? m.speed) / pm;
      const spec = VEHICLES[m.vehicle];
      life.roadRearReachM = Math.max(
        life.roadRearReachM,
        FOLLOW.minGap +
          velocity ** 2 / (2 * kinematicsOf(m.vehicle).brake) +
          (spec.length + spec.width) / 2,
      );
    }
    if (comesThrough(m)) life.urgentCount++;
    if (life.wading || (life.detours && m.kind === 'vehicle')) replan(life, m);
    prepareTurn(life, m, i);
    prepareChain(life, m);
    if (life.junctionIndex.hasLinked) life.prepareSignalRoute(m);
    life.progress[i] = (m.dir * life.along[m.from]! + m.d) / pm;
    life.offsets[i] = life.offsetOf(m);
    const key = m.line * 2 + (m.dir === 1 ? 1 : 0);
    let group = life.trafficGroups.get(key);
    if (!group) {
      group = life.trafficGroupBuffers.get(key);
      if (!group) life.trafficGroupBuffers.set(key, (group = []));
      group.length = 0;
      life.trafficGroups.set(key, group);
    }
    group.push(i);
  }
  for (const [key, group] of life.trafficGroups) {
    if (group.length) group.sort((a, b) => life.progress[a]! - life.progress[b]! || a - b);
    else life.trafficGroups.delete(key);
  }
  if (life.urgentCount) {
    const mark = (source: Mover, index: number, behind: number) => {
      const m = movers[index]!;
      // Until the end of it is past, whoever pulled over stays there.
      const past = (VEHICLES[m.vehicle!].length + VEHICLES[source.vehicle!].length) / 2;
      if (m === source || isUrgent(m) || behind <= -past || behind > EMERGENCY.yieldAheadM) return;
      // Aside is where the street is narrow: everyone goes on in line, and gets the turn at once.
      if (life.narrows?.ahead(source) || life.narrows?.ahead(m)) return;
      if (life.staysInLine(source, m.line)) return;
      const old = life.emergencyYielders.get(m);
      if (old && old.behind <= behind) return;
      const bounds = life.roadShiftBounds(m),
        passing = life.roadShiftBounds(source),
        gap =
          (VEHICLES[m.vehicle!].width + VEHICLES[source.vehicle!].width) / 2 +
          FOLLOW.roadGap +
          FOLLOW.lateralPad +
          0.2;
      const offset = Math.max(passing[0], Math.min(passing[1], bounds[1] - gap));
      const feasible = bounds[1] - offset >= gap - 1e-8;
      life.emergencyYielders.set(m, { source, behind, feasible });
      life.emergencyOffsets.set(m, bounds[1]);
      if (feasible) life.emergencyOffsets.set(source, offset);
    };
    for (const group of life.trafficGroups.values())
      for (let k = 0; k < group.length; k++) {
        const i = group[k]!,
          source = movers[i]!;
        if (!comesThrough(source) || !life.makeWay.drives(source)) continue;
        for (let n = 0; n < group.length; n++)
          mark(source, group[n]!, life.progress[group[n]!]! - life.progress[i]!);
        const code = source.routing?.plan?.exit;
        if (code === undefined || code < 0) continue;
        const line = code >> 1,
          dir = code & 1 ? -1 : 1,
          end = source.dir === 1 ? lastVertex(life, source.line) : life.first(source.line),
          remaining = (source.dir * life.along[end]!) / pm - life.progress[i]!,
          entry = (dir * life.directedExit(code, end).along) / pm;
        for (const j of life.trafficGroups.get(line * 2 + (dir === 1 ? 1 : 0)) ?? [])
          if (life.progress[j]! >= entry) mark(source, j, remaining + life.progress[j]! - entry);
      }
  }
  life.makeWay.prepare();
  life.passing.prepare();
  if (life.urgentCount) life.makeWay.without(() => life.oncoming.prepare());
  else life.oncoming.prepare();
}

/** `TileLife.requestJunctions`. */
export function requestJunctions(
  life: TileLife,
  table: JunctionTable,
  active: (m: Mover) => boolean,
  clock: number,
  tileKey = '',
  traffic?: JunctionTraffic,
  pedestrians: PedestrianView = EMPTY_PEDESTRIANS,
) {
  if (!life.junctionIndex.junctions.length && table.empty) return;
  traffic ??= life.localJunctionTraffic;
  if (traffic === life.localJunctionTraffic) {
    traffic.begin(life);
    for (const m of life.movers) if (active(m)) traffic.add(life, m);
  }
  life.junctionTable = table;
  life.junctionTraffic = traffic;
  life.junctionPedestrians = pedestrians;
  life.junctionClock = clock;
  life.junctionTileKey = tileKey;
  for (let index = 0; index < life.movers.length; index++) {
    const m = life.movers[index]!;
    if (m.kind !== 'vehicle' || !m.vehicle || !active(m)) continue;
    life.junctionMover = m;
    life.junctionIndexInTile = index;
    const pm = life.perMeter,
      length = VEHICLES[m.vehicle].length * pm;
    const movements = life.junctionIndex.movements(
      m,
      Math.max(60 * pm, (m.v ?? m.speed) ** 2 / (2 * kinematicsOf(m.vehicle).brake * pm) + 20 * pm),
      life.junctionNext,
    );
    // Whoever doesn't know yet which way it goes there takes no turn: it would take that of
    // somebody who turns round.
    for (let i = movements.length - 1; i >= 0; i--)
      if (undecided(life, m, movements[i]!)) movements.splice(i, 1);
    life.signals.unlit?.nose(life, m, movements);
    if (m.maneuver?.corridor !== undefined) toTheFront(life, m, movements);
    const requests = life.junctionRequests;
    requests.length = 0;
    // Whoever stands well short of the next one takes no turn yet: nobody else could have it, and
    // it may itself be waiting for whoever wants that.
    life.junctionFar =
      (m.v ?? m.speed) < JUNCTION.standing * pm &&
      movements.every((p) => p.ahead > JUNCTION.near * pm) &&
      ![...table.holds(m)].some((r) => r.inside);
    for (const r of table.holds(m)) {
      const previous = r.movement,
        j = previous.junction;
      const past =
        (m.x - (previous.exit.x ?? j.x)) * previous.outHx +
        (m.y - (previous.exit.y ?? j.y)) * previous.outHy;
      const candidate = movements.find((p) => p.key === previous.key);
      const sameApproach =
        m.line === previous.line &&
        m.dir === previous.dir &&
        m.dir * (previous.stop - life.along[m.from]! - m.dir * m.d) > 0;
      if (
        !sameApproach &&
        (((r.inside || !candidate) && past > j.radius + length / 2) ||
          // The exit bends off right behind the box, or it left by another arm than expected.
          (r.inside && farFrom(life, m, previous)))
      ) {
        table.release(m, previous.key);
        continue;
      }
      if (r.carried && !r.inside && candidate) {
        r.carried = false;
        submitJunction(life, candidate, inJunction(life, candidate, r.since !== undefined));
      } else if (r.carried) {
        const availableRoom = traffic.room(m, previous, life);
        life.junctionRoom = availableRoom;
        const refreshed = table.refreshCarried(
          m,
          life.carriedReady,
          availableRoom,
          previous.key,
          traffic,
          life.junctionIndexInTile,
        );
        if (refreshed) requests.push(refreshed);
      } else if (r.inside) {
        previous.ahead = boxAhead(m, previous, pm);
        previous.boxAhead = previous.ahead;
        submitJunction(life, previous, true);
      } else if (candidate)
        submitJunction(life, candidate, inJunction(life, candidate, r.since !== undefined));
      else table.release(m, previous.key); // A committed route was abandoned, not rear-cleared.
      if (candidate) movements.splice(movements.indexOf(candidate), 1);
    }
    for (const movement of movements)
      submitJunction(life, movement, inJunction(life, movement, false));
    if (requests.length > 1) requests.sort(compareJunctionRequests);
    for (let i = 0; i < requests.length; i++)
      requests[i]!.precedingKey = requests[i - 1]?.movement.key;
  }
}

/**
 * A rider who comes past the queue at a red light stands past the line, before those who wait there,
 * and is still before the junction for that.
 */
function toTheFront(life: TileLife, m: Mover, movements: readonly Movement[]) {
  const next = movements.find(
    ({ line, entry }) => line === m.line && entry?.stopAlong !== undefined,
  );
  if (!next) return;
  const state = m.maneuver!,
    red = life.signals.redAhead(m, life.junctionClock);
  if (state.front === undefined && state.kind === 'filter' && next.ahead >= 0 && red) {
    const front = Math.min(FILTER.front, stripesFrom(life, next) + FILTER.onto);
    m.maneuver = { ...state, front: Math.max(0, front) };
  } else if (
    state.front &&
    !red &&
    next.ahead * kinematicsOf(m.vehicle).brake * life.perMeter > (m.v ?? m.speed) ** 2
  )
    // Too late for that: whoever turns in front of it needs the room.
    m.maneuver = { ...state, front: undefined };
  next.ahead += (m.maneuver!.front ?? 0) * life.perMeter;
}

/**
 * Whether this step's vehicle is in a junction's box: past its stop on a grant, or with its nose
 * in it. One that was put or turned round between the stop and the box still has to wait there.
 */
function inJunction(life: TileLife, movement: Movement, granted: boolean): boolean {
  const m = life.junctionMover,
    past = -JUNCTION.insideToleranceM * life.perMeter;
  return (
    movement.line === m.line &&
    movement.ahead < past &&
    (granted || boxRoom(life, m, movement) < past)
  );
}

/** Whether a vehicle is clear of a junction it was in, whichever way it went. */
function farFrom(life: TileLife, m: Mover, { junction: j, entry, inHx, inHy }: Movement): boolean {
  const reach = Math.SQRT2 * j.radius + (VEHICLES[m.vehicle!].length * life.perMeter) / 2;
  // One from another tile may still be on its way from the stop to the box.
  if (
    m.hx * inHx + m.hy * inHy > 0 &&
    (m.x - (entry?.x ?? j.x)) * inHx + (m.y - (entry?.y ?? j.y)) * inHy < 0
  )
    return false;
  let x0 = j.x,
    x1 = j.x,
    y0 = j.y,
    y1 = j.y;
  for (const { x = j.x, y = j.y } of j.arms) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return m.x < x0 - reach || m.x > x1 + reach || m.y < y0 - reach || m.y > y1 + reach;
}

/** From a vehicle's nose to the box of a junction on its own line, or to its painted stop. */
export function boxRoom(
  life: TileLife,
  m: Mover,
  { ahead, entry, stop, junction }: Movement,
): number {
  if (entry?.stopAlong !== undefined) return ahead;
  return (
    m.dir * (stop - life.along[m.from]!) -
    m.d -
    junction.radius -
    (VEHICLES[m.vehicle!].length * life.perMeter) / 2
  );
}

export function junctionAllowed(
  life: TileLife,
  movement: Movement,
  availableRoom?: number,
): boolean {
  const m = life.junctionMover;
  life.junctionShut = false;
  life.junctionCrossings.holdAhead(movement, junctionControlled(life, movement));
  life.junctionRoom = availableRoom ?? life.junctionTraffic.room(m, movement, life);
  // Without lights they take turns, however long that takes them to dare.
  if (
    life.signals.junctionOut(movement) &&
    !isUrgent(m) &&
    life.signals.unlit!.waits(
      life,
      m,
      movement,
      life.junctionTraffic.atLine(m, movement, life, life.junctionTable),
      life.junctionClock,
    )
  )
    return false;
  if (cutsAcross(life, m, movement)) return false;
  if (life.urgentCount && life.makeWay.waits(m, movement, life.junctionTable)) return false;
  if (
    life.junctionRoom < VEHICLES[m.vehicle!].length + JUNCTION.gap ||
    life.narrows?.entryBlocked(m, movement.exit, movement.junction.radius)
  ) {
    life.junctionShut = true;
    return false;
  }
  const allowed =
    !life.railCrossings.entryBlocked(
      m,
      movement.exit,
      movement.junction.radius,
      Math.max(0, movement.ahead),
    ) &&
    (life.signals.allows(
      m,
      movement.entry?.x ?? movement.junction.x,
      movement.entry?.y ?? movement.junction.y,
      life.junctionClock,
      Math.max(0, movement.ahead),
      movement,
    ) ||
      (isUrgent(m) &&
        (((movement.ahead <= 0.5 * life.perMeter || life.signals.atStoppingLine(m, movement)) &&
          (m.v ?? m.speed) <= EMERGENCY.creepMps * life.perMeter) ||
          [...life.junctionTable.holds(m)].some(
            (r) => r.movement.key === movement.key && r.authorizedOutside && r.since !== undefined,
          )))) &&
    life.junctionClear(movement, life.junctionPedestrians, m);
  if (!allowed) return false;
  // Last, as whoever could go but for this gets its turn from the ones out there.
  life.junctionShut = life.oncoming.entryBlocked(m, movement, heldBefore(life, m, movement));
  if (life.junctionShut) return false;
  // Whoever lets somebody out of its own street first leaves the junction to that one.
  const { ahead, junction } = movement;
  return !life.oncoming.holdsBefore(m, (ahead + junction.radius) / life.perMeter);
}

/**
 * Whether a rider and somebody of the queue are beside each other at a junction where one of them
 * turns. Whoever has its nose ahead goes first, unless it can't.
 */
function cutsAcross(life: TileLife, m: Mover, movement: Movement): boolean {
  const group = life.trafficGroups.get(m.line * 2 + (m.dir === 1 ? 1 : 0));
  if (!group || movement.line !== m.line || !m.vehicle) return false;
  const rides = m.maneuver?.corridor !== undefined,
    half = VEHICLES[m.vehicle].length / 2,
    progress = progressOf(life, m);
  /** How far to the right it goes: 0 is straight on. */
  const turnOf = ({ inHx, inHy, outHx, outHy }: Movement) => {
    const right = inHx * outHy - inHy * outHx;
    return Math.abs(right) < Math.SQRT1_2 && inHx * outHx + inHy * outHy > 0 ? 0 : right;
  };
  for (const index of group) {
    const peer = life.movers[index]!;
    if (peer === m || !peer.vehicle) continue;
    const pair = peer.maneuver?.corridor !== undefined;
    if (!rides && !pair) continue;
    const apart = progressOf(life, peer) - progress,
      reach = VEHICLES[peer.vehicle].length / 2,
      abreast = rides && pair;
    // Its nose is behind, so it lets this one go. Between two riders the one who turns waits.
    if (apart > half + reach + (abreast ? 0 : FILTER.gone)) continue;
    if (
      abreast
        ? apart < -half - reach
        : apart + reach - half < 0 || (apart + reach === half && rides)
    )
      continue;
    const hold = [...life.junctionTable.holds(peer)].find(
      ({ movement: p }) => p.junction === movement.junction,
    );
    // Whoever has its turn and still stands there finds no way past this one, who goes first then.
    if (
      !hold ||
      (hold.since !== undefined &&
        life.junctionClock - hold.since > FILTER.stuck &&
        (peer.v ?? peer.speed) < JUNCTION.standing * life.perMeter)
    )
      continue;
    const mine = turnOf(movement),
      other = turnOf(hold.movement);
    // The tail of whoever turns swings out to the other side too.
    if (!mine && !other) continue;
    if (
      !abreast ||
      (mine && (!other || mine < other || (mine === other && index < life.junctionIndexInTile)))
    )
      return true;
  }
  return false;
}

/** Whether a movement leads back where it came from only as nobody has chosen its way out yet. */
function undecided(life: TileLife, m: Mover, { exit, entry, line, dir }: Movement): boolean {
  if (exit !== entry) return false;
  const route = m.junctionRoute?.exits,
    at = route?.indexOf(line * 2 + (dir === 1 ? 0 : 1)) ?? -1;
  // Within linked junctions the way that it has chosen may lead on over a piece that is no exit.
  if (
    at >= 0
      ? at + 1 < route!.length
      : line === m.line && (m.routing?.plan ?? m.next ?? route?.[0]) !== undefined
  )
    return false;
  const end = dir === 1 ? lastVertex(life, line) : life.first(line);
  return hasExit(life, { kind: 'vehicle', line, dir }, end);
}

/** Whether a vehicle stands at an earlier junction, as it can't stop between that one and this. */
function heldBefore(life: TileLife, m: Mover, { line, dir }: Movement): boolean {
  return (
    !!m.junctionRoute?.exits.includes(line * 2 + (dir === 1 ? 0 : 1)) &&
    life.junctionRequests.some(({ atLine, inside }) => atLine && !inside)
  );
}

function submitJunction(life: TileLife, movement: Movement, inside: boolean): void {
  const m = life.junctionMover;
  const ready = (inside || !life.junctionFar) && junctionAllowed(life, movement);
  const request: JunctionRequest = {
    m,
    life: life,
    tileKey: life.junctionTileKey,
    index: life.junctionIndexInTile,
    movement,
    ready,
    inside,
    // Beside a queue a siren is at the line as well.
    atLine:
      (isUrgent(m) && movement.ahead <= JUNCTION.atLine * life.perMeter) ||
      life.junctionTraffic.atLine(m, movement, life, life.junctionTable),
    room: life.junctionRoom,
    traffic: life.junctionTraffic,
  };
  life.junctionRequests.push(request);
  life.junctionTable.request(request);
  if (
    life.junctionShut &&
    !inside &&
    Math.abs(m.v ?? m.speed) < JUNCTION.standing * life.perMeter &&
    (request.atLine || heldBefore(life, m, movement)) &&
    life.secondThoughts.shut(m, movement)
  )
    forgetWay(life, m);
}

export function junctionControlled(life: TileLife, movement: Movement): boolean {
  return life.junctionCrossings.controlled(movement);
}
