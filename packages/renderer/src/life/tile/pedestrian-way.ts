/** The way of people on foot, and what crosses it. */
import { FILLET_RUN_ON_M, kinematicsOf, PEDESTRIAN } from '../config';
import { type Corner, cornerPose, type Pose } from '../curves';
import { halfWay, squeezing } from '../in-the-way';
import {
  pedestrianLimit,
  pedestrianRange,
  type PedestrianSegment,
  type PedestrianView,
} from '../pedestrians';
import { VEHICLES } from '../vehicles';
import type { Mover } from './actors';
import { mergeLane, takeLane } from './carriageway';
import { lastVertex, segment } from './lines';
import type { TileLife } from './tile-life';

function straightPedestrianSegment(
  life: TileLife,
  m: Mover,
  range: number,
  out?: PedestrianSegment,
) {
  const pm = life.perMeter;
  const remaining = segment(life, m.from, m.from + m.dir) - m.d;
  const reach = FILLET_RUN_ON_M * pm;
  if (
    life.scenes.curbSite(m) === undefined &&
    !life.offsetVaries(m, range) &&
    remaining >= range * pm &&
    (!life.curvable[m.line] || (m.d > reach && remaining - range * pm > reach))
  ) {
    // No bend or changing curb offset can affect this entire lookahead chord.
    const at = life.pose(m, life.pedestrianPose);
    if (!out)
      return {
        x: at.x / pm,
        y: at.y / pm,
        hx: at.hx,
        hy: at.hy,
        length: range,
        ahead: 0,
        line: m.line,
      };
    out.x = at.x / pm;
    out.y = at.y / pm;
    out.hx = at.hx;
    out.hy = at.hy;
    out.length = range;
    out.ahead = 0;
    out.line = m.line;
    return out;
  }
  return undefined;
}

