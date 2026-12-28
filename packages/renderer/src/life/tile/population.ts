/** Who belongs to a tile: getting them ready, taking them over from another tile, and letting them go. */
import { EXTENT } from '../../raster/tile-space';
import { MAX_TILE_AGENTS, PERCH, TRAIN, VENDORS } from '../config';
import type { AdoptionOptions } from '../continuity';
import { CrossingWaits } from '../crossing-wait';
import { isForager, prepareForageTerrainSteps } from '../forage';
import { frameBetween } from '../frames';
import { inTile, LifeLine, sharedRoadVertexRecorder } from '../geometry';
import { LocalScenes } from '../interactions';
import { JunctionIndex } from '../junctions';
import type { Point } from '../occupancy';
import { PedestrianCrossings } from '../pedestrians';
import { SHIRT_PAINTS } from '../people';
import { RailCrossings } from '../rail-crossings';
import { random } from '../random';
import { SignalControl } from '../signals';
import { prepareRoadTerrainSteps } from '../terrain';
import { TRAIN_PAINTS, VEHICLES } from '../vehicles';
import {
  between,
  consist,
  type Gatherer,
  type Mover,
  newTrain,
  type Stall,
  trainLength,
} from './actors';
import { mergeLane } from './carriageway';
import { curbLane } from './corners';
import { beginDeparture } from './flocks';
import { crossingRadius } from './ground';
import { addEnd, lastVertex, segment, spawnOn } from './lines';
import { spawnParked } from './parked';
import {
  findJunctions,
  spawnCats,
  spawnFlocks,
  spawnGatherers,
  spawnStallRows,
  spawnStalls,
  spawnStandby,
} from './spawn';
import { curbside, relocated, roadsAhead } from './steering';
import { newMover } from './new-mover';
import type { TileLife } from './tile-life';
import { moveTrain, trainCars } from './trains';

export type SuppressedActors<T extends object> = {
  hidden: T[];
  order: WeakMap<T, number>;
  next: number;
};

export function suppressedActors<T extends object>(): SuppressedActors<T> {
  return { hidden: [], order: new WeakMap(), next: 0 };
}

/** Keep actor identity and original array order when a temporary display occupies its site. */
export function reconcileActors<T extends object>(
  active: T[],
  state: SuppressedActors<T>,
  blocked: (actor: T) => boolean,
  hide?: (actor: T) => void,
  restore?: (actor: T) => void,
) {
  for (const actor of active) if (!state.order.has(actor)) state.order.set(actor, state.next++);
  let restored = false;
  for (let i = state.hidden.length - 1; i >= 0; i--) {
    const actor = state.hidden[i]!;
    if (blocked(actor)) continue;
    state.hidden.splice(i, 1);
    active.push(actor);
    restore?.(actor);
    restored = true;
  }
  if (restored) active.sort((a, b) => state.order.get(a)! - state.order.get(b)!);
  for (let i = active.length - 1; i >= 0; i--) {
    const actor = active[i]!;
    if (!blocked(actor)) continue;
    active.splice(i, 1);
    state.hidden.push(actor);
    hide?.(actor);
  }
}

export function prepareSeasonalCandidates(life: TileLife): Stall[] {
  const rng = random(life.routingSeed ^ 0x3c6ef372);
  const result: Stall[] = [];
  const paints = VEHICLES.cart.paints;
  for (let line = 0; line < life.geo.kinds.length; line++) {
    const kind = life.geo.kinds[line]!;
    if (kind !== LifeLine.path && kind !== LifeLine.plaza) continue;
    const length = life.along[lastVertex(life, line)]!;
    if (!length) continue;
    const candidates = Math.min(96, Math.max(1, Math.ceil(length / life.perMeter / 12)));
    for (let n = 0; n < candidates; n++) {
      const p = life.pointAt(line, ((n + rng()) / candidates) * length);
      const side = rng() < 0.5 ? 1 : -1;
      const offset = VENDORS.beside * life.perMeter * side;
      const stall: Stall = {
        x: p.x - p.hy * offset,
        y: p.y + p.hx * offset,
        hx: p.hx,
        hy: p.hy,
        side,
        paint: paints[Math.floor(rng() * paints.length)]!,
        shirt: SHIRT_PAINTS[Math.floor(rng() * SHIRT_PAINTS.length)]!,
        rank: rng(),
        district: 'city',
      };
      if (inTile(stall) && !life.vendorRestrictedLineIds.has(life.geo.lineIds?.[line] ?? -1))
        result.push(stall);
    }
  }
  return result;
}

