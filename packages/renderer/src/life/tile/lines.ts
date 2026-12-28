/** The tile's lines, end to end: which one runs on into which, and how wide each is. */
import { RoadRank } from '../../raster/road-records';
import {
  ADOPT,
  CROSSING_WALK_PAST_M,
  DOG,
  MAX_TILE_AGENTS,
  PEOPLE,
  ROAD_AVOID,
  spawnRules,
  TRAIN,
  usableLines,
  WALK_PACE,
} from '../config';
import { SegmentGrid } from '../continuity';
import { DOG_PAINTS } from '../dogs';
import { LifeLine, vertexKey } from '../geometry';
import { bornLane } from '../lane-choice';
import { hasTurnSignals } from '../turn-signals';
import { type CraftType, pickVehicle, trafficRoadFor, TRAIN_PAINTS, VEHICLES } from '../vehicles';
import { ownSpeed } from '../walker-kinds';
import { between, consist, type Mover, newTrain, type Train, trainLength } from './actors';
import { newRouting } from './exits';
import { placeInDistrict, spawnGroup } from './spawn';
import { newMover } from './new-mover';
import type { TileLife } from './tile-life';
import { moveTrain } from './trains';
import { trapped } from './way-round';

/** How large a street a line is; only roads have a rank. */
export function rankOf({ geo, serviceStreetIds }: TileLife, line: number): RoadRank {
  const kind = geo.kinds[line];
  if (kind === LifeLine.roadMajor) return RoadRank.major;
  if (kind === LifeLine.roadMid) return RoadRank.mid;
  return serviceStreetIds.has(geo.lineIds?.[line] ?? -1) ? RoadRank.service : RoadRank.minor;
}

export function lastVertex(life: TileLife, line: number) {
  return life.geo.starts[line + 1]! - 1;
}

export function addEnd(life: TileLife, vertex: number, code: number) {
  const key = life.endKey(vertex);
  const list = life.ends.get(key);
  if (list) list.push(code);
  else life.ends.set(key, [code]);
}

/** The road between two vertices next to each other, tile units. */
export function segment(life: TileLife, a: number, b: number) {
  return life.segments[Math.max(a, b)]!;
}

/** Whether a walking line is a crossing's own: two points, centred on its stripes. */
export function crossingLine(life: TileLife, line: number): boolean {
  if (lastVertex(life, line) - life.first(line) !== 1) return false;
  if (!life.crossingReach) {
    life.crossingReach = new Map();
    for (const area of life.geo.areas ?? []) {
      const ring = area.rings[0];
      if (area.kind !== 'crossing' || !ring || ring.length < 4) continue;
      let x = 0,
        y = 0;
      for (let i = 0; i < 4; i++) {
        x += ring[i]!.x / 4;
        y += ring[i]!.y / 4;
      }
      life.crossingReach.set(vertexKey(Math.round(x), Math.round(y)), ring.slice(0, 4));
    }
  }
  const c = life.geo.coords,
    a = life.first(line);
  const x = (c[a * 2]! + c[a * 2 + 2]!) / 2,
    y = (c[a * 2 + 1]! + c[a * 2 + 3]!) / 2;
  const ring = life.crossingReach.get(vertexKey(Math.round(x), Math.round(y)));
  if (!ring) return false;
  const half = life.lineLength(line) / 2;
  const hx = (c[a * 2 + 2]! - c[a * 2]!) / (2 * half),
    hy = (c[a * 2 + 3]! - c[a * 2 + 1]!) / (2 * half);
  let reach = 0;
  for (const p of ring) reach = Math.max(reach, Math.abs((p.x - x) * hx + (p.y - y) * hy));
  return Math.abs(half - reach - CROSSING_WALK_PAST_M * life.perMeter) < 0.5 * life.perMeter;
}

