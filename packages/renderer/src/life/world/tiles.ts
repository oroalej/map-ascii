/** Tiles come and go: who carries on in the next ones, and getting them ready. */
import { Closures, type Closure } from '../rebuilding/closures';
import { EXTENT, lngLatToTile } from '../../raster/tile-space';
import type { TileId } from '../../tiles';
import { EMPTY_PUFFS } from '../agent-frame';
import type { LifeViewContext, PendingSeed } from '../births';
import { ADOPT, isWalker, MAX_TILE_AGENTS, RETIRE, TRAIN } from '../config';
import { nearestReplacement, walkingBefore, walkingTransfer } from '../continuity';
import { FogMoods } from '../fog-moods';
import { cede, frameBetween, masked, overlaps, ownedFootprints } from '../frames';
import { inTile } from '../geometry';
import { hashString } from '../random';
import { WorldRoadCache } from '../terrain';
import { type GroundAgent, type Mover, onDuty } from '../tile/actors';
import { settleGroundSteps } from '../tile/ground';
import { streetAt } from '../tile/lines';
import { TileLife } from '../tile/tile-life';
import { boatTransfer } from './boats';
import { releaseEmergency, retainCrossingClaims } from './emergencies';
import { releaseEventActors } from './events';
import { prepareGroundTerrain, revalidateTerrain } from './ground';
import { LifeWorld } from './life-world';
import { physicalSeasonKey, reconcileSeasonalTerrain, terrainKey } from './seasons';
import type { LifeDonor, LifeTile, WorldGroundGuard } from './shapes';
import { clearWorksCues, dropVehicle, narrowWorld } from './works';

export function seamRejectionKey(
  world: LifeWorld,
  source: TileLife,
  m: Pick<Mover, 'line' | 'dir'>,
  target?: TileLife,
) {
  return `${source.tile.z}/${source.tile.x}/${source.tile.y}/${m.line}/${m.dir}/${target?.tile.z}/${target?.tile.x}/${target?.tile.y}`;
}

export function clearSeamRecovery(world: LifeWorld, m: Mover) {
  world.rejectedSeams.delete(m);
  world.queuedSeams.delete(m);
}

export function canIdle(
  world: LifeWorld,
  life: TileLife,
  owner: GroundAgent,
  minimum = 0,
): boolean {
  // Eviction releases cached origins immediately; rebuild before using surviving visitors.
  if (!world.groundTerrain) world.groundGuard();
  const terrain = world.groundTerrain!;
  const o = terrain.origins.get(life);
  if (!o) return life.roadTerrain.access.allows(life.groundBodies(owner, minimum), false);
  const bodies = life.groundBodies(owner, minimum, world.idleSample);
  for (const b of bodies) {
    b.x = o.x + b.x * o.scale;
    b.y = o.y + b.y * o.scale;
    b.length *= o.scale;
    b.width *= o.scale;
  }
  return terrain.roadAccess.allows(bodies, false) && !terrain.seasonal.hits(bodies);
}