/** `TileLife.adoptFrom`. */
export function adoptFrom(
  life: TileLife,
  m: Mover,
  source: TileLife,
  options: AdoptionOptions = {},
  admit?: (preview: Mover) => boolean,
): boolean {
  const replace = options.replace;
  if (source === life || !source.movers.includes(m)) {
    options.reject?.('ownership');
    return false;
  }
  if (
    !source.scenes.transferable(m) ||
    (replace && (!life.movers.includes(replace) || !life.scenes.transferable(replace)))
  ) {
    options.reject?.('localScene');
    return false;
  }
  if (life.population - (replace ? 1 : 0) >= MAX_TILE_AGENTS) {
    options.reject?.('capQuota');
    return false;
  }
  if (m.service) {
    const f = frameBetween(source.tile, life.tile);
    life.scenes.takeOver(m, source.scenes, (p) => ({
      x: f.x + p.x * f.scale,
      y: f.y + p.y * f.scale,
    }));
  }
  const preview = life.projectFrom(m, source, options);
  const clock = options.crossingClock ?? source.crossingClock;
  const minimum = options.crossingMinimum ?? source.crossingMinimum;
  if (
    !preview ||
    !life.crossingWaits.permits(preview, undefined, clock, minimum) ||
    (admit && !admit(preview))
  ) {
    if (m.service) life.scenes.release(m);
    return false;
  }
  if (replace) life.release(replace);
  const passing = source.passing.handOver(m);
  life.emoji.adopt(m, source.emoji);
  source.release(m, true);
  if (source.followedDogs.delete(m)) life.followedDogs.add(m);
  if (m.home) {
    const f = frameBetween(source.tile, life.tile);
    m.home = { ...m.home, x: f.x + m.home.x * f.scale, y: f.y + m.home.y * f.scale };
  }
  // Streets have other numbers there.
  m.shunned = undefined;
  m.line = preview.line;
  m.from = preview.from;
  m.dir = preview.dir;
  m.d = preview.d;
  m.x = preview.x;
  m.y = preview.y;
  m.hx = preview.hx;
  m.hy = preview.hy;
  m.speed = preview.speed;
  m.v = preview.v;
  m.roadShift = preview.roadShift;
  m.roadSteering = preview.roadSteering;
  m.roadBackoff = preview.roadBackoff;
  if (preview.boatShift !== undefined) m.boatShift = preview.boatShift;
  if (
    m.chosenLane !== undefined ||
    m.lat !== undefined ||
    m.latYaw !== undefined ||
    m.maneuver ||
    preview.maneuver ||
    m.lanePatience !== undefined ||
    m.laneCooldown !== undefined ||
    m.filterRetry !== undefined ||
    m.roadScan !== undefined
  ) {
    m.chosenLane = preview.chosenLane;
    m.lat = preview.lat;
    m.latYaw = preview.latYaw;
    m.maneuver = preview.maneuver;
    m.laneSignal = preview.laneSignal;
    m.lanePatience = preview.lanePatience;
    m.laneCooldown = preview.laneCooldown;
    m.filterRetry = preview.filterRetry;
    m.roadScan = preview.roadScan;
  }
  if (m.swing) {
    const f = frameBetween(source.tile, life.tile);
    m.swing.x = f.x + m.swing.x * f.scale;
    m.swing.y = f.y + m.swing.y * f.scale;
  }
  m.curveLengthM = preview.curveLengthM;
  m.curveCorner = preview.curveCorner;
  m.next = preview.next;
  m.came = preview.came;
  m.entered = preview.entered;
  m.junctionRoute = preview.junctionRoute;
  m.waiting = preview.waiting;
  m.rush = preview.rush;
  if ((m.rush ?? 0) > 0)
    for (const resident of life.residentMovers())
      if ((resident.rush ?? 0) > 0) {
        m.rush = 0;
        break;
      }
  m.crossingWait = preview.crossingWait;
  m.routing = preview.routing;
  m.train = preview.train;
  if (m.service) life.scenes.settleStop(m);
  life.movers.push(m);
  life.passing.takeOver(m, passing);
  if (source.crossingWaits.registry !== life.crossingWaits.registry && m.crossingWait?.waiting)
    source.crossingWaits.registry.release(m.crossingWait.waiting.owner);
  life.crossingWaits.accept(m, undefined, clock, minimum);
  life.effects.adopt(m);
  return true;
}

