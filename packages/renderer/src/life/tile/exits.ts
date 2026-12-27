/** Which way somebody goes on at the end of a line. */
import { EXTENT, tileToLngLat } from '../../raster/tile-space';
import {
  DEFAULT_ROAD_WIDTH_M,
  FILLET,
  frontClearance,
  isWalker,
  JUNCTION,
  kinematicsOf,
  LANE,
  TRAIN,
  usableLines,
  WAY_ROUND,
} from '../config';
import type { LifeLine } from '../geometry';
import { laneIndex } from '../lane-choice';
import { steerLength, steerLimits } from '../lane-steer';
import { homeward, markTurn } from '../pet-habits';
import { hashString } from '../random';
import {
  hasTurnSignals,
  TURN_SIGNAL,
  turnSide,
  type VehicleRouting,
  type VehicleTurnPlan,
} from '../turn-signals';
import { VEHICLES } from '../vehicles';
import { onCall } from '../wade';
import { exitWeight } from '../walking';
import { between, LONGEST_ROAD_VEHICLE_M, type Mover } from './actors';
import { takeLane } from './carriageway';
import { drawExit } from './drift';
import { lastVertex, segment } from './lines';
import { pointerExit } from './pets';
import { roundCorner } from './recovery';
import type { TileLife } from './tile-life';
import { leading } from './way-round';

/** Room before a one-way endpoint with no legal continuation, including the front bumper. */
export function oneWayEndRoom(life: TileLife, m: Mover, junctions = true): number | undefined {
  if (m.kind !== 'vehicle' || !life.geo.oneway?.[m.line]) return;
  return endpointRoom(life, m, undefined, junctions);
}

export function endpointRoom(
  life: TileLife,
  m: Mover,
  remaining?: number,
  junctions = true,
): number | undefined {
  if (crossesSeamLine(life, m)) return;
  const end = m.dir === 1 ? lastVertex(life, m.line) : life.first(m.line);
  if (junctions ? hasExit(life, m, end) : populationContinuation(life, m, end) !== undefined)
    return;
  const length = m.vehicle ? VEHICLES[m.vehicle].length : 0;
  const distance = remaining ?? m.dir * (life.along[end]! - life.along[m.from]!) - m.d;
  return Math.max(0, distance - frontClearance(length) * life.perMeter);
}

/** Whether one goes along beside the others: past a queue, or not in the lane by the curb. */
export function besideOthers(life: TileLife, m: Mover): boolean {
  if (m.kind !== 'vehicle' || !m.vehicle) return false;
  if (m.maneuver) return m.maneuver.corridor !== undefined;
  if (VEHICLES[m.vehicle].curb) return false;
  const { count } = life.directionalLanes(m.line);
  return count > 1 && laneIndex(m.chosenLane ?? m.lane, count) < count - 1;
}

/**
 * How far a rider beside a queue may go, tile units, before it is in the way of a vehicle
 * turning round at a dead end; no limit for anyone else, or where the road goes on.
 */
export function roomToDeadEnd(life: TileLife, m: Mover): number {
  if (!besideOthers(life, m)) return Infinity;
  const room = endpointRoom(life, m);
  return room === undefined
    ? Infinity
    : Math.max(0, room - (LONGEST_ROAD_VEHICLE_M / 2) * life.perMeter);
}

/** A legal continuation on the original population line, without changing a cursor or RNG. */
function populationContinuation(life: TileLife, m: Mover, end: number): number | undefined {
  const group = life.geo.spawnGroups?.[m.line];
  const line = m.line + m.dir;
  if (group === undefined || life.geo.spawnGroups?.[line] !== group) return;
  const vertex = m.dir === 1 ? life.first(line) : lastVertex(life, line);
  if (life.endKey(end) !== life.endKey(vertex)) return;
  const code = line * 2 + (m.dir === 1 ? 0 : 1);
  if (life.exitOptions(m, end).includes(code)) return code;
}

