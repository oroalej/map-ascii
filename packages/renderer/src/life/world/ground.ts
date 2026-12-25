/** The ground under all tiles: where nobody can go. */
import { carnivalRing } from '@atlas/shared';
import { lngLatToTile } from '../../raster/tile-space';
import { metricFrame } from '../frames';
import type { MetricFrame } from '../frames';
import { physicalSeasonalRecords } from '../geometry';
import { type Box, LANE_BEND, type LaneTerrain } from '../lane-clearance';
import { type Body, bodyCorners, boundsOf, type Polygon, PolygonIndex } from '../occupancy';
import { admitsInstallation } from '../seasonal-installations';
import { RoadAccess } from '../terrain';
import type { TileLife } from '../tile/tile-life';
import { VEHICLES } from '../vehicles';
import type { LifeWorld } from './life-world';
import { vendorGroundIndex } from './peddlers';
import { physicalSeasonKey, reconcileSeasonalTerrain, terrainKey } from './seasons';
import type { GroundTerrain, LaneReader } from './shapes';
import { canIdle } from './tiles';

/** How far away the tile of a shared frame may be from those it is for, in tiles. */
const FRAME_REACH = 16;

/**
 * The frame that all tiles' terrain is measured in: the first tile's, which stays when that one is
 * long gone. Everything that is worked out in it, such as the lanes of every street, would have to
 * be worked out again in another one, with each tile that comes in while the visitor drags the map.
 */
function sharedFrame(world: LifeWorld, first: TileLife | undefined): MetricFrame | undefined {
  if (!first) return;
  const { tile, perMeter } = first,
    kept = world.sharedFrame;
  if (
    kept?.tile.z === tile.z &&
    Math.abs(kept.tile.x - tile.x) <= FRAME_REACH &&
    Math.abs(kept.tile.y - tile.y) <= FRAME_REACH
  )
    return kept;
  return (world.sharedFrame = { tile, perMeter });
}