/** `LifeWorld.clearTiles`. */
export function clearTiles(world: LifeWorld) {
  world.works?.clear();
  clearWorksCues(world);
  world.narrows.clear();
  world.greeting?.clear();
  world.repair.clear();
  world.fire.clear();
  world.branches.clear();
  world.rescue.clear();
  world.stalled.clear();
  world.enforcers.clear();
  world.crash?.clear();
  world.orders?.clear();
  for (const landfill of world.landfills ?? []) landfill.clear();
  for (const depot of world.depots) depot.clear();
  for (const yard of world.docks ?? []) yard.clear();
  for (const building of world.buildings ?? []) building.clear();
  world.crowds?.clear();
  world.service.clear();
  world.eventTaps?.clear();
  world.eventTaps = undefined;
  world.signalTaps = undefined;
  world.fogMoods = new FogMoods();
  world.barkUntil = undefined;
  world.barking.clear();
  world.carAlarms.clear();
  world.flushing = [];
  world.called.clear();
  world.lots.clear();
  world.petting.clear();
  world.still.clear();
  world.dazzle = undefined;
  world.lifted.clear();
  world.holdReceipt = undefined;
  world.tapSources?.clear();
  world.tapReceipts = undefined;
  world.peddlerGeneration++;
  for (const population of world.peddlers.values()) population.clear();
  world.peddlers.clear();
  world.peddlerWeather = undefined;
  world.buyers.clear();
  world.outings.clear();
  world.newcomers.clear();
  world.folklore.clear();
  world.emergencyDispatch?.clear();
  world.emergencyRegions = undefined;
  releaseEventActors(world, false, true);
  for (const tile of world.tiles.values()) tile.disposeEmoji();
  for (const { life } of world.retired.values()) life.disposeEmoji();
  world.emojiMemory.reset();
  world.emojiView = undefined;
  world.puffPacket = EMPTY_PUFFS;
  world.puffSources.clear();
  world.actorSources.clear();
  world.puffSelector.clear();
  world.seasonalConfig = undefined;
  world.seasonalTerrainKey = '';
  world.seasonsDirty = false;
  world.inspection?.clear();
  world.momentOptions?.memory?.clear();
  world.preparationEpoch++;
  world.preparedTerrain = new WeakMap();
  world.preparedSettled = new WeakSet();
  world.preparationTouched = new WeakSet();
  world.seamWait = new WeakMap();
  world.rejectedSeams = new WeakMap();
  world.queuedSeams.clear();
  world.preparedRegistered = undefined;
  world.profiler?.clearContinuity();
  for (const tile of world.tiles.values()) tile.momentHost.clear();
  for (const { life } of world.retired.values()) life.momentHost.clear();
  world.tiles.clear();
  world.crossingGeometryVersion++;
  world.retired.clear();
  world.covers.clear();
  world.mixedZoom = false;
  world.junctions.clear();
  world.dirtyCrossingConsumers.clear();
  world.crossingReservations.clear();
  world.arrivals.clear();
  world.groundTerrain = undefined;
  world.eventTileDescriptors = undefined;
  world.groundBuffers = new WeakMap();
  world.roadCache = new WorldRoadCache();
  world.railTopology = undefined;
  world.viewContext = undefined;
  world.bootstrapped = false;
  world.previouslyVisible = new WeakSet();
  world.birthCursor = world.birthCredit = 0;
}

export function pruneRetired(world: LifeWorld, cap = true) {
  for (const [key, entry] of world.retired)
    if (world.clock - entry.at >= RETIRE.seconds) {
      entry.life.momentHost.clear();
      for (const owner of [...entry.life.movers, ...entry.life.gatherers])
        entry.life.crossingWaits.release(owner);
      entry.life.disposeEmoji();
      if (world.emergencyDispatch)
        for (const mover of [...entry.life.residentMovers()])
          if (mover.emergency) releaseEmergency(world, { life: entry.life, mover });
      world.retired.delete(key);
    }
  if (cap)
    while (world.retired.size > RETIRE.max) {
      const key = world.retired.keys().next().value!;
      const life = world.retired.get(key)!.life;
      life.momentHost.clear();
      for (const owner of [...life.movers, ...life.gatherers]) life.crossingWaits.release(owner);
      life.disposeEmoji();
      if (world.emergencyDispatch)
        for (const mover of [...life.residentMovers()])
          if (mover.emergency) releaseEmergency(world, { life, mover });
      world.retired.delete(key);
    }
}

/**
 * Closes the outer lanes of streets there (life/rebuilding/), and opens all others. Where that changes
 * anything a tile starts over with everybody in it: they may be in the lanes that are closed now, or
 * wait at a curb that no one can get to.
 */