/** Initial settlement follows the original line without choosing a random junction exit. */
function continuePopulation(life: TileLife, m: Mover): boolean {
  const code = populationContinuation(life, m, m.from);
  if (code === undefined) return false;
  const line = code >> 1;
  const vertex = code & 1 ? lastVertex(life, line) : life.first(line);
  m.line = line;
  m.from = vertex;
  m.next = undefined;
  if (m.routing) m.routing = { ...m.routing, plan: undefined };
  return true;
}

/** An accepted boundary belongs to its actual routing piece, rather than earlier junctions. */
function crossesSeamLine(life: TileLife, m: Mover): boolean {
  const seam = life.seamLimits?.get(m);
  return (
    !!seam?.crossing &&
    (!seam.boundary || (seam.boundary.line === m.line && seam.boundary.dir === m.dir))
  );
}

/** `TileLife.advance`. */
export function advance(
  life: TileLife,
  m: Mover,
  distance: number,
  junctions = true,
  enteredExits?: Map<number, number>,
) {
  const { coords } = life.geo;
  let left = distance;
  let moved = 0;
  // Bounded, so zero-length segments can't loop forever.
  for (let guard = 0; guard < 256 && left > 0; guard++) {
    // Also protects initial placement, oversized steps, and collision retries. Re-evaluate
    // after each junction in case this step enters a one-way line ending at a dead end.
    const room =
      m.kind === 'vehicle' && life.geo.oneway?.[m.line]
        ? oneWayEndRoom(life, m, junctions)
        : undefined;
    if (room !== undefined) left = Math.min(left, room);
    if (left <= 0) break;
    const to = m.from + m.dir;
    const length = segment(life, m.from, to);
    if (junctions && life.crossingWaits.records.length && isWalker(m.kind) && length > 0) {
      const hx = (coords[to * 2]! - coords[m.from * 2]!) / length;
      const hy = (coords[to * 2 + 1]! - coords[m.from * 2 + 1]!) / length;
      const cursor = life.crossingCursor;
      cursor.x = coords[m.from * 2]! + hx * m.d;
      cursor.y = coords[m.from * 2 + 1]! + hy * m.d;
      cursor.hx = hx;
      cursor.hy = hy;
      life.crossingTarget.x = coords[to * 2]!;
      life.crossingTarget.y = coords[to * 2 + 1]!;
      const cap = life.crossingWaits.limit(
        m,
        life.crossingTarget,
        Math.min(left, length - m.d),
        life.crossingClock,
        life.crossingMinimum,
        cursor,
      );
      if (cap < Math.min(left, length - m.d)) left = cap;
    }
    const traveled = Math.min(left, Math.max(0, length - m.d));
    moved += traveled;
    if (m.routing?.signal && traveled > 0) {
      const remaining = m.routing.signal.remaining - traveled / life.perMeter;
      m.routing = {
        ...m.routing,
        signal: remaining > 0 ? { ...m.routing.signal, remaining } : undefined,
      };
    }
    if (m.d + left < length) {
      m.d += left;
      break;
    }
    const walking = isWalker(m.kind);
    const past = walking ? Math.max(0, m.d - length) : 0;
    left -= walking ? traveled : length - m.d;
    if (walking && length > 0) {
      m.hx = (coords[to * 2]! - coords[m.from * 2]!) / length;
      m.hy = (coords[to * 2 + 1]! - coords[m.from * 2 + 1]!) / length;
    }
    m.d = 0;
    m.from = to;
    const wasLine = m.line,
      wasDir = m.dir;
    const atEnd = m.dir === 1 ? to === lastVertex(life, m.line) : to === life.first(m.line);
    if (atEnd) {
      // The clipped line end is a geographic seam, not a route choice.
      if (crossesSeamLine(life, m)) {
        m.from -= m.dir;
        m.d = length + past;
        break;
      }
      if (junctions) {
        life.turn(m);
        if (enteredExits && m.kind === 'vehicle') prepareTurn(life, m, undefined, enteredExits);
      } else if (!continuePopulation(life, m)) {
        if (m.kind === 'vehicle' && life.geo.oneway?.[m.line]) {
          m.from -= m.dir;
          m.d = length;
          break;
        }
        m.dir = m.dir === 1 ? -1 : 1;
      }
      // A train at the end of the track stops there (`step` turns it round).
      if (m.train?.reverse || m.train?.edge) break;
    }
    if (walking && junctions)
      roundCorner(life, m, past, m.line === wasLine && m.dir !== wasDir, left);
  }
  const to = m.from + m.dir;
  const length = segment(life, m.from, to);
  const ax = coords[m.from * 2]!;
  const ay = coords[m.from * 2 + 1]!;
  if (length > 0) {
    m.hx = (coords[to * 2]! - ax) / length;
    m.hy = (coords[to * 2 + 1]! - ay) / length;
  }
  m.x = ax + m.hx * m.d;
  m.y = ay + m.hy * m.d;
  return moved;
}

