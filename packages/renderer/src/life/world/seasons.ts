/** What a season puts up in the streets, and who comes for it. */
import { carnivalRing } from '@atlas/shared';
import { EXTENT, lngLatToTile } from '../../raster/tile-space';
import { MAX_TILE_AGENTS } from '../config';
import { physicalSeasonalRecords } from '../geometry';
import { type Body, type Point, type PolygonIndex, segmentBody } from '../occupancy';
import { collectSeasonAnchors, seasonMarkets, seasonProximity } from '../seasonal';
import { admitsInstallation } from '../seasonal-installations';
import type { SimulationSeason } from '../seasonal-simulation';
import { ACTOR_REACH_M } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import { VEHICLES } from '../vehicles';
import type { LifeWorld } from './life-world';
import { vendorGroundIndex } from './peddlers';

/** Include buffered geography so neighboring roads and finer owners invalidate admission. */
function seasonalBounds(world: LifeWorld, life: TileLife): readonly number[] {
  const saved = world.stallBounds.get(life);
  if (saved) return saved;
  let minX = 0,
    minY = 0,
    maxX = EXTENT,
    maxY = EXTENT;
  const add = (x: number, y: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (let i = 0; i < life.geo.coords.length; i += 2)
    add(life.geo.coords[i]!, life.geo.coords[i + 1]!);
  for (const area of life.geo.areas ?? [])
    for (const ring of area.rings) for (const p of ring) add(p.x, p.y);
  let margin = 100;
  for (const width of life.geo.widths) margin = Math.max(margin, width);
  for (const r of physicalSeasonalRecords(life.geo)) {
    const points = r.kind === 'carnival' ? carnivalRing(r) : [r.at];
    for (const p of points) {
      const q = lngLatToTile(life.tile, ...p);
      add(q.x, q.y);
    }
    if (r.kind === 'christmas-tree') margin = Math.max(margin, r.radius_m);
  }
  const padding = margin * life.perMeter,
    scale = EXTENT * 2 ** life.tile.z;
  const bounds = [
    (life.tile.x * EXTENT + minX - padding) / scale,
    (life.tile.y * EXTENT + minY - padding) / scale,
    (life.tile.x * EXTENT + maxX + padding) / scale,
    (life.tile.y * EXTENT + maxY + padding) / scale,
  ];
  world.stallBounds.set(life, bounds);
  return bounds;
}

export function syncSeason(world: LifeWorld, season: string | null | undefined) {
  const config = world.seasons.find(
    (s) =>
      s.id === season && (s.stalls || s.installations?.length || s.visitors || s.congregations),
  );
  const changed = config?.id !== world.seasonalConfig?.id;
  if (!changed && !world.seasonsDirty) {
    world.seasonalConfig = config;
    return;
  }
  const physical = (s: SimulationSeason | undefined) =>
    s?.installations?.some((i) => i.kind === 'christmas-tree' || i.kind === 'carnival');
  const hadPhysical = physical(world.seasonalConfig);
  const seasonalKey = physicalSeasonKey(world, world.tiles.values(), config);
  if (seasonalKey !== world.seasonalTerrainKey) {
    world.groundTerrain = undefined;
    world.eventTileDescriptors = undefined;
  }
  world.seasonalTerrainKey = seasonalKey;
  world.seasonalConfig = config;
  world.seasonsDirty = false;
  const crowdKey =
    config?.visitors || config?.congregations
      ? JSON.stringify([config.visitors, config.congregations])
      : '';
  for (const life of world.tiles.values()) {
    if ((world.appliedCrowds.get(life) ?? '') !== crowdKey) {
      life.clearSeasonalGatherers((owner) => world.inspection?.forgetOwner(owner, world.clock));
      world.appliedCrowds.delete(life);
    }
    const previous = world.appliedSeasons.get(life) ?? null;
    if (previous !== (config ?? null)) {
      const before = previous?.stalls,
        after = config?.stalls;
      if (
        !before ||
        !after ||
        before.radius_m !== after.radius_m ||
        before.per_tile !== after.per_tile ||
        before.near.length !== after.near.length ||
        !before.near.every((kind) => after.near.includes(kind))
      )
        life.clearSeasonalStalls();
      // Equivalent carts keep their scenes, but still recheck terrain and ownership.
      world.stallInputs.delete(life);
    }
    world.appliedSeasons.set(life, config ?? null);
  }
  if (
    !world.groundTerrain &&
    world.tiles.size &&
    (hadPhysical ||
      physical(config) ||
      [...world.tiles.values()].some((life) => life.hasSuppressedActors))
  )
    world.groundGuard();
  let admissionGuard: ReturnType<typeof world.groundGuard> | undefined;
  const guardForAdmission = () =>
    (admissionGuard ??= world.groundGuard(0, undefined, undefined, true));
  if (crowdKey && config) {
    const pending: TileLife[] = [];
    for (const life of world.tiles.values()) {
      if (world.appliedCrowds.get(life) === crowdKey) continue;
      const visitors =
        config.visitors &&
        (life.geo.graves?.length ||
          life.geo.memorialSites?.length ||
          (!life.geo.memorialSites && life.geo.cemeteryAreas?.some((area) => !area.hasBurials)));
      const congregations =
        config.congregations &&
        life.geo.placeLandmarks?.some(([, id]) => config.congregations!.landmarks.includes(id));
      if (visitors || congregations) pending.push(life);
      else world.appliedCrowds.set(life, crowdKey);
    }
    if (pending.length) {
      const guard = guardForAdmission();
      for (const life of pending) {
        life.admitSeasonalGatherers(
          config,
          (owner, before) => world.owns(life, owner) && guard(life, owner, before),
          (owner) => guard.remove(owner),
        );
        world.appliedCrowds.set(life, crowdKey);
      }
    }
  }
  if (!config?.stalls) return;
  const lives = [...world.tiles.values()];
  const anchors = lives.flatMap((life) => {
    let found = world.stallAnchors.get(life);
    if (!found) {
      found = collectSeasonAnchors([{ tile: life.tile, life: life.geo }]);
      world.stallAnchors.set(life, found);
    }
    return found;
  });
  const changedTiles = lives.flatMap((life) => {
    const nearby = anchors.filter((a) => {
      if (
        a.kind === 'market'
          ? !seasonMarkets(config.stalls!.near)
          : !config.stalls!.near.includes(a.kind)
      )
        return false;
      const reach = (config.stalls!.radius_m + (a.radius_m ?? 0)) * life.perMeter;
      const p = lngLatToTile(life.tile, ...a.at);
      return p.x >= -reach && p.y >= -reach && p.x <= EXTENT + reach && p.y <= EXTENT + reach;
    });
    const bounds = seasonalBounds(world, life);
    const neighbors = lives.filter((other) => {
      const b = seasonalBounds(world, other);
      return (
        b[0]! <= bounds[2]! && b[2]! >= bounds[0]! && b[1]! <= bounds[3]! && b[3]! >= bounds[1]!
      );
    });
    const previous = world.stallInputs.get(life);
    const quota = Math.max(0, MAX_TILE_AGENTS - life.population);
    world.stallInputs.set(life, { config, anchors: nearby, neighbors, quota });
    if (
      previous?.config === config &&
      previous.quota === quota &&
      nearby.length === previous.anchors.length &&
      nearby.every((a) => previous.anchors.includes(a)) &&
      neighbors.length === previous.neighbors.length &&
      neighbors.every((n) => previous.neighbors.includes(n))
    )
      return [];
    if (!nearby.length && !life.seasonalStalls.length) return [];
    return [{ life, anchors: nearby }];
  });
  if (!changedTiles.length) return;
  const guard = guardForAdmission();
  for (const { life, anchors } of changedTiles) {
    const near = seasonProximity(
      life.tile,
      anchors,
      config.stalls.near,
      config.stalls.radius_m,
      seasonMarkets(config.stalls.near),
    );
    for (let i = life.seasonalStalls.length - 1; i >= 0; i--) {
      const stall = life.seasonalStalls[i]!;
      if (
        world.owns(life, stall) &&
        near(stall.x, stall.y) &&
        life.canIdle(stall) &&
        guard(life, stall)
      )
        continue;
      guard.remove(stall);
      life.scenes.removeStall(stall);
      life.seasonalStalls.splice(i, 1);
    }
    life.clearSeasonalStalls(
      Math.min(config.stalls.per_tile, Math.max(0, MAX_TILE_AGENTS - life.population)),
    );
    life.admitSeasonalStalls(
      config.stalls,
      anchors,
      (owner, before) => world.owns(life, owner) && guard(life, owner, before),
    );
  }
}

/** Called on season/tile changes or preparation, never by ordinary terrain-key reads. */
export function physicalSeasonKey(
  world: LifeWorld,
  lives: Iterable<TileLife>,
  config: SimulationSeason | undefined,
) {
  if (!config?.installations?.length) return '';
  const records: string[] = [];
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
      records.push(
        JSON.stringify([
          record.id,
          record.season,
          record.installation,
          record.anchor,
          record.kind,
          record.at,
          record.kind === 'carnival'
            ? [record.style, record.size_m, record.angle_deg]
            : record.radius_m,
        ]),
      );
    }
  return records.length ? JSON.stringify(records.sort()) : '';
}

