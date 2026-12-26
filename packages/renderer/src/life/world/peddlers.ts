/** Peddlers, and what else sells in the streets. */
import { EXTENT } from '../../raster/tile-space';
import { LIFE_ZOOM } from '../config';
import { metricFrame } from '../frames';
import { type Body, PolygonIndex } from '../occupancy';
import { type BodyBox, PEDDLER_ROUTE_WORK, PeddlerPopulation } from '../peddlers';
import { hashString } from '../random';
import { ACTOR_REACH_M, type LifeEnv, type Stall } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import { VEHICLES } from '../vehicles';
import type { LifeWorld } from './life-world';
import type { GroundTerrain } from './shapes';

export function vendorGroundIndex(world: LifeWorld, terrain: GroundTerrain) {
  const saved = world.vendorGrounds.get(terrain);
  if (saved) return saved;
  const index = new PolygonIndex();
  for (const [life, frame] of terrain.origins)
    for (const area of life.geo.areas ?? [])
      if (area.kind === 'peddler-exclusion')
        index.add(
          area.rings.map((ring) =>
            ring.map((p) => ({
              x: frame.x + (p.x / life.perMeter) * frame.scale,
              y: frame.y + (p.y / life.perMeter) * frame.scale,
            })),
          ),
        );
  world.vendorGrounds.set(terrain, index);
  return index;
}

/**
 * Whether a stall stands where none may. Those that line a street of the pack (`life.stalls`) also
 * stand on the paving and in the parking spaces beside it.
 */
export const barsVendor = (
  world: LifeWorld,
  terrain: GroundTerrain,
  { hours }: Stall,
  bodies: readonly Body[],
) => !hours && vendorGroundIndex(world, terrain).hits(bodies);

/** `LifeWorld.ordinaryPeddlerBodies`. */
export function ordinaryPeddlerBodies(world: LifeWorld, life: TileLife, near?: BodyBox): Body[] {
  const snapshot = (world.peddlerOrdinarySnapshot ??= {
    ref: world.groundTerrain?.ref ?? life,
    bodies: new Map<object, Body[]>(),
  });
  const frame = metricFrame(snapshot.ref, life),
    bodies: Body[] = [];
  for (const other of world.tiles.values()) {
    const neighbor = metricFrame(other, life);
    if (
      Math.abs(neighbor.x) > EXTENT / life.perMeter + 20 ||
      Math.abs(neighbor.y) > EXTENT / life.perMeter + 20
    )
      continue;
    const toRef = metricFrame(other, snapshot.ref);
    const far = (x: number, y: number, reach: number) => {
      if (!near) return false;
      const lx = neighbor.x + (x / other.perMeter) * neighbor.scale,
        ly = neighbor.y + (y / other.perMeter) * neighbor.scale;
      return (
        lx < near.x0 - reach || lx > near.x1 + reach || ly < near.y0 - reach || ly > near.y1 + reach
      );
    };
    const add = (key: object, build: () => Body[]) => {
      let own = snapshot.bodies.get(key);
      if (!own) snapshot.bodies.set(key, (own = build()));
      for (const body of own)
        bodies.push({
          ...body,
          x: frame.x + body.x * frame.scale,
          y: frame.y + body.y * frame.scale,
          length: body.length * frame.scale,
          width: body.width * frame.scale,
        });
    };
    for (const actors of [other.movers, other.gatherers, other.stalls])
      for (const actor of actors) {
        // A train's cars trail far behind the point that stands for it.
        const train = 'kind' in actor && !!actor.train;
        if (!train && far(actor.x, actor.y, ACTOR_REACH_M)) continue;
        add(actor, () =>
          world.owns(other, actor)
            ? other.groundBodies(actor).map((body) => ({
                ...body,
                x: toRef.x + body.x * toRef.scale,
                y: toRef.y + body.y * toRef.scale,
                length: body.length * toRef.scale,
                width: body.width * toRef.scale,
              }))
            : [],
        );
      }
    for (const parked of other.parked) {
      if (far(parked.x, parked.y, ACTOR_REACH_M)) continue;
      add(parked, () => {
        const spec = VEHICLES[parked.vehicle];
        return [
          {
            x: toRef.x + (parked.x / other.perMeter) * toRef.scale,
            y: toRef.y + (parked.y / other.perMeter) * toRef.scale,
            hx: parked.hx,
            hy: parked.hy,
            length: spec.length * toRef.scale,
            width: spec.width * toRef.scale,
          },
        ];
      });
    }
  }
  return bodies;
}

/** `LifeWorld.stepPeddlers`. */
export function stepPeddlers(world: LifeWorld, dt: number, zoom: number | undefined, env: LifeEnv) {
  world.peddlerOrdinarySnapshot = undefined;
  if (!world.peddlerConfig.length) return;
  const retained = new Set([
    ...world.tiles.values(),
    ...[...world.retired.values()].map((r) => r.life),
  ]);
  for (const [life, population] of world.peddlers)
    if (!retained.has(life)) {
      population.clear();
      world.peddlers.delete(life);
    }
  world.peddlerWeather = env;
  world.peddlerRouteWork.left = PEDDLER_ROUTE_WORK;
  if (zoom !== undefined && zoom < LIFE_ZOOM.person.min) {
    for (const population of world.peddlers.values()) population.hide();
    return;
  }
  const active = new Set(world.tiles.values());
  for (const [life, population] of world.peddlers) if (!active.has(life)) population.hide();
  for (const [key, life] of world.tiles) {
    let population = world.peddlers.get(life);
    if (!population) {
      population = new PeddlerPopulation(
        {
          tile: life.tile,
          geo: life.geo,
          perMeter: life.perMeter,
          seed: hashString(key),
          generation: world.peddlerGeneration,
          held: (owner) => world.inspection?.held(owner) ?? false,
          forget: (owner) => world.inspection?.forgetOwner(owner, world.clock),
          safe: (from, to, cleared) => {
            const terrain = world.groundTerrain;
            if (!terrain?.ref) return false;
            const indexes = [
              terrain.blocked,
              terrain.water,
              terrain.seasonal,
              terrain.roadAccess.roads,
              vendorGroundIndex(world, terrain),
            ];
            const frame = metricFrame(life, terrain.ref),
              project = (body: Body): Body => ({
                ...body,
                x: frame.x + body.x * frame.scale,
                y: frame.y + body.y * frame.scale,
                length: body.length * frame.scale,
                width: body.width * frame.scale,
              });
            const start = from.map(project),
              end = to.map(project);
            return indexes.every((index, bit) => {
              if (!index.polygons.length || (cleared && cleared.ground & (1 << bit))) return true;
              if (start.some((body, i) => index.sweptHits(body, end[i]!))) return false;
              if (cleared) cleared.ground |= 1 << bit;
              return true;
            });
          },
          routeWork: world.peddlerRouteWork,
          ordinary: (near) => world.ordinaryPeddlerBodies(life, near),
        },
        world.peddlerConfig,
        {
          dialogue: world.momentOptions?.dialogue,
          periods: world.momentOptions?.periods,
          emoji: world.emojiObserver,
        },
      );
      world.peddlers.set(life, population);
    }
    population.step(dt, { ...env, zoom, wet: life.scenes.raining }, life.population);
  }
  world.peddlerOrdinarySnapshot = undefined;
}