/**
 * The exits a vehicle chooses from: a long one leaves dead ends alone, a light one deep water, and
 * many a one a street that is blocked.
 */
function openExits(
  life: TileLife,
  m: Mover,
  vertex: number,
  options: readonly number[] = life.exitOptions(m, vertex),
): readonly number[] {
  const through =
    options.length > 1
      ? options.filter((code) => !life.deadEnds.traps(m.vehicle!, code) && !life.kept?.has(code))
      : options;
  const some = life.secondThoughts.open(m, through.length ? through : options);
  const dry = life.wading?.open(m, some, vertex) ?? some;
  const clear = life.detours?.open(m, dry) ?? dry;
  // Last, or its own street would be the only one left for it, whatever goes on there.
  return life.pedicabs?.open(m, clear) ?? clear;
}

/** A street that has filled up since a light vehicle chose it, with water or with a queue, is no longer its choice. */
export function replan(life: TileLife, m: Mover) {
  const exit = m.routing?.plan?.exit ?? m.next;
  if (exit === undefined || exit < 0 || m.junctionRoute?.key || onCall(m)) return;
  const vertex = m.dir === 1 ? lastVertex(life, m.line) : life.first(m.line);
  if (life.junctionTable?.granted(m)) return;
  const options = life.exitOptions(m, vertex);
  if (!life.wading?.shut(m, exit, vertex) && !life.detours?.shut(m, exit, options)) return;
  if (openExits(life, m, vertex, options).includes(exit)) return;
  forgetWay(life, m);
}

/** Has a vehicle choose anew where it goes at the end of its street. */
export function forgetWay(life: TileLife, m: Mover) {
  m.next = undefined;
  m.junctionRoute = undefined;
  if (m.routing?.plan)
    m.routing = { ...m.routing, plan: undefined, signal: undefined, indicating: false };
}

/** Owned routing arrays and scratch-only previews use the same future-cursor policy. */
export function writeExitOptions(
  life: TileLife,
  kind: Mover['kind'],
  line: number,
  dir: 1 | -1,
  vertex: number,
  out: number[],
): void {
  out.length = 0;
  const arrived = line * 2 + (dir === 1 ? 1 : 0);
  if (kind === 'vehicle') {
    for (const arm of life.roadVertices.get(life.endKey(vertex)) ?? [])
      if (legalExit(life, kind, arm.code, arrived)) out.push(arm.code);
  } else
    for (const code of life.ends.get(life.endKey(vertex)) ?? [])
      if (legalExit(life, kind, code, arrived)) out.push(code);
  if (kind !== 'vehicle' || out.length < 2) return;
  // A vehicle doesn't double back sharper than a corner can curve (`FILLET.maxAngle`), which
  // would spin it on the spot, unless that is the only way on.
  const headings = life.exitHeading;
  writeEndHeading(life, arrived, headings, 0, vertex);
  const limit = Math.cos((FILLET.maxAngle * Math.PI) / 180);
  let turnable = 0;
  for (const code of out) {
    writeEndHeading(life, code, headings, 2, vertex);
    if (-headings[0]! * headings[2]! - headings[1]! * headings[3]! >= limit) out[turnable++] = code;
  }
  if (turnable) out.length = turnable;
}

function legalExit(life: TileLife, kind: Mover['kind'], code: number, arrived: number): boolean {
  return (
    code !== arrived &&
    usableLines[kind].includes(life.geo.kinds[code >> 1]! as LifeLine) &&
    !(
      kind === 'vehicle' &&
      life.geo.oneway?.[code >> 1] &&
      life.geo.oneway[code >> 1] !== (code & 1 ? -1 : 1)
    )
  );
}