/** One metric coordinate system for all tiles, so clearance also works across a seam. */
export function* prepareGroundTerrain(
  world: LifeWorld,
  entries: readonly [string, TileLife][],
  profile = false,
): Generator<void, GroundTerrain, void> {
  const lives = entries.map(([, life]) => life);
  const ref = sharedFrame(world, lives[0]);
  const config = world.seasonalConfig;
  const seasonalKey = physicalSeasonKey(world, lives, config);
  const blocked = new PolygonIndex();
  const hasSeating = lives.some((life) =>
    life.geo.areas?.some((area) => area.kind === 'blocked' && !area.water && area.seating),
  );
  const terrain: GroundTerrain = {
    key: terrainKey(
      world,
      entries.map(([key]) => key),
      seasonalKey,
    ),
    seasonalKey,
    ref,
    blocked,
    hardBlocked: hasSeating ? new PolygonIndex() : blocked,
    vehicleBlocked: new PolygonIndex(),
    seasonal: new PolygonIndex(),
    water: new PolygonIndex(),
    trees: new PolygonIndex(),
    roadAccess: new RoadAccess([], []),
    origins: new Map(),
  };
  const origin = (life: TileLife) => {
    const found = terrain.origins.get(life);
    if (found) return found;
    const at = metricFrame(life, ref!);
    terrain.origins.set(life, at);
    return at;
  };
  const terrainStart = profile ? world.profiler?.time() : undefined;
  const contributions = [];
  for (const life of lives) {
    const o = origin(life);
    const key = `${o.x},${o.y},${o.scale}`;
    let cached = world.metricTerrain.get(life);
    if (!cached || cached.origin !== key) {
      cached = {
        origin: key,
        laneBounds: [Infinity, Infinity, -Infinity, -Infinity],
        blocked: [],
        hardBlocked: [],
        vehicleBlocked: [],
        water: [],
        trees: [],
      };
      const metric = (polygon: Polygon) =>
        polygon.map((ring) =>
          ring.map((p) => ({
            x: o.x + (p.x / life.perMeter) * o.scale,
            y: o.y + (p.y / life.perMeter) * o.scale,
          })),
        );
      for (const a of life.geo.areas ?? []) {
        if (a.kind !== 'parking-exclusion' && a.kind !== 'blocked' && a.kind !== 'vehicle-blocked')
          continue;
        const polygon = metric(a.rings);
        if (a.kind === 'parking-exclusion') cached.trees.push(polygon);
        if (a.kind === 'blocked') {
          (a.water ? cached.water : cached.blocked).push(polygon);
          if (!a.water && !a.seating) cached.hardBlocked.push(polygon);
        }
        if (a.kind === 'vehicle-blocked') cached.vehicleBlocked.push(polygon);
      }
      const bounds = [Infinity, Infinity, -Infinity, -Infinity];
      for (const polygons of [cached.blocked, cached.vehicleBlocked])
        for (const polygon of polygons)
          for (const ring of polygon)
            for (const p of ring) {
              bounds[0] = Math.min(bounds[0]!, p.x);
              bounds[1] = Math.min(bounds[1]!, p.y);
              bounds[2] = Math.max(bounds[2]!, p.x);
              bounds[3] = Math.max(bounds[3]!, p.y);
            }
      cached.laneBounds = [bounds[0]!, bounds[1]!, bounds[2]!, bounds[3]!];
      world.metricTerrain.set(life, cached);
    }
    yield;
    contributions.push({ owner: life, terrain: life.roadTerrain, ...o });
    for (const polygon of cached.trees) yield* terrain.trees.addSteps(polygon);
  }
  if (ref && config?.installations?.length) {
    const found = new Set<string>();
    for (const life of lives)
      for (const record of physicalSeasonalRecords(life.geo)) {
        if (
          found.has(record.id) ||
          (record.kind !== 'christmas-tree' &&
            (record.kind !== 'carnival' || record.style === 'midway')) ||
          !admitsInstallation(record, config)
        )
          continue;
        found.add(record.id);
        const at = lngLatToTile(ref.tile, ...record.at);
        const radius = record.kind === 'carnival' ? 0 : record.radius_m / Math.cos(Math.PI / 16);
        const ring =
          record.kind === 'carnival'
            ? carnivalRing(record).map((p) => {
                const q = lngLatToTile(ref.tile, ...p);
                return { x: q.x / ref.perMeter, y: q.y / ref.perMeter };
              })
            : Array.from({ length: 17 }, (_, i) => ({
                x: at.x / ref.perMeter + Math.cos((i * Math.PI) / 8) * radius,
                y: at.y / ref.perMeter + Math.sin((i * Math.PI) / 8) * radius,
              }));
        yield* terrain.blocked.addSteps([ring]);
        if (terrain.hardBlocked !== terrain.blocked) yield* terrain.hardBlocked.addSteps([ring]);
        yield* terrain.seasonal.addSteps([ring]);
        yield* terrain.trees.addSteps([ring]);
      }
  }
  const roadsStart = profile ? world.profiler?.time() : undefined;
  terrain.roadAccess = yield* world.roadCache.buildSteps(contributions);
  if (roadsStart !== undefined)
    world.profiler!.add('terrainRoads', world.profiler!.time() - roadsStart);
  for (const life of lives) {
    const cached = world.metricTerrain.get(life)!;
    for (const polygon of cached.blocked) yield* terrain.blocked.addSteps(polygon);
    if (terrain.hardBlocked !== terrain.blocked)
      for (const polygon of cached.hardBlocked) yield* terrain.hardBlocked.addSteps(polygon);
    for (const polygon of cached.vehicleBlocked) yield* terrain.vehicleBlocked.addSteps(polygon);
    for (const polygon of cached.water) yield* terrain.water.addSteps(polygon);
  }
  if (terrainStart !== undefined)
    world.profiler!.add('terrainRebuild', world.profiler!.time() - terrainStart);
  return terrain;
}