export function gathererRng(life: TileLife, g: Gatherer) {
  return g.seasonal === 'visitors'
    ? life.visitorsRng
    : g.seasonal === 'congregations'
      ? life.congregationsRng
      : life.placeRng;
}

/** `TileLife.setForageGuard`. */
export function setForageGuard(
  life: TileLife,
  guard: ((from: Point, to: Point) => boolean) | undefined,
) {
  life.forageGuard = guard;
  if (!guard) return;
  for (const flock of life.flocks) {
    if (!flock.landed && !flock.landing) continue;
    let unsafe = false;
    for (const bird of flock.birds) {
      if (!isForager(bird)) continue;
      const p = {
        x: (flock.landing ? flock.lx : flock.x) + bird.gx,
        y: (flock.landing ? flock.ly : flock.y) + bird.gy,
      };
      const to = {
        x: (flock.landing ? flock.lx : flock.x) + bird.tx,
        y: (flock.landing ? flock.ly : flock.y) + bird.ty,
      };
      life.forageCheckCount++;
      if (!guard(p, to)) {
        const moving = bird.tx !== bird.gx || bird.ty !== bird.gy;
        if (moving) life.forageCheckCount++;
        if (!moving || !guard(p, p)) unsafe = true;
        else {
          bird.tx = bird.gx;
          bird.ty = bird.gy;
        }
      }
    }
    if (unsafe) {
      beginDeparture(life, flock);
      flock.landed = false;
      life.pickDestination(flock, { prepare: false });
      flock.perch = -1;
      flock.landing = false;
      flock.landingAttempted = false;
      flock.scatter = PERCH.scatter;
    }
  }
}