function vehicleExitDraw(life: TileLife, m: Mover, vertex: number): number {
  const arrived = m.line * 2 + (m.dir === 1 ? 1 : 0);
  const legacy = life.ends.get(life.endKey(vertex)) ?? [];
  if (legacy.some((code) => legalExit(life, m.kind, code, arrived))) return life.routeRng();
  return hashString(`${life.routingSeed}/${m.rank}/${m.line}/${m.dir}`) / 0x1_0000_0000;
}

export function hasExit(
  life: TileLife,
  m: Pick<Mover, 'kind' | 'line' | 'dir'>,
  vertex: number,
): boolean {
  const arrived = m.line * 2 + (m.dir === 1 ? 1 : 0);
  if (m.kind === 'vehicle') {
    for (const arm of life.roadVertices.get(life.endKey(vertex)) ?? [])
      if (legalExit(life, m.kind, arm.code, arrived)) return true;
  } else
    for (const code of life.ends.get(life.endKey(vertex)) ?? [])
      if (legalExit(life, m.kind, code, arrived)) return true;

  return false;
}

/** Vertex-only callers share the directed reference without allocating a plan. */
export function directedVertex(life: TileLife, code: number, shared?: number): number {
  if (shared !== undefined) {
    const arms = life.roadVertices.get(life.endKey(shared));
    if (arms) for (const arm of arms) if (arm.code === code) return arm.vertex;
  }
  return code & 1 ? lastVertex(life, code >> 1) : life.first(code >> 1);
}

export function newRouting(life: TileLife, index: number): VehicleRouting {
  return { seed: hashString(`${life.routingSeed}/turns/${index}`), turns: 0 };
}

export function writeEndHeading(
  life: TileLife,
  code: number,
  result: number[] | Float64Array,
  offset = 0,
  shared?: number,
): void {
  const line = code >> 1;
  const dir = (code & 1) === 0 ? 1 : -1;
  const end = directedVertex(life, code, shared);
  const opposite = dir === 1 ? lastVertex(life, line) : life.first(line);
  for (let v = end + dir; dir === 1 ? v <= opposite : v >= opposite; v += dir) {
    const dx = life.geo.coords[v * 2]! - life.geo.coords[end * 2]!;
    const dy = life.geo.coords[v * 2 + 1]! - life.geo.coords[end * 2 + 1]!;
    const length = Math.hypot(dx, dy);
    if (length > 0) {
      result[offset] = dx / length;
      result[offset + 1] = dy / length;
      return;
    }
  }
  result[offset] = result[offset + 1] = 0;
}