export function terrainKey(
  world: LifeWorld,
  keys: readonly string[],
  seasonalKey = world.seasonalTerrainKey,
) {
  return keys.join('|') + (seasonalKey ? `|installations:${seasonalKey}` : '');
}

export function reconcileSeasonalTerrain(world: LifeWorld, life: TileLife) {
  const terrain = world.groundTerrain!;
  const o = terrain.origins.get(life);
  if (!o) return;
  const closure = world.trafficClosure();
  const saved = world.reconciledActors.get(life);
  if (
    saved?.terrain === terrain &&
    saved.closure === closure &&
    saved.movers === life.movers.length &&
    saved.parked === life.parked.length &&
    saved.stalls === life.stalls.length &&
    saved.gatherers === life.gatherers.length
  )
    return;
  if (saved?.terrain !== terrain || saved.closure !== closure)
    life.setLaneTerrain(world.laneTerrain(life));
  const transform = (body: Body) => {
    body.x = o.x + body.x * o.scale;
    body.y = o.y + body.y * o.scale;
    body.length *= o.scale;
    body.width *= o.scale;
    return body;
  };
  life.setForageGuard((from, to) => {
    // Read the current shared index so retired tiles do not retain old terrain copies.
    const current = world.groundTerrain;
    const at = current?.origins.get(life);
    if (!current || !at) return false;
    const body = segmentBody(
      { x: from.x / life.perMeter, y: from.y / life.perMeter },
      { x: to.x / life.perMeter, y: to.y / life.perMeter },
      0.01,
    );
    body.x = at.x + body.x * at.scale;
    body.y = at.y + body.y * at.scale;
    body.length *= at.scale;
    body.width *= at.scale;
    return !current.blocked.hits([body]);
  });
  // Posing a body is the costly part, and nearly every actor stands far from either.
  const reach = ACTOR_REACH_M * o.scale;
  const near = (index: PolygonIndex | undefined, at: Point) => {
    if (!index?.polygons.length) return false;
    const x = o.x + (at.x / life.perMeter) * o.scale,
      y = o.y + (at.y / life.perMeter) * o.scale;
    return index.near(x - reach, y - reach, x + reach, y + reach);
  };
  life.reconcileSeasonalActors(
    (owner) => {
      const vehicle = 'kind' in owner && owner.kind === 'vehicle';
      if (!near(terrain.seasonal, owner) && (!vehicle || !near(closure, owner))) return false;
      const bodies = life.groundBodies(owner, 0, world.groundSample);
      for (const body of bodies) transform(body);
      return terrain.seasonal.hits(bodies) || (!!closure && vehicle && closure.hits(bodies));
    },
    (p) => {
      if (!near(terrain.seasonal, p) && !near(closure, p)) return false;
      const spec = VEHICLES[p.vehicle];
      const bodies = [
        transform({
          ...p,
          x: p.x / life.perMeter,
          y: p.y / life.perMeter,
          length: spec.length,
          width: spec.width,
        }),
      ];
      return terrain.seasonal.hits(bodies) || !!closure?.hits(bodies);
    },
    terrain.seasonal.polygons.length > 0 || !!closure,
  );
  // Also check later admissions and carts restored when seasonal closures end.
  for (let i = life.stalls.length - 1; i >= 0; i--) {
    const stall = life.stalls[i]!;
    const bodies = life.groundBodies(stall, 0, world.groundSample);
    for (const body of bodies) transform(body);
    if (vendorGroundIndex(world, terrain).hits(bodies)) {
      life.scenes.removeStall(stall);
      life.stalls.splice(i, 1);
    }
  }
  world.reconciledActors.set(life, {
    terrain,
    closure,
    movers: life.movers.length,
    parked: life.parked.length,
    stalls: life.stalls.length,
    gatherers: life.gatherers.length,
  });
}