export function closeLanes(world: LifeWorld, list: readonly Closure[]) {
  const now = (world.closures = new Closures(list));
  // Whatever is being prepared may be for the lanes there were.
  world.laneEpoch++;
  const all = [...world.tiles].map(([key, { tile, geo }]) => ({ key, tile, life: geo }));
  const others = new Set<string>();
  // By their geometry: a tile that comes back shares it with the one that went.
  for (const [key, { tile, geo }] of [
    ...world.tiles,
    ...[...world.retired].map(([key, { life }]) => [key, life] as const),
  ])
    if (now.fit(tile, geo)) others.add(key);
  if (!others.size) return;
  if (world.tiles.size) world.sync(all.filter(({ key }) => !others.has(key)));
  for (const key of others) {
    const gone = world.retired.get(key);
    if (gone) gone.at = -Infinity;
  }
  pruneRetired(world, false);
  if (all.length) world.sync(all, undefined, undefined, undefined, true);
}

/** `LifeWorld.sync`. */
export function sync(
  world: LifeWorld,
  tiles: readonly LifeTile[],
  focus?: readonly [number, number],
  view?: LifeViewContext,
  prepared?: ReadonlyMap<string, TileLife>,
  bootstrap = false,
) {
  if (!tiles.length) world.folklore.clear(true);
  if (view) world.viewContext = view;
  const gradual = !!world.viewContext && world.bootstrapped && !bootstrap;
  const start = world.profiler?.time();
  try {
    pruneRetired(world, false);
    const previous = new Set(world.tiles.values());
    const oldCovers = world.covers;
    const before: LifeDonor[] = [...world.tiles].map(([key, life]) => ({
      key,
      life,
      movers: [...life.movers],
      masks: [...(oldCovers.get(life) ?? []), ...(world.history.get(life)?.ceded ?? [])],
    }));
    for (const [key, { life }] of world.retired)
      before.push({
        key,
        life,
        movers: [...life.movers],
        masks: [...(world.history.get(life)?.ceded ?? [])],
      });
    const keep = new Set<string>();
    const added = new Set<TileLife>();
    let changed = false;
    const spawnStart = world.profiler?.time();
    for (const { key, tile, life } of tiles) {
      keep.add(key);
      if (!world.tiles.has(key)) {
        const saved = world.retired.get(key);
        world.closures?.fit(tile, life);
        const fresh =
          saved?.life ??
          prepared?.get(key) ??
          new TileLife(
            tile,
            life,
            hashString(key),
            world.traffic,
            false,
            world.momentOptions,
            'world',
            world.emojiOptions,
            world.stallRows,
            world.rides,
          );
        world.retired.delete(key);
        if (world.emergencyRouter) fresh.emergencyRouter = world.emergencyRouter;
        fresh.crossingWaits.registry = world.crossingReservations;
        fresh.crossingWaits.shared = true;
        world.signalTaps?.adopt(fresh, world.clock);
        world.tiles.set(key, fresh);
        if (!saved) world.lots.adopt(fresh);
        fresh.cameIn = fresh.elapsed;
        // Whoever still turns on its streets says so again (life/gate.ts).
        fresh.blocks.clear();
        if (saved)
          for (const m of fresh.movers)
            if (world.rejectedSeams.get(m)?.queued) world.queuedSeams.set(m, fresh);
        world.reconciledActors.delete(fresh);
        if (!saved) {
          if (!world.preparedRegistered?.has(fresh))
            world.profiler?.registerPopulation(key, fresh.movers);
          added.add(fresh);
          world.history.set(fresh, { ceded: [], quotas: {} });
        } else world.profiler?.countContinuity('revivals', fresh.movers.length);
        changed = true;
      }
    }
    if (added.size && spawnStart !== undefined)
      world.profiler!.add('spawn', world.profiler!.time() - spawnStart);
    for (const key of world.tiles.keys())
      if (!keep.has(key)) {
        const life = world.tiles.get(key)!;
        world.roadCache.forget(life);
        life.effects.pause(world.clock);
        life.freezeEmoji();
        life.clearSeasonalGatherers((owner) => world.inspection?.forgetOwner(owner, world.clock));
        world.appliedCrowds.delete(life);
        world.retired.set(key, { life, at: world.clock });
        world.tiles.delete(key);
        for (const [m, owner] of world.queuedSeams) if (owner === life) world.queuedSeams.delete(m);
        changed = true;
      }
    if (changed) {
      world.crossingGeometryVersion++;
      releaseEventActors(world, false, true);
      world.seasonsDirty = true;
      world.seasonalTerrainKey = physicalSeasonKey(
        world,
        world.tiles.values(),
        world.seasonalConfig,
      );
      world.groundTerrain = undefined;
      world.eventTileDescriptors = undefined;
      for (const life of prepared?.values() ?? []) {
        const terrain = world.preparedTerrain.get(life);
        if (terrain?.key === terrainKey(world, [...world.tiles.keys()]))
          world.groundTerrain = terrain;
        world.preparedTerrain.delete(life);
      }
      world.railTopology = undefined;
      world.covers = new Map();
      const live = [...world.tiles.values()];
      for (const life of live) life.deadEnds.connect((code) => streetBeyond(world, life, code));
      world.mixedZoom = live.some((life) => life.tile.z !== live[0]!.tile.z);
      for (const life of live) {
        const finer = live.filter(
          (other) => other.tile.z > life.tile.z && overlaps(life.tile, other.tile),
        );
        if (finer.length) {
          const masks: TileId[] = [];
          for (const other of finer) cede(masks, other.tile, life.tile);
          world.covers.set(life, masks);
        }
      }
    }
    if (changed && world.groundTerrain) revalidateTerrain(world);
    let activationGuard: WorldGroundGuard | undefined;
    if (added.size) {
      const guard = world.groundGuard(0, added);
      if ([...added].every((life) => world.preparedSettled.has(life))) activationGuard = guard;
      const settleStart = world.profiler?.time();
      for (const tile of added)
        if (!world.preparedSettled.has(tile))
          tile.settleGround((owner, before) => guard(tile, owner, before));
      for (const tile of added)
        if (!world.preparedSettled.has(tile))
          tile.settleAnimals((owner, before) => guard(tile, owner, before));
      if (
        [...added].some((tile) => !world.preparedSettled.has(tile) && tile.geo.commerce?.length)
      ) {
        const commerceGuard = world.groundGuard();
        for (const tile of added)
          tile.admitCommerce((owner, before) => commerceGuard(tile, owner, before));
      }
      if (settleStart !== undefined)
        world.profiler!.add('settle', world.profiler!.time() - settleStart);
      for (const life of added) {
        const quotas = world.history.get(life)!.quotas;
        for (const m of life.residentMovers())
          if (inTile(m)) quotas[m.kind] = (quotas[m.kind] ?? 0) + 1;
        if (!gradual) world.profiler?.countContinuity('births', life.movers.length);
        if (gradual)
          for (const m of [...life.movers]) {
            if (
              !['vehicle', 'boat', 'person', 'train'].includes(m.kind) ||
              !life.scenes.transferable(m)
            )
              continue;
            life.pending.push({ mover: m, at: life.elapsed });
            life.release(m);
          }
        if (world.preparedSettled.has(life)) {
          // Prepared ordinary travelers are checked on birth; local actors and bootstrap
          // residents must fit the occupancy at this actual frame boundary.
          for (let i = life.movers.length - 1; i >= 0; i--) {
            const m = life.movers[i]!;
            if ((m.kind === 'vehicle' || isWalker(m.kind)) && !guard(life, m))
              life.movers.splice(i, 1);
          }
          for (let i = life.gatherers.length - 1; i >= 0; i--)
            if (!guard(life, life.gatherers[i]!)) life.gatherers.splice(i, 1);
        }
        // Only those still here once the checks above are done may be indoors.
        if (!gradual) life.scenes.settleIndoors(life.movers);
      }
    }
    if (changed && world.narrows.size) {
      if (!world.groundTerrain) world.groundGuard();
      world.narrows.attach(
        narrowWorld(world, true, (life, m) => {
          activationGuard?.remove(m);
          dropVehicle(world, life, m);
        }),
        (life) => !previous.has(life),
      );
    }
    if (changed) {
      const destinations = [...world.tiles.values()].sort(
        (a, b) =>
          b.tile.z - a.tile.z ||
          `${a.tile.z}/${a.tile.x}/${a.tile.y}`.localeCompare(
            `${b.tile.z}/${b.tile.x}/${b.tile.y}`,
          ),
      );
      const transferred = new Set<Mover>();
      let guard = activationGuard;
      for (const target of destinations) {
        const donors = before.filter(
          (d) => d.life.tile.z !== target.tile.z && overlaps(d.life.tile, target.tile),
        );
        const was = oldCovers.get(target);
        if (!donors.length || (previous.has(target) && !was?.length)) continue;
        const gained = (p: { x: number; y: number }) =>
          inTile(p) &&
          world.owns(target, p) &&
          (!previous.has(target) || masked(target.tile, p, was));
        guard ??= world.groundGuard();
        world.carry(target, donors, gained, transferred, guard, focus);
      }
      // Cede geographic territory, not just successfully snapped individual movers.
      for (const donor of before) {
        const history = world.history.get(donor.life)!;
        for (const target of destinations) {
          if (
            target === donor.life ||
            target.tile.z === donor.life.tile.z ||
            !overlaps(target.tile, donor.life.tile)
          )
            continue;
          for (const footprint of ownedFootprints(target.tile, world.covers.get(target)))
            cede(history.ceded, footprint, donor.life.tile);
        }
      }
      // Live owners reclaim their uncovered territory; retired owners retain their tombstones.
      for (const life of world.tiles.values())
        world.history.get(life)!.ceded = [...(world.covers.get(life) ?? [])];
      // Revivals need the same immediately available cell guard as fresh settlement.
      if (world.tiles.size && !world.groundTerrain) world.groundGuard();
    }
    for (const life of world.tiles.values())
      for (const m of life.movers) if (!world.owns(life, m)) world.junctions.release(m);
    world.junctions.begin(new Set(world.tiles.values()));
    pruneRetired(world);
    retainCrossingClaims(world);
    if (tiles.length) world.bootstrapped = true;
  } finally {
    if (start !== undefined) world.profiler!.add('sync', world.profiler!.time() - start);
  }
}