export function plannedExit(
  life: TileLife,
  m: Mover,
  vertex: number,
  options: readonly number[],
  /** Where it means to go, whichever lane it is in. */
  intended = false,
): VehicleTurnPlan | undefined {
  if (!options.length || !m.routing) return;
  const pick = hashString(`${m.routing.seed}/${m.routing.turns}/${life.endKey(vertex)}`);
  const routed =
    m.emergency?.target &&
    life.emergencyRouter?.scoreExits(
      tileToLngLat(life.tile, {
        x: life.geo.coords[vertex * 2]!,
        y: life.geo.coords[vertex * 2 + 1]!,
      }),
      options,
      (code) => life.endHeading(code, vertex),
      m.emergency.target,
    );
  const { route, turns } = m.routing,
    called = route?.exits[turns - route.from],
    open = openExits(life, m, vertex, options);
  const arrived = m.line * 2 + (m.dir === 1 ? 1 : 0);
  const back = life.endHeading(arrived, vertex);
  const reserved = m.junctionRoute?.exits[0],
    committed = reserved !== undefined && options.includes(reserved);
  const { count, width } = life.directionalLanes(m.line);
  const choose = (from: readonly number[]) => {
    const exit = drawExit(life, m, vertex, from, pick / 0x1_0000_0000);
    if (count < 2 || from.length < 2 || intended) return exit;
    const lane = laneIndex(m.chosenLane ?? m.lane, count);
    const crosses = (code: number) => {
      const side = turnSide([-back[0], -back[1]], life.endHeading(code, vertex));
      return side === 'left' ? lane : side === 'right' ? count - 1 - lane : 0;
    };
    // Whoever has no road left to get into the lane for its turn goes on straight, or the way it
    // can.
    const left = (m.dir * (life.along[vertex]! - life.along[m.from]!) - m.d) / life.perMeter;
    const limits = steerLimits(m.vehicle, m.speed / life.perMeter);
    return left - LANE.clear < crosses(exit) * steerLength(width, 0, limits)
      ? from.reduce((best, code) => (crosses(code) < crosses(best) ? code : best), exit)
      : exit;
  };
  const exit = committed
    ? reserved
    : routed
      ? routed.option
      : called !== undefined && options.includes(called)
        ? called
        : leading(life, m, open, choose);
  const outward = [arrived, ...options].map((code) => life.endHeading(code, vertex));
  const arms = new Set(
    outward
      .filter(([x, y]) => x !== 0 || y !== 0)
      .map(([x, y]) => Math.round((Math.atan2(y, x) + Math.PI) / (Math.PI / 16)) % 32),
  );
  const radius = Math.max(
    ...[arrived, ...options].map(
      (code) => (life.geo.widths[code >> 1] || DEFAULT_ROAD_WIDTH_M) / 2,
    ),
  );
  return {
    line: m.line,
    dir: m.dir,
    vertex,
    exit,
    target: life.directedExit(exit, vertex),
    radius,
    side:
      arms.size >= 3 ? turnSide([-back[0], -back[1]], life.endHeading(exit, vertex)) : undefined,
  };
}

/** Plan before speed restrictions, so waiting traffic keeps its original intention. */
export function prepareTurn(
  life: TileLife,
  m: Mover,
  index?: number,
  enteredExits?: Map<number, number>,
) {
  if (!m.vehicle) return;
  if (!life.curvable[m.line]) {
    if (hasTurnSignals(m.vehicle) && index !== undefined) m.routing ??= newRouting(life, index);
    return;
  }
  const vertex = m.dir === 1 ? lastVertex(life, m.line) : life.first(m.line);
  const progress = life.along[m.from]! + m.dir * m.d;
  const remaining = m.dir * (life.along[vertex]! - progress);
  const brake = kinematicsOf(m.vehicle).brake * life.perMeter;
  const reach = Math.max(
    FILLET.lookaheadM * life.perMeter,
    (m.v ?? m.speed) ** 2 / (2 * brake) + FILLET.maxM * life.perMeter,
  );
  if (!hasTurnSignals(m.vehicle)) {
    if (remaining <= reach && m.next === undefined) {
      const options = openExits(life, m, vertex);
      const key = m.line * 2 + (m.dir === 1 ? 1 : 0);
      const drawn = () => {
        const share = vehicleExitDraw(life, m, vertex);
        return leading(life, m, options, (from) => drawExit(life, m, vertex, from, share));
      };
      m.next = enteredExits?.get(key) ?? (options.length ? drawn() : -1);
      enteredExits?.set(key, m.next);
    }
    return;
  }
  if (!m.routing) {
    if (index === undefined) return;
    m.routing = newRouting(life, index);
  }
  const plan = m.routing.plan;
  if (plan && (plan.line !== m.line || plan.dir !== m.dir))
    m.routing = { ...m.routing, plan: undefined, signal: undefined, indicating: false };
  const lead = Math.max(TURN_SIGNAL.leadMeters * life.perMeter, TURN_SIGNAL.leadSeconds * m.speed);
  if (
    !m.routing.plan &&
    remaining <= Math.max(reach, lead) &&
    // Whoever is not at the corner yet waits until the ones before it have tried theirs.
    (life.roundsLeft > 0 || index === undefined || remaining <= WAY_ROUND.before * life.perMeter)
  )
    m.routing = { ...m.routing, plan: plannedExit(life, m, vertex, life.exitOptions(m, vertex)) };
  if (remaining <= lead && !m.routing.indicating) m.routing = { ...m.routing, indicating: true };
}