/** `TileLife.pedestrianPath`. */
export function* pedestrianPath(
  life: TileLife,
  m: Mover,
  range: number,
  physicalRange = range,
): Generator<PedestrianSegment> {
  const straight = straightPedestrianSegment(life, m, range);
  if (straight) {
    yield straight;
    return;
  }
  const pm = life.perMeter,
    c = life.geo.coords;
  const exits = m.junctionRoute?.exits;
  const firstExit = m.routing?.plan?.exit ?? m.next;
  const curbScenes = life.scenes.curbSite(m) !== undefined;
  let exitIndex = 0;
  const scratch: { cursor: Mover; at: Pose; next: Pose } = life.pathScratch.pop() ?? {
    cursor: {
      kind: 'vehicle',
      line: 0,
      from: 0,
      dir: 1,
      d: 0,
      speed: 0,
      paint: 0,
      lane: 0,
      pause: 0,
      rank: 0,
      x: 0,
      y: 0,
      hx: 1,
      hy: 0,
    },
    at: { x: 0, y: 0, hx: 0, hy: 0 },
    next: { x: 0, y: 0, hx: 0, hy: 0 },
  };
  const cursor = scratch.cursor;
  cursor.kind = m.kind;
  cursor.vehicle = m.vehicle;
  cursor.line = m.line;
  cursor.from = m.from;
  cursor.dir = m.dir;
  cursor.d = m.d;
  cursor.x = m.x;
  cursor.y = m.y;
  cursor.hx = m.hx;
  cursor.hy = m.hy;
  cursor.lane = m.lane;
  cursor.chosenLane = m.chosenLane;
  cursor.laneBefore = m.laneBefore;
  cursor.lat = m.lat;
  cursor.latYaw = m.latYaw;
  cursor.maneuver = m.maneuver;
  cursor.roadYaw = m.roadYaw;
  cursor.roadShift = m.roadShift;
  cursor.came = m.came;
  cursor.curveLengthM = m.curveLengthM;
  cursor.curveCorner = m.curveCorner;
  cursor.entered = m.entered;
  cursor.next = exits ? exits[0] : firstExit;
  cursor.momentFacing = m.momentFacing;
  try {
    let at = life.pose(cursor, scratch.at, m),
      next = scratch.next,
      ahead = 0;
    let curveLine = -1,
      curveFrom = -1,
      curveDir = 0,
      curveNext: number | undefined,
      curveCame: number | undefined,
      offset = 0,
      behind: Corner | undefined,
      front: Corner | undefined;
    while (ahead < range - 1e-7) {
      const end = cursor.dir === 1 ? lastVertex(life, cursor.line) : life.first(cursor.line);
      let vertex = cursor.from + cursor.dir;
      let remaining =
        vertex >= life.first(cursor.line) && vertex <= lastVertex(life, cursor.line)
          ? segment(life, cursor.from, vertex) - cursor.d
          : 0;
      if (remaining <= 1e-9) {
        if (
          vertex !== end &&
          vertex >= life.first(cursor.line) &&
          vertex <= lastVertex(life, cursor.line)
        ) {
          cursor.from = vertex;
          cursor.d = 0;
        } else {
          const code = exits ? exits[exitIndex++] : exitIndex++ === 0 ? firstExit : undefined;
          if (code === undefined || code < 0) break;
          const target = life.directedExit(code, vertex);
          const previous = cursor.from;
          const entered = {
            vertex: target.vertex,
            x: c[previous * 2]!,
            y: c[previous * 2 + 1]!,
            offset: m.kind === 'vehicle' ? mergeLane(life, cursor) : 0,
          };
          cursor.came = cursor.line * 2 + (cursor.dir === 1 ? 1 : 0);
          takeLane(life, cursor, target.line);
          cursor.line = target.line;
          cursor.dir = target.dir;
          cursor.from = target.vertex;
          cursor.entered =
            target.vertex !== life.first(target.line) &&
            target.vertex !== lastVertex(life, target.line)
              ? entered
              : undefined;
          cursor.d = 0;
          cursor.next = exits?.[exitIndex];
        }
        vertex = cursor.from + cursor.dir;
        remaining = segment(life, cursor.from, vertex);
        if (remaining <= 1e-9) continue;
      }
      const dx = c[vertex * 2]! - c[cursor.from * 2]!,
        dy = c[vertex * 2 + 1]! - c[cursor.from * 2 + 1]!;
      const full = Math.hypot(dx, dy);
      cursor.hx = dx / full;
      cursor.hy = dy / full;
      // A curb scene or a lane that moves sideways changes the offset within a segment; a
      // moving lane is followed a metre at a time so the chords keep to its bends.
      const bends = life.offsetVaries(cursor, Math.min(remaining / pm, range - ahead));
      const vary = curbScenes || bends;
      if (
        vary ||
        curveLine !== cursor.line ||
        curveFrom !== cursor.from ||
        curveDir !== cursor.dir ||
        curveNext !== cursor.next ||
        curveCame !== cursor.came
      ) {
        curveLine = cursor.line;
        curveFrom = cursor.from;
        curveDir = cursor.dir;
        curveNext = cursor.next;
        curveCame = cursor.came;
        offset = life.offsetOf(cursor, m) * pm;
        behind = life.curvable[cursor.line] ? life.corner(cursor, cursor.from, m) : undefined;
        front = life.curvable[cursor.line] ? life.corner(cursor, vertex, m) : undefined;
      }
      let delta = Math.min(remaining, (range - ahead) * pm);
      // Reusing a longer courtesy path must retain the physical query's exact final chord.
      if (physicalRange < range && ahead < physicalRange - 1e-7)
        delta = Math.min(delta, (physicalRange - ahead) * pm);
      if (life.curvable[cursor.line]) {
        if (behind && cursor.d < behind.after - 1e-9)
          delta = Math.min(delta, pm, behind.after - cursor.d);
        else if (front && remaining <= front.before + 1e-9) delta = Math.min(delta, pm);
        else if (front) delta = Math.min(delta, remaining - front.before);
      }
      if (bends) delta = Math.min(delta, pm);
      if (delta <= 1e-9) delta = Math.min(remaining, pm);
      cursor.d += delta;
      cursor.x = c[cursor.from * 2]! + cursor.hx * cursor.d;
      cursor.y = c[cursor.from * 2 + 1]! + cursor.hy * cursor.d;
      // Otherwise lane offsets and fillets are constant over this route segment.
      if (vary) life.pose(cursor, next, m);
      else if (behind && cursor.d <= behind.after)
        cornerPose(behind, cursor.d, offset - behind.shiftOut, next);
      else if (front && full - cursor.d <= front.before)
        cornerPose(front, cursor.d - full, offset - front.shiftIn, next);
      else {
        next.x = cursor.x - cursor.hy * offset;
        next.y = cursor.y + cursor.hx * offset;
        next.hx = cursor.hx;
        next.hy = cursor.hy;
      }
      const vx = (next.x - at.x) / pm,
        vy = (next.y - at.y) / pm,
        length = Math.hypot(vx, vy);
      if (length > 1e-9) {
        yield {
          x: at.x / pm,
          y: at.y / pm,
          hx: vx / length,
          hy: vy / length,
          length: Math.min(length, range - ahead),
          ahead,
          line: cursor.line,
        };
        ahead += length;
      }
      const previous = at;
      at = next;
      next = previous;
    }
  } finally {
    cursor.momentFacing = undefined;
    life.pathScratch.push(scratch);
  }
}