/** `LifeWorld.carry`. */
export function carry(
  world: LifeWorld,
  target: TileLife,
  donors: readonly LifeDonor[],
  gained: (p: { x: number; y: number }) => boolean,
  transferred: Set<Mover>,
  guard: ReturnType<LifeWorld['groundGuard']>,
  focus?: readonly [number, number],
) {
  const center = focus
    ? lngLatToTile(target.tile, focus[0], focus[1])
    : { x: EXTENT / 2, y: EXTENT / 2 };
  const membership = new Map(donors.map((donor) => [donor.life, new Set(donor.life.movers)]));
  for (const kind of ['vehicle', 'boat', 'train', 'person'] as const) {
    const quota = world.history.get(target)!.quotas[kind] ?? 0;
    let count =
      target.movers.filter((m) => m.kind === kind && inTile(m)).length +
      target.pending.filter((p) => p.mover.kind === kind && inTile(p.mover)).length;
    const limit = Math.max(quota, count);
    const candidates = donors
      .flatMap((d) => {
        const f = frameBetween(d.life.tile, target.tile);
        return d.movers.flatMap((m, index) => {
          if (
            transferred.has(m) ||
            m.kind !== kind ||
            !inTile(m) ||
            masked(d.life.tile, m, d.masks)
          )
            return [];
          const x = f.x + m.x * f.scale,
            y = f.y + m.y * f.scale;
          if (gained({ x, y }) && !d.life.scenes.transferable(m)) {
            world.profiler?.countContinuity('attempts');
            world.profiler?.countContinuity('localScene');
            return [];
          }
          return gained({ x, y })
            ? [{ ...d, m, index, x, y, distance: (x - center.x) ** 2 + (y - center.y) ** 2 }]
            : [];
        });
      })
      .sort(
        (a, b) =>
          Number(onDuty(b.m)) - Number(onDuty(a.m)) ||
          a.m.rank - b.m.rank ||
          a.distance - b.distance ||
          a.key.localeCompare(b.key) ||
          a.index - b.index,
      );
    const consumed = new Set<PendingSeed>();
    const pendingPool = new Set(
      target.pending.filter((p) => !p.mover.emergency && p.mover.kind === kind && gained(p.mover)),
    );
    const replacements = new Set(
      target.movers.filter(
        (m) =>
          m.kind === kind &&
          !onDuty(m) &&
          gained(m) &&
          !transferred.has(m) &&
          !(world.viewContext && world.previouslyVisible.has(m)) &&
          target.scenes.transferable(m),
      ),
    );
    for (const c of candidates) {
      if (!membership.get(c.life)!.has(c.m)) continue;
      world.profiler?.countContinuity('attempts');
      let replace: Mover | undefined;
      const pending = onDuty(c.m)
        ? undefined
        : nearestReplacement(pendingPool, c, (seed) => seed.mover);
      if (
        !pending &&
        ((onDuty(c.m) ? target.population >= MAX_TILE_AGENTS : count >= limit) || kind === 'train')
      ) {
        replace = nearestReplacement(replacements, c, (m) => m);
        if (!replace && kind !== 'train') {
          world.profiler?.countContinuity('capQuota');
          continue;
        }
      }
      const accepted = target.adoptFrom(
        c.m,
        c.life,
        {
          replace,
          crossingClock: world.clock,
          crossingMinimum: world.crossingCellMeters,
          snapM: kind === 'train' ? TRAIN.handover : ADOPT.snap,
          reject: world.profiler && ((reason) => world.profiler!.countContinuity(reason)),
        },
        (preview) =>
          gained(preview) &&
          (kind !== 'person' || walkingTransfer(target, c.life, c.m, preview)) &&
          (kind !== 'boat' ||
            c.m.boatShift === undefined ||
            boatTransfer(world, target, preview, c.m, c.life)) &&
          ((kind !== 'vehicle' && kind !== 'person') ||
            guard(
              target,
              preview,
              kind === 'person' ? walkingBefore(target, c.life, c.m, preview) : undefined,
              replace,
              false,
              c.m,
              world.profiler && ((reason) => world.profiler!.countContinuity(reason)),
            )),
      );
      if (!accepted) continue;
      membership.get(c.life)!.delete(c.m);
      if (pending) {
        pendingPool.delete(pending);
        consumed.add(pending);
      }
      if (replace) replacements.delete(replace);
      world.profiler?.countContinuity('transfers');
      world.junctions.rebind(
        c.m,
        target,
        [...world.tiles].find(([, life]) => life === target)![0],
        c.life,
      );
      if (world.junctions.movement(c.m)) world.dirtyCrossingConsumers.add(target);
      if (replace) {
        world.junctions.release(replace);
        guard.remove(replace);
      }
      guard.remove(c.m);
      if (kind === 'vehicle' || kind === 'person') guard(target, c.m);
      if (!replace && !pending) count++;
      transferred.add(c.m);
    }
    if (consumed.size) {
      let kept = 0;
      for (const seed of target.pending) if (!consumed.has(seed)) target.pending[kept++] = seed;
      target.pending.length = kept;
    }
  }
}