/** `TileLife.prepareSignalRoute`. */
export function prepareSignalRoute(life: TileLife, m: Mover) {
  if (!life.junctionIndex.hasLinked || m.kind !== 'vehicle' || m.junctionRoute?.key) return;
  const movement = life.junctionIndex.movement(m, JUNCTION.linkedLookaheadM * life.perMeter);
  if (!movement?.junction.linked || movement.ahead < 0) return;
  const end = m.dir === 1 ? lastVertex(life, m.line) : life.first(m.line);
  const options = life.exitOptions(m, end);
  if (hasTurnSignals(m.vehicle) && m.routing && !m.routing.plan)
    m.routing = { ...m.routing, plan: plannedExit(life, m, end, options) };
  let code = m.routing?.plan?.exit ?? m.next;
  if (code === undefined && options.length) {
    const open = openExits(life, m, end, options);
    code =
      open[
        Math.floor(
          (hashString(`${life.routingSeed}/${m.rank}/${m.line}/${m.dir}`) / 0x1_0000_0000) *
            open.length,
        )
      ];
    m.next = code;
  }
  if (code === undefined || code < 0) return;
  const exits: number[] = [];
  const future = { ...m };
  for (let step = 0; step < 16; step++) {
    if (exits.includes(code)) return; // Do not reserve a route trapped inside the zone.
    exits.push(code);
    const line: number = code >> 1,
      dir: 1 | -1 = code & 1 ? -1 : 1;
    if (
      movement.junction.arms.some((a) => a.line === line && a.out === dir && a.outbound !== false)
    ) {
      m.junctionRoute = { key: movement.key, exits };
      return;
    }
    future.line = line;
    future.dir = dir;
    const vertex: number = dir === 1 ? lastVertex(life, line) : life.first(line);
    future.from = vertex;
    if (future.routing) future.routing = { ...future.routing, turns: future.routing.turns + 1 };
    const next = life.exitOptions(future, vertex);
    if (!next.length) return;
    code =
      plannedExit(life, future, vertex, next)?.exit ??
      next[
        Math.floor(
          (hashString(`${life.routingSeed}/${future.rank}/${line}/${dir}`) / 0x1_0000_0000) *
            next.length,
        )
      ]!;
  }
}

/** `TileLife.turn`. */
export function turn(life: TileLife, m: Mover) {
  const vertex = m.from;
  if (m.vehicle) m.came = m.line * 2 + (m.dir === 1 ? 1 : 0);
  const options = life.exitOptions(m, m.from);
  if (!options.length && m.kind === 'vehicle' && life.geo.oneway?.[m.line]) {
    // Defensive terminal clamp: keep a valid incoming cursor, never point against flow.
    // Normal movement brakes before this endpoint through oneWayEndRoom.
    m.from -= m.dir;
    m.d = segment(life, m.from, m.from + m.dir);
    m.next = undefined;
    return;
  }
  const motor = m.kind === 'vehicle' && hasTurnSignals(m.vehicle);
  const planned = m.routing?.plan;
  const plan = motor
    ? planned &&
      planned.line === m.line &&
      planned.dir === m.dir &&
      planned.vertex === m.from &&
      options.includes(planned.exit)
      ? planned
      : plannedExit(life, m, m.from, options)
    : undefined;
  if (motor && m.routing)
    m.routing = {
      ...m.routing,
      turns: m.routing.turns + 1,
      plan: undefined,
      indicating: false,
      signal: plan?.side
        ? {
            side: plan.side,
            remaining: plan.radius + VEHICLES[m.vehicle!].length / 2 + TURN_SIGNAL.gap,
          }
        : undefined,
    };
  if (options.length === 0) {
    m.next = undefined;
    life.beginTurn(m);
    if (m.home) markTurn(m);
    m.dir = m.dir === 1 ? -1 : 1;
    if (m.train) {
      // A real end of the track: it waits, then heads back. Past the tile's edge, the track
      // only ends where the tile's copy of it was cut: it runs on in the next tile.
      const { coords } = life.geo;
      const x = coords[m.from * 2]!;
      const y = coords[m.from * 2 + 1]!;
      if (x >= 0 && x < EXTENT && y >= 0 && y < EXTENT) {
        m.train.reverse = true;
        m.pause = between(life.rng, TRAIN.dwell);
      } else {
        m.train.edge = true;
      }
    }
    return;
  }
  const drawn = () => {
    const open = openExits(life, m, vertex, options);
    return drawExit(life, m, vertex, open, vehicleExitDraw(life, m, vertex));
  };
  const code =
    committedExit(
      life,
      options,
      m.junctionRoute?.exits[0],
      plan?.exit,
      m.vehicle ? m.next : undefined,
    ) ??
    pointerExit(life, m, options, vertex) ??
    (m.train
      ? straightest(life, m, options)
      : m.vehicle
        ? drawn()
        : walkerExit(
            life,
            m,
            options,
            vertex,
            m.kind === 'cat'
              ? life.catRng()
              : m.kind === 'dog'
                ? life.dogRng()
                : m.kind === 'person'
                  ? life.walkerRng()
                  : life.rng(),
          ));
  m.next = undefined;
  if (m.junctionRoute)
    m.junctionRoute =
      m.junctionRoute.exits.length > 1
        ? { ...m.junctionRoute, exits: m.junctionRoute.exits.slice(1) }
        : undefined;
  const target = life.directedExit(code, vertex);
  m.entered = m.vehicle && life.arrival(m, m.line, m.dir, code).entered;
  if (m.kind === 'vehicle') takeLane(life, m, target.line);
  m.line = target.line;
  m.from = target.vertex;
  m.dir = target.dir;
}