/** `TileLife.pedestrianSegments`. */
export function pedestrianSegments(life: TileLife, m: Mover, range: number, physicalRange: number) {
  if (m.v !== 0 || life.scenes.curbSite(m) !== undefined || m.momentFacing)
    return [...life.pedestrianPath(m, range, physicalRange)];
  const previous = life.stoppedPaths?.get(m);
  const at = previous?.at;
  const exit = m.routing?.plan?.exit;
  if (
    previous &&
    at &&
    at.x === m.x &&
    at.y === m.y &&
    at.hx === m.hx &&
    at.hy === m.hy &&
    at.line === m.line &&
    at.from === m.from &&
    at.dir === m.dir &&
    at.d === m.d &&
    at.lane === m.lane &&
    at.chosenLane === m.chosenLane &&
    at.laneBefore === m.laneBefore &&
    at.lat === m.lat &&
    at.latYaw === m.latYaw &&
    at.roadYaw === m.roadYaw &&
    at.maneuver === m.maneuver &&
    at.roadShift === m.roadShift &&
    at.came === m.came &&
    at.next === m.next &&
    at.curveLengthM === m.curveLengthM &&
    at.curveCorner?.x === m.curveCorner?.x &&
    at.curveCorner?.y === m.curveCorner?.y &&
    at.entered?.vertex === m.entered?.vertex &&
    at.entered?.x === m.entered?.x &&
    at.entered?.y === m.entered?.y &&
    at.entered?.offset === m.entered?.offset &&
    previous.exit === exit &&
    previous.route === m.junctionRoute &&
    previous.range === range &&
    previous.physicalRange === physicalRange
  )
    return previous.segments;
  const segments = [...life.pedestrianPath(m, range, physicalRange)];
  (life.stoppedPaths ??= new WeakMap()).set(m, {
    at: {
      x: m.x,
      y: m.y,
      hx: m.hx,
      hy: m.hy,
      line: m.line,
      from: m.from,
      dir: m.dir,
      d: m.d,
      lane: m.lane,
      chosenLane: m.chosenLane,
      laneBefore: m.laneBefore,
      lat: m.lat,
      latYaw: m.latYaw,
      maneuver: m.maneuver,
      roadShift: m.roadShift,
      roadYaw: m.roadYaw,
      came: m.came,
      next: m.next,
      curveLengthM: m.curveLengthM,
      curveCorner: m.curveCorner && { ...m.curveCorner },
      entered: m.entered && { ...m.entered },
    },
    exit,
    route: m.junctionRoute,
    range,
    physicalRange,
    segments,
  });
  return segments;
}