/** Spawn the movers of `line`: its dogs with `dogs`, else everyone else. */
export function* spawnOn(
  life: TileLife,
  line: number,
  dogs = false,
  endLine = line + 1,
): Generator<void, void, void> {
  if (life.geo.navigationOnly?.[line]) return;
  const kind = life.geo.kinds[line]! as LifeLine;
  const rules = spawnRules[kind];
  const road = trafficRoadFor[kind];
  const length = life.populationLength(line, endLine);
  const meters = length / life.perMeter;
  if (!rules || meters === 0) return;
  const rng = dogs ? life.dogRng : life.rng;
  for (const rule of rules) {
    // Cats spawn last on their own stream and with their own tile cap.
    if (rule.kind === 'cat') continue;
    if ((rule.kind === 'dog') !== dogs) continue;
    const count = Math.floor(meters / rule.spacing + rng());
    for (let i = 0; i < count && life.population < MAX_TILE_AGENTS; i++) {
      yield;
      let dir: 1 | -1 = rng() < 0.5 ? 1 : -1;
      const flow = life.geo.oneway?.[line];
      if (rule.kind === 'vehicle' && flow) dir = flow === 1 ? 1 : -1;
      let speed = between(rng, rule.speed);
      let vehicle: CraftType | undefined;
      let paint = 0;
      let lane = 0;
      let train: Train | undefined;
      if (rule.kind === 'train') {
        const cars = consist(Math.round(between(rng, TRAIN.coaches)));
        paint = TRAIN_PAINTS[Math.floor(rng() * TRAIN_PAINTS.length)]!;
        train = newTrain(cars);
      }
      if ((rule.kind === 'vehicle' || rule.kind === 'boat') && road) {
        vehicle = pickVehicle(life.traffic[road], rng());
        const spec = VEHICLES[vehicle];
        speed = Math.min(speed * spec.speed, spec.maxSpeed ?? Infinity);
        paint = spec.paints[Math.floor(rng() * spec.paints.length)]!;
        if (rule.kind === 'vehicle') lane = bornLane(vehicle, rng());
      }
      if (rule.kind === 'dog') paint = DOG_PAINTS[Math.floor(rng() * DOG_PAINTS.length)]!;
      const mover = newMover({
        kind: rule.kind,
        line,
        from: dir === 1 ? life.first(line) : lastVertex(life, line),
        dir,
        d: 0,
        speed: speed * life.perMeter,
        vehicle,
        paint,
        lane,
        pause: 0,
        rank: rng(),
        x: 0,
        y: 0,
        hx: 1,
        hy: 0,
        train,
      });
      if (mover.kind === 'vehicle' && hasTurnSignals(vehicle))
        mover.routing = newRouting(life, life.movers.length);
      if (rule.kind === 'person') {
        mover.group = spawnGroup(life);
        // Somewhere in their stride, so a crowd doesn't step in time.
        mover.walked = life.looks() * 2 * PEOPLE.stride;
        if (mover.group.some((w) => w.figure === 'child')) mover.speed *= WALK_PACE.withChild;
        mover.speed = ownSpeed(mover, mover.speed, life.perMeter);
      }
      if (rule.kind === 'dog') mover.walked = rng() * 2 * DOG.stride;
      // Routing splits keep the original population and random draws in their original order.
      const position = life.populationPiece(line, endLine, rng() * length, dir);
      mover.line = position.line;
      mover.from = dir === 1 ? life.first(position.line) : lastVertex(life, position.line);
      life.advance(mover, position.distance, false);
      if (rule.kind === 'person') placeInDistrict(life, mover);
      if (
        rule.kind === 'vehicle' &&
        (trapped(life, mover) || !life.junctionIndex.canSpawnVehicle(mover))
      )
        continue;
      // A train pulls in until the track behind it holds all its cars.
      if (train) {
        moveTrain(life, mover, trainLength(train.cars) * life.perMeter);
        mover.pause = 0;
      }
      if (
        rule.kind !== 'person' ||
        (usableLines.person.includes(kind) && !life.strandedWalk(position.line))
      )
        life.movers.push(mover);
    }
  }
}

export function shiftedOffset(life: TileLife, m: Mover, offset: number, line = m.line): number {
  if (m.roadShift === undefined) return offset;
  const [minimum, maximum] = life.roadShiftBounds(m, line);
  return Math.max(minimum, Math.min(maximum, offset + m.roadShift));
}

/**
 * Where a vehicle may drive to clear a fixed obstacle, m right of the centre line: the whole
 * road, as a driver passes a curb across the centre line when it must (the guard still keeps
 * it off oncoming traffic). Inferred widths get `ROAD_AVOID.shoulder` at the edge.
 */
export function laneBounds(life: TileLife, width: number, line: number): readonly [number, number] {
  const edge = Math.max(0, life.roadWidth(line) / 2 - width / 2 + ROAD_AVOID.shoulder);
  return [-edge, edge];
}

/** Points in travel order for lane bends, metres apart from the line's own vertices. */
export function travelPoints(life: TileLife, line: number, dir: 1 | -1): Float64Array {
  const first = life.first(line),
    last = lastVertex(life, line);
  const out = new Float64Array((last - first + 1) * 2);
  const c = life.geo.coords;
  for (let i = 0, v = dir === 1 ? first : last; i <= last - first; i++, v += dir) {
    out[i * 2] = c[v * 2]!;
    out[i * 2 + 1] = c[v * 2 + 1]!;
  }
  return out;
}

/** The street at a place, tile units, that runs the way (hx, hy) goes: its code as on `Mover`. */
export function streetAt(
  life: TileLife,
  x: number,
  y: number,
  hx: number,
  hy: number,
  id?: number,
): number | undefined {
  const grid = (life.adoptionGrid ??= new SegmentGrid(life.geo, life.perMeter));
  let code: number | undefined,
    best = ADOPT.snap * life.perMeter;
  for (const { line, ax, ay, dx, dy, length } of grid.near(x, y, best)) {
    if (!usableLines.vehicle.includes(life.geo.kinds[line]! as LifeLine)) continue;
    if (id && grid.identified && life.geo.lineIds?.[line] !== id) continue;
    const along = (hx * dx + hy * dy) / length;
    if (Math.abs(along) < Math.cos((ADOPT.bearing * Math.PI) / 180)) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length ** 2)),
      away = Math.hypot(ax + dx * t - x, ay + dy * t - y);
    if (away > best) continue;
    best = away;
    code = line * 2 + (along > 0 ? 0 : 1);
  }
  return code;
}