/** `TileLife.prepare`. */
export function* prepare(life: TileLife): Generator<void, TileLife, void> {
  const { tile, geo, routingSeed: seed } = life;
  const lines = geo.kinds.length;
  const recordRoadVertex = sharedRoadVertexRecorder(geo.coords, geo.kinds, life.sharedRoadVertices);
  life.roadTerrain = yield* prepareRoadTerrainSteps(geo, life.perMeter);
  if (geo.roosts.length)
    life.forageTerrain = yield* prepareForageTerrainSteps(geo, life.perMeter, life.forageMode);
  for (let line = 0; line < lines; line++) {
    addEnd(life, life.first(line), line * 2);
    addEnd(life, lastVertex(life, line), line * 2 + 1);
    recordRoadVertex(life.first(line), line);
    for (let v = life.first(line) + 1; v <= lastVertex(life, line); v++) {
      recordRoadVertex(v, line);
      life.along[v] = life.along[v - 1]! + segment(life, v - 1, v);
      if ((v & 127) === 0) yield;
    }
    if (geo.kinds[line]! <= LifeLine.roadMinor) {
      for (let v = life.first(line); v <= lastVertex(life, line); v++) {
        const key = life.endKey(v),
          list = life.roadVertices.get(key) ?? [];
        if (v < lastVertex(life, line)) list.push({ code: line * 2, vertex: v });
        if (v > life.first(line)) list.push({ code: line * 2 + 1, vertex: v });
        life.roadVertices.set(key, list);
      }
    }
    yield;
  }
  for (let line = 0; line < lines; line++)
    life.curvable[line] = Number(
      lastVertex(life, line) - life.first(line) > 1 ||
        (life.ends.get(life.endKey(life.first(line)))?.length ?? 0) > 1 ||
        (life.ends.get(life.endKey(lastVertex(life, line)))?.length ?? 0) > 1 ||
        (life.roadVertices.get(life.endKey(life.first(line)))?.length ?? 0) > 1 ||
        (life.roadVertices.get(life.endKey(lastVertex(life, line)))?.length ?? 0) > 1,
    );
  life.signals = new SignalControl(tile, geo, life.perMeter, life.along, true);
  yield* life.signals.prepare(tile, geo);
  life.railCrossings = new RailCrossings(geo, life.perMeter, life.along, true);
  yield* life.railCrossings.prepare();
  life.crossingWaits = new CrossingWaits(
    geo,
    life.perMeter,
    (owner, minimum, natural, cursor) =>
      life.groundBodies(
        natural && 'crossingWait' in owner && owner.crossingWait !== undefined
          ? { ...owner, crossingWait: undefined }
          : owner,
        minimum,
        undefined,
        owner,
        cursor,
      ),
    life.roadTerrain.access,
    (owner, minimum) => crossingRadius(life, owner, minimum),
  );
  const crossings = new PedestrianCrossings(tile, life.perMeter);
  life.pedestrianCrossings = crossings;
  yield* crossings.prepare(geo, life.signals);
  life.junctionIndex = new JunctionIndex(tile, geo, life.perMeter, life.along, true);
  yield* life.junctionIndex.prepare(tile);
  life.junctionCrossings.prepare([life]);
  // Parking first, on its own random stream: it narrows the lanes, but doesn't change who
  // else is out.
  yield* findJunctions(life);
  yield* spawnParked(life, random(seed ^ 0x9e3779b9));
  yield* spawnStandby(life, random(seed ^ 0x85ebca6b));
  for (let line = 0; line < lines;) {
    const { end } = life.populationRange(line);
    yield* spawnOn(life, line, false, end);
    line = end;
  }
  // Dogs last, on their own stream: they don't change who else is out.
  for (let line = 0; line < lines;) {
    const kind = geo.kinds[line];
    const end =
      kind === LifeLine.path || kind === LifeLine.plaza ? life.populationRange(line).end : line + 1;
    yield* spawnOn(life, line, true, end);
    line = end;
  }
  life.pedicabs?.replace(life);
  yield* spawnStalls(life);
  yield* spawnStallRows(life);
  yield* spawnGatherers(life);
  yield* spawnFlocks(life);
  life.scenes = new LocalScenes(
    geo,
    life.perMeter,
    seed,
    life.stalls,
    (m) => life.canIdle(m),
    (m) => !!m.offRoad || life.momentHost.holds(m) || (m.kind === 'cat' && life.fleeing(m)),
    true,
    { x: tile.x * EXTENT, y: tile.y * EXTENT },
  );
  life.scenes.curbShift = (m, line) => Math.abs(curbLane(life, m, line) - mergeLane(life, m, line));
  life.scenes.curbside = (spot) => curbside(life, spot);
  life.scenes.roadsAhead = (m, metres) => {
    const roads = roadsAhead(life, m, metres);
    return life.pedicabs?.near(m, roads) ?? roads;
  };
  life.scenes.takeRoad = (m, { route }) => {
    if (m.routing && route.length)
      m.routing = { ...m.routing, route: { from: m.routing.turns, exits: route } };
  };
  life.scenes.relocated = (m) => relocated(life, m);
  life.scenes.stride = (m) => life.stride(m);
  life.scenes.cell = () => life.crossingMinimum;
  yield* life.scenes.prepare(geo, life.stalls);
  yield* spawnCats(life);
  return life;
}

/**
 * Admit a complete train on a running line, with enough trail for every coach: near its end, or
 * anywhere on it, whichever way it goes, where it `suits`.
 */