export function revalidateTerrain(world: LifeWorld) {
  const terrain = world.groundTerrain!;
  const origin = (life: TileLife) => terrain.origins.get(life)!;
  const toRef = (o: { x: number; y: number; scale: number }, b: Body): Body => {
    b.x = o.x + b.x * o.scale;
    b.y = o.y + b.y * o.scale;
    b.length *= o.scale;
    b.width *= o.scale;
    return b;
  };
  for (const life of world.tiles.values())
    life.setIdleGuard((owner, minimum) => canIdle(world, life, owner, minimum));
  // A neighboring buffered crown can invalidate an already admitted parking placement.
  const revalidateStart = world.profiler?.time();
  for (const life of world.tiles.values()) {
    const o = origin(life);
    reconcileSeasonalTerrain(world, life);
    for (let i = life.gatherers.length - 1; i >= 0; i--)
      if (life.gatherers[i]!.behavior === 'sit' && !life.canIdle(life.gatherers[i]!))
        life.gatherers.splice(i, 1);
    for (let i = life.parked.length - 1; i >= 0; i--) {
      const p = life.parked[i]!,
        spec = VEHICLES[p.vehicle];
      const body = toRef(o, {
        ...p,
        x: p.x / life.perMeter,
        y: p.y / life.perMeter,
        length: spec.length,
        width: spec.width,
      });
      if (world.groundTerrain!.trees.hits([body])) life.parked.splice(i, 1);
    }
    // Revalidate physical vendor footprints on terrain changes, independent of zoom.
    for (let i = life.stalls.length - 1; i >= 0; i--) {
      const stall = life.stalls[i]!;
      const sample = life.groundBodies(stall, 0, world.groundSample);
      for (const body of sample) toRef(o, body);
      if (
        !world.groundTerrain!.roadAccess.allows(sample, false) ||
        world.groundTerrain!.seasonal.hits(sample) ||
        vendorGroundIndex(world, world.groundTerrain!).hits(sample)
      ) {
        life.scenes.removeStall(stall);
        life.stalls.splice(i, 1);
      }
    }
  }
  if (revalidateStart !== undefined)
    world.profiler!.add('terrainRevalidate', world.profiler!.time() - revalidateStart);
}

export function reconcileEventTraffic(world: LifeWorld) {
  if (world.groundTerrain)
    for (const life of world.tiles.values()) reconcileSeasonalTerrain(world, life);
}

/** What is in only one of the two. */
function exclusive<T>(a: readonly T[], b: readonly T[]): T[] {
  const [inA, inB] = [new Set(a), new Set(b)];
  return [...a.filter((one) => !inB.has(one)), ...b.filter((one) => !inA.has(one))];
}

/**
 * What keeps vehicles off all that stands along a tile's streets. On its own out here, so that it
 * holds nothing but these: a reader that held the one before it would keep every tile that has
 * ever been beside this one.
 */
function laneReader(
  entry: Pick<LaneReader, 'world'>,
  o: { x: number; y: number; scale: number },
  parking: PolygonIndex,
): LaneTerrain {
  const sample: Body[] = [{ x: 0, y: 0, hx: 0, hy: 0, length: 0, width: 0 }];
  return {
    near: (x0, y0, x1, y1) => {
      const ax = o.x + x0 * o.scale,
        ay = o.y + y0 * o.scale,
        bx = o.x + x1 * o.scale,
        by = o.y + y1 * o.scale;
      const { blocked, vehicleBlocked } = entry.world.groundTerrain!;
      return (
        blocked.near(ax, ay, bx, by) ||
        vehicleBlocked.near(ax, ay, bx, by) ||
        parking.near(ax, ay, bx, by) ||
        !!entry.world.trafficClosure()?.near(ax, ay, bx, by)
      );
    },
    hits: (body) => {
      const b = sample[0]!;
      b.x = o.x + body.x * o.scale;
      b.y = o.y + body.y * o.scale;
      b.hx = body.hx;
      b.hy = body.hy;
      b.length = body.length * o.scale;
      b.width = body.width * o.scale;
      const { blocked, vehicleBlocked } = entry.world.groundTerrain!;
      return (
        blocked.hits(sample) ||
        vehicleBlocked.hits(sample) ||
        parking.hits(sample) ||
        !!entry.world.trafficClosure()?.hits(sample)
      );
    },
  };
}