/** `LifeWorld.prepareActivation`. */
export function* prepareActivation(
  world: LifeWorld,
  entries: readonly LifeTile[],
  ready: ReadonlyMap<string, TileLife>,
): Generator<void, void, void> {
  const keep = new Set(entries.map((entry) => entry.key));
  const next = new Map([...world.tiles].filter(([key]) => keep.has(key)));
  for (const entry of entries)
    if (!next.has(entry.key)) {
      const life = ready.get(entry.key) ?? world.resident(entry.key);
      if (!life) return;
      next.set(entry.key, life);
    }
  const terrain = yield* prepareGroundTerrain(world, [...next]);
  for (const life of ready.values()) world.preparedTerrain.set(life, terrain);
  const fresh = new Set(
    [...ready.values()].filter(
      (life) => !world.history.has(life) && !world.preparedSettled.has(life),
    ),
  );
  if (fresh.size) {
    for (const life of fresh) world.preparationTouched.add(life);
    // The sandbox reads current neighbors, but only the private ready tile is modified.
    // Its terrain and reservations are detached from the live world's frame.
    const sandbox = new LifeWorld();
    for (const [key, life] of next) sandbox.tiles.set(key, life);
    sandbox.groundTerrain = terrain;
    sandbox.metricTerrain = world.metricTerrain;
    // The lanes planned here are the ones they will have: nobody plans them twice.
    sandbox.laneReaders = world.laneReaders;
    sandbox.seasonalConfig = world.seasonalConfig;
    sandbox.seasonalTerrainKey = terrain.seasonalKey;
    sandbox.lastLevels = world.lastLevels;
    sandbox.lastCrowd = world.lastCrowd;
    sandbox.mixedZoom = [...next.values()].some(
      (life) => life.tile.z !== next.values().next().value!.tile.z,
    );
    for (const life of next.values()) {
      const finer = [...next.values()].filter(
        (other) => other.tile.z > life.tile.z && overlaps(life.tile, other.tile),
      );
      if (finer.length)
        sandbox.covers.set(
          life,
          finer.map((other) => other.tile),
        );
    }
    for (const life of fresh)
      life.setIdleGuard((owner, minimum) => canIdle(sandbox, life, owner, minimum));
    for (const life of fresh) reconcileSeasonalTerrain(sandbox, life);
    const guard = yield* sandbox.groundGuardSteps(0, fresh);
    for (const life of fresh)
      yield* settleGroundSteps(life, (owner, before) => guard(life, owner, before));
    for (const life of fresh)
      yield* life.settleAnimalsSteps((owner, before) => guard(life, owner, before));
    const commerceGuard = yield* sandbox.groundGuardSteps();
    for (const life of fresh)
      yield* life.admitCommerceSteps((owner, before) => commerceGuard(life, owner, before));
    for (const life of fresh) world.preparedSettled.add(life);
  }
  // Serialization buffers are prepared privately too; the worker transfers them once.
  yield* terrain.blocked.toFlatSteps();
  if (terrain.hardBlocked !== terrain.blocked) yield* terrain.hardBlocked.toFlatSteps();
  yield* terrain.roadAccess.roads.toFlatSteps();
  yield* terrain.roadAccess.forbidden.toFlatSteps();
  yield* terrain.trees.toFlatSteps();
}

/** Where a street that leaves its tile goes on in the next. */
export function streetBeyond(world: LifeWorld, source: TileLife, code: number) {
  const { starts, coords, lineIds } = source.geo,
    line = code >> 1,
    end = code & 1 ? starts[line]! : starts[line + 1]! - 1;
  const [hx, hy] = source.endHeading(code ^ 1, end);
  for (const life of world.tiles.values()) {
    if (life === source || life.tile.z !== source.tile.z) continue;
    const f = frameBetween(source.tile, life.tile),
      at = { x: f.x + coords[end * 2]! * f.scale, y: f.y + coords[end * 2 + 1]! * f.scale };
    if (!inTile(at)) continue;
    const on = streetAt(life, at.x, at.y, -hx, -hy, lineIds?.[line]);
    return on === undefined ? undefined : { life, code: on };
  }
  return undefined;
}