export function arrive(
  life: TileLife,
  line: number,
  rng: () => number,
  owns?: (m: Mover) => boolean,
  suits?: (m: Mover) => boolean,
): boolean {
  if (life.geo.kinds[line] !== LifeLine.rail || life.population >= MAX_TILE_AGENTS) return false;
  const cars = consist(Math.round(between(rng, TRAIN.coaches)));
  const length = trainLength(cars) * life.perMeter;
  if (life.lineLength(line) < length + 10 * life.perMeter) return false;
  const dir = rng() < 0.5 ? 1 : -1;
  const speed = between(rng, [8, 14]) * life.perMeter;
  const paint = TRAIN_PAINTS[Math.floor(rng() * TRAIN_PAINTS.length)]!;
  const places: [number, 1 | -1][] = [5, 15, 30].map((progress) => [progress, dir]);
  if (suits)
    for (const way of [dir, dir === 1 ? -1 : 1] as const)
      for (let at = 60; at < life.lineLength(line) / life.perMeter; at += 40)
        places.push([at, way]);
  // Stay inside the owning tile even when the source line includes a tile buffer. Each attempt
  // starts afresh: a failed one may have turned the train onto another line or reversed it.
  for (const [progress, dir] of places) {
    const m: Mover = newMover({
      kind: 'train',
      line,
      from: dir === 1 ? life.first(line) : lastVertex(life, line),
      dir,
      d: 0,
      speed,
      paint,
      lane: 0,
      pause: 0,
      rank: 0,
      x: 0,
      y: 0,
      hx: 1,
      hy: 0,
      train: newTrain(cars),
    });
    life.advance(m, progress * life.perMeter, false);
    moveTrain(life, m, length);
    if (
      inTile(m) &&
      (!owns || owns(m)) &&
      !m.train!.edge &&
      trainCars(life, m).length === cars.length &&
      (!suits || suits(m))
    ) {
      life.movers.push(m);
      return true;
    }
  }
  return false;
}

/**
 * Take over a train from the neighboring tile (`dx`, `dy` tiles over), on this tile's copy of
 * the track, going the same way. Returns false (and the train is lost) if this tile has no
 * track near where it arrives.
 */
export function adopt(life: TileLife, m: Mover, dx: number, dy: number): boolean {
  const train = m.train!;
  const [ox, oy] = [dx * EXTENT, dy * EXTENT];
  const hx0 = train.trail.length ? m.x - train.trail[0]! : m.hx;
  const hy0 = train.trail.length ? m.y - train.trail[1]! : m.hy;
  const x = m.x - ox;
  const y = m.y - oy;
  const { coords, kinds } = life.geo;
  let best: { v: number; line: number; t: number; distance: number } | undefined;
  for (let line = 0; line < kinds.length; line++) {
    if (kinds[line] !== LifeLine.rail) continue;
    for (let v = life.first(line); v < lastVertex(life, line); v++) {
      const [ax, ay] = [coords[v * 2]!, coords[v * 2 + 1]!];
      const [sx, sy] = [coords[(v + 1) * 2]! - ax, coords[(v + 1) * 2 + 1]! - ay];
      const length2 = sx * sx + sy * sy;
      if (length2 === 0) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * sx + (y - ay) * sy) / length2));
      const distance = Math.hypot(ax + sx * t - x, ay + sy * t - y);
      if (!best || distance < best.distance) best = { v, line, t, distance };
    }
  }
  if (!best || best.distance > TRAIN.handover * life.perMeter) return false;
  const { v, line, t } = best;
  const length = segment(life, v, v + 1);
  const forward =
    hx0 * (coords[(v + 1) * 2]! - coords[v * 2]!) +
      hy0 * (coords[(v + 1) * 2 + 1]! - coords[v * 2 + 1]!) >=
    0;
  m.line = line;
  m.dir = forward ? 1 : -1;
  m.from = forward ? v : v + 1;
  m.d = (forward ? t : 1 - t) * length;
  train.trail = train.trail.map((value, i) => value - (i % 2 === 0 ? ox : oy));
  train.stopX -= ox;
  train.stopY -= oy;
  train.edge = false;
  train.reverse = false;
  m.pause = 0;
  // Places it on the segment and sets its heading.
  life.advance(m, 0);
  life.movers.push(m);
  return true;
}