function hasPedestrianCrossing(life: TileLife, m: Mover): boolean {
  const crossings = life.pedestrianCrossings;
  if (m.pedestrianHolds?.length || crossings.hasLine(m.line)) return true;
  const planned = m.routing?.plan?.exit;
  if (planned !== undefined && planned >= 0 && crossings.hasLine(planned >> 1)) return true;
  if (m.next !== undefined && m.next >= 0 && crossings.hasLine(m.next >> 1)) return true;
  const exits = m.junctionRoute?.exits;
  if (exits) for (const code of exits) if (code >= 0 && crossings.hasLine(code >> 1)) return true;
  return false;
}

export function pedestrianControl(
  life: TileLife,
  m: Mover,
  target: number,
  pedestrians: PedestrianView,
  dt: number,
  commit = true,
) {
  const crossings = life.pedestrianCrossings;
  if (crossings.empty && target <= 0) {
    if (commit) m.pedestrianHolds = undefined;
    return { target, held: false };
  }
  const spec = VEHICLES[m.vehicle!],
    k = kinematicsOf(m.vehicle);
  const length = Math.max(spec.length, pedestrians.minimum);
  const range = pedestrianRange((m.v ?? m.speed) / life.perMeter, length, k);
  const halfWidth = halfWay(m);
  let fullRange = range;
  if (m.pedestrianHolds?.length) {
    const straight =
      !m.momentFacing &&
      straightPedestrianSegment(life, m, PEDESTRIAN.maxRange, life.straightSegments[0]);
    fullRange = straight
      ? crossings.heldRange(m.pedestrianHolds, straight, range)
      : PEDESTRIAN.maxRange;
  }
  const segments = hasPedestrianCrossing(life, m)
    ? life.pedestrianSegments(m, fullRange, range)
    : undefined;
  const clearing = life.clearingCrossings;
  clearing.clear();
  // The entry gate already admitted this occupant. It must clear the box,
  // retaining physical pedestrian braking and courtesy at unrelated crossings.
  for (const r of life.junctionTable?.holds(m) ?? []) {
    if (!r.inside) continue;
    for (let i = 0; i < 2; i++) {
      const arm = i === 0 ? r.movement.entry : r.movement.exit;
      for (const c of life.junctionCrossings.forArm(r.movement.junction, arm))
        clearing.add(c.identity.key);
    }
  }
  const crossing =
    segments &&
    crossings.limit(
      pedestrians,
      segments,
      halfWidth,
      length,
      range,
      target,
      k,
      dt,
      m.pedestrianHolds,
      (m.v ?? m.speed) / life.perMeter,
      clearing,
    );
  if (commit) m.pedestrianHolds = crossing?.holds;
  const physicalTarget = crossing?.target ?? target;
  const held = crossing?.held ?? false;
  if (!commit) return { target: physicalTarget, held };
  if (physicalTarget <= 0 || pedestrians.empty) return { target: physicalTarget, held };
  const straight = !segments && straightPedestrianSegment(life, m, range, life.straightSegments[0]);
  const way =
    segments ?? (straight ? life.straightSegments : life.pedestrianPath(m, fullRange, range));
  const limit = (path: Iterable<PedestrianSegment>, half: number, target: number) =>
    pedestrianLimit(pedestrians, path, half, length, target, k, life.perMeter, dt, range);
  if (!m.squeezes) return { held, target: limit(way, halfWidth, physicalTarget) };
  let least = physicalTarget;
  for (const [path, half] of squeezing(m, way, pedestrians.minimum))
    least = limit(path, half, least);
  return { held, target: least };
}