/** Reservations, valid plans and remembered exits share the same legal priority. */
export function committedExit(
  life: TileLife,
  options: readonly number[],
  reserved: number | undefined,
  planned: number | undefined,
  remembered: number | undefined,
): number | undefined {
  if (reserved !== undefined && options.includes(reserved)) return reserved;
  if (planned !== undefined && options.includes(planned)) return planned;
  if (remembered !== undefined && options.includes(remembered)) return remembered;
}

/**
 * One draw (0–1) picks a walker's way on, mostly roughly straight ahead (life/walking.ts), and
 * for an animal far out, homeward (life/pet-habits.ts).
 */
function walkerExit(
  life: TileLife,
  m: Mover,
  options: readonly number[],
  vertex: number,
  draw: number,
): number {
  if (options.length === 1) return options[0]!;
  const headings = life.exitHeading;
  writeEndHeading(life, m.line * 2 + (m.dir === 1 ? 1 : 0), headings, 0, vertex);
  const weight = (code: number) => {
    writeEndHeading(life, code, headings, 2, vertex);
    return (
      exitWeight(-headings[0]! * headings[2]! - headings[1]! * headings[3]!) *
      homeward(m, headings[2]!, headings[3]!, life.perMeter)
    );
  };
  let left = 0;
  for (const code of options) left += weight(code);
  left *= draw;
  for (const code of options) if ((left -= weight(code)) < 0) return code;
  return options[options.length - 1]!;
}

/** Of the line ends meeting at a mover's vertex, the one carrying on straightest. */
export function straightest(life: TileLife, m: Mover, options: readonly number[]): number {
  const { coords } = life.geo;
  const back = m.from - m.dir;
  const inX = coords[m.from * 2]! - coords[back * 2]!;
  const inY = coords[m.from * 2 + 1]! - coords[back * 2 + 1]!;
  let best = options[0]!;
  let bestScore = -Infinity;
  for (const code of options) {
    const line = code >> 1;
    const fromStart = (code & 1) === 0;
    const a = fromStart ? life.first(line) : lastVertex(life, line);
    const b = fromStart ? a + 1 : a - 1;
    const outX = coords[b * 2]! - coords[a * 2]!;
    const outY = coords[b * 2 + 1]! - coords[a * 2 + 1]!;
    const norm = Math.hypot(inX, inY) * Math.hypot(outX, outY) || 1;
    const score = (inX * outX + inY * outY) / norm;
    if (score > bestScore) {
      bestScore = score;
      best = code;
    }
  }
  return best;
}