/** `LifeWorld.laneTerrain`. */
export function laneTerrain(world: LifeWorld, life: TileLife): LaneTerrain | undefined {
  const { seasonal, origins, ref } = world.groundTerrain!;
  const o = origins.get(life);
  if (!o) return;
  const [x0, y0, x1, y1] = life.laneQueryBounds();
  if (!Number.isFinite(x0)) return;
  const bounds: [number, number, number, number] = [
    o.x + x0 * o.scale,
    o.y + y0 * o.scale,
    o.x + x1 * o.scale,
    o.y + y1 * o.scale,
  ];
  const touches = ([a0, b0, a1, b1]: readonly number[]) =>
    a0! <= bounds[2] + 0.01 &&
    a1! >= bounds[0] - 0.01 &&
    b0! <= bounds[3] + 0.01 &&
    b1! >= bounds[1] - 0.01;
  const sources = [...world.tiles.values()].filter((other) => {
    const cached = world.metricTerrain.get(other),
      at = origins.get(other);
    // Missing/mismatched preparation metadata is conservatively retained as a dependency.
    return (
      !cached ||
      !at ||
      cached.origin !== `${at.x},${at.y},${at.scale}` ||
      touches(cached.laneBounds)
    );
  });
  const seasonalKey = JSON.stringify(
    seasonal.polygons.filter((polygon) => touches(boundsOf(polygon[0]!))),
  );
  const originKey = `${o.x}/${o.y}/${o.scale}`;
  const parkingBodies: Body[] = [];
  for (const source of world.tiles.values()) {
    const at = origins.get(source);
    if (!at) continue;
    for (const parked of source.parked) {
      // Those come and go, and their bays keep clear of every street.
      if (parked.lot || !world.owns(source, parked)) continue;
      const spec = VEHICLES[parked.vehicle];
      const body = {
        x: at.x + (parked.x / source.perMeter) * at.scale,
        y: at.y + (parked.y / source.perMeter) * at.scale,
        hx: parked.hx,
        hy: parked.hy,
        length: spec.length * at.scale,
        width: spec.width * at.scale,
      };
      if (touches(boundsOf(bodyCorners(body)))) parkingBodies.push(body);
    }
  }
  const parkingKey = JSON.stringify(parkingBodies);
  const closure = world.trafficClosure();
  const previous = world.laneReaders.get(life);
  if (
    previous &&
    previous.ref === ref &&
    previous.origin === originKey &&
    previous.seasonal === seasonalKey &&
    previous.parking === parkingKey &&
    previous.closure === closure &&
    previous.sources.length === sources.length &&
    previous.sources.every((source, i) => source === sources[i])
  ) {
    previous.world = world;
    return previous.reader;
  }
  // Parking is a fixed physical obstacle just like a mapped curb. Plan the
  // bend before reaching it; every actual move still uses the swept guard.
  const parking = new PolygonIndex();
  const kept = 2 * LANE_BEND.parked * o.scale;
  const roomFor = (body: Body) =>
    bodyCorners({ ...body, length: body.length + kept, width: body.width + kept });
  for (const body of parkingBodies) parking.add([roomFor(body)]);
  /** Where something stands that didn't, or the other way round, if that is all there is to it. */
  const differences = (): Box[] | undefined => {
    if (
      previous?.ref !== ref ||
      previous?.origin !== originKey ||
      previous.seasonal !== seasonalKey ||
      previous.closure !== closure
    )
      return;
    const boxes = exclusive(previous.sources, sources).map(
      (source) => world.metricTerrain.get(source)?.laneBounds,
    );
    const [before, now] = [previous.parked, parkingBodies].map(
      (bodies) => new Map(bodies.map((body) => [JSON.stringify(body), body])),
    ) as [Map<string, Body>, Map<string, Body>];
    for (const key of exclusive([...before.keys()], [...now.keys()]))
      boxes.push(boundsOf(roomFor((before.get(key) ?? now.get(key))!)));
    if (!boxes.every((box) => box !== undefined)) return;
    return boxes.map(([x0, y0, x1, y1]) => [
      (x0 - o.x) / o.scale,
      (y0 - o.y) / o.scale,
      (x1 - o.x) / o.scale,
      (y1 - o.y) / o.scale,
    ]);
  };
  const boxes = differences();
  const known = {
    world,
    ref,
    origin: originKey,
    sources,
    seasonal: seasonalKey,
    parking: parkingKey,
    parked: parkingBodies,
    closure,
  };
  // The reader looks its terrain up through this very object, where a later world puts itself.
  const entry: LaneReader = Object.assign(known, { reader: laneReader(known, o, parking) });
  if (boxes) entry.reader.since = { terrain: previous!.reader, boxes };
  world.laneReaders.set(life, entry);
  return entry.reader;
}
