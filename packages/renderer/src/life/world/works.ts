/** Works and accidents in the streets, as the world sees them. */
import { lngLatToTile, tileToLngLat } from '../../raster/tile-space';
import { outsideView } from '../births';
import type { CrashesWorld } from '../crashes';
import type { Depot } from '@atlas/shared';
import type { DepotWorld } from '../depot';
import { inTile } from '../geometry';
import { nearTracks } from '../lifting';
import { NARROWS, type NarrowWorld } from '../narrows';
import { type Point, PolygonIndex } from '../occupancy';
import type { LngLatBounds } from '../procession';
import type { Mover } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import { trapped } from '../tile/way-round';
import type { VisibleAgent } from '../visible-agent';
import { WorksCues } from '../works-cues';
import { comingIn } from './arrivals';
import { activityNear, releaseEmergency } from './emergencies';
import type { LifeWorld } from './life-world';
import { STEP_MARGIN_M } from './shapes';

/** How somebody comes back into the traffic: right in their lane, with nothing left of what they were at. */
const STRAIGHT = {
  ...{ rank: 0, pause: 0, waiting: 0, terrainWait: 0, guardWait: 0 },
  ...{ entered: undefined, curveCorner: undefined, curveLengthM: undefined },
  ...{ roadShift: undefined, roadSteering: undefined, roadBackoff: undefined, roadYaw: undefined },
  ...{ lat: undefined, latYaw: undefined, laneSignal: undefined, maneuver: undefined },
} satisfies Partial<Mover>;

export function narrowWorld(
  world: LifeWorld,
  shown: boolean,
  drop: (life: TileLife, m: Mover) => void,
  bounds?: LngLatBounds,
): NarrowWorld {
  const tiles = [...world.tiles.values()],
    near = new Map(
      tiles.map((life) => [life, activityNear(world, life, bounds, STEP_MARGIN_M * life.perMeter)]),
    );
  return {
    clock: world.clock,
    tiles,
    owns: (life, p) => world.owns(life, p),
    shown,
    out: (life, m) => world.onFoot.out(life, m),
    moves: (life, m) => near.get(life)!(m.x, m.y),
    unseen: (life, body) =>
      life.present < NARROWS.unseen ||
      (!!world.viewContext && outsideView(life, [body], world.viewContext, 0)),
    leaps: !!world.works?.leaps,
    afloat: (life, at, reach) => world.rescue.near(life, at, reach),
    drop: (life, m) => {
      if (world.inspection?.held(m) || world.inspection?.follows(m)) return;
      drop(life, m);
    },
  };
}

/** The street goes on without a vehicle that nobody sees leave it. */
export function dropVehicle(world: LifeWorld, life: TileLife, m: Mover) {
  world.junctions.release(m);
  if (m.emergency) releaseEmergency(world, { life, mover: m });
  else life.release(m);
}

/** Where the streets are narrow now, which vehicles keep out of (`trafficClosure`). */
export function narrowIndex(world: LifeWorld): PolygonIndex | undefined {
  const terrain = world.groundTerrain,
    { version } = world.narrows;
  if (!world.narrows.size || !terrain?.ref) return;
  if (world.narrowRings?.terrain !== terrain || world.narrowRings.version !== version) {
    const { ref } = terrain,
      index = new PolygonIndex();
    for (const ring of world.narrows.rings())
      index.add([
        ring.map(([lng, lat]) => {
          const q = lngLatToTile(ref.tile, lng, lat);
          return { x: q.x / ref.perMeter, y: q.y / ref.perMeter };
        }),
      ]);
    world.narrowRings = { terrain, version, index };
  }
  return world.narrowRings.index;
}

export function crashWorld(world: LifeWorld): CrashesWorld {
  /** Whoever is out of the traffic, and in which tile they were. */
  const lent = new WeakMap<Mover, TileLife>();
  return {
    ...{
      tiles: world.tiles,
      narrows: world.narrows,
      outings: world.outings,
      service: world.service,
    },
    owns: (life, p) => world.owns(life, p),
    closes: (life) => world.closes(life),
    busy: () => world.fire.busy,
    view: () => world.viewContext,
    free: (life, m) =>
      world.owns(life, m) &&
      life.visibleMover(m, world.lastLevels, world.lastCrowd) &&
      !m.emergency &&
      !m.siren &&
      !m.offRoad &&
      !m.maneuver &&
      !m.swing &&
      !m.lat &&
      !life.scenes.held(m) &&
      !life.scenes.services.has(m) &&
      !world.stalled.lookOf(m) &&
      !world.still.has(m) &&
      !world.inspection?.held(m),
    roofed: (life, at) => {
      const terrain = world.groundTerrain,
        frame = terrain?.origins.get(life);
      if (!terrain || !frame) return false;
      const { scale } = frame,
        [x, y] = [frame.x + at.x * scale, frame.y + at.y * scale];
      return terrain.blocked.hits([{ x, y, hx: 1, hy: 0, length: 0.1, width: 0.1 }]);
    },
    clear: (life, at, near) =>
      openGround(world, life, at, 2 * near - 0.2, true) && openGround(world, life, at, 0.3),
    joins: (life, m, line, dir, at) => {
      const { perMeter: pm } = life,
        along = dir === 1 ? at * pm : life.lineLength(line) - at * pm,
        trial = life.placeSeed({ ...m, line, dir }, along),
        terrain = world.groundTerrain;
      if (!trial || !inTile(trial) || !world.owns(life, trial) || trapped(life, trial))
        return false;
      if (!life.junctionIndex.canSpawnVehicle(trial) || life.narrows?.inside(trial)) return false;
      const frame = terrain?.origins.get(life);
      return (
        !frame ||
        !life.groundBodies(trial).some(({ x, y, length, width, ...way }) => {
          const { scale } = frame,
            body = { ...way, x: frame.x + x * scale, y: frame.y + y * scale };
          const there = [{ ...body, length: length * scale, width: width * scale }];
          return terrain!.blocked.hits(there) || terrain!.vehicleBlocked.hits(there);
        })
      );
    },
    takeOver: (life, m) => {
      lent.set(m, life);
      world.takeOff(life, m);
    },
    forget: (m) => {
      world.inspection?.forgetOwner(m, world.clock);
    },
    handBack: (life, m, line, dir, at, v, guard) => {
      const { perMeter: pm } = life,
        along = dir === 1 ? at * pm : life.lineLength(line) - at * pm,
        trial = life.placeSeed({ ...m, line, dir }, along);
      if (!trial || !inTile(trial) || !world.owns(life, trial)) return false;
      // Where it was going to go it still goes, unless its tile has changed.
      const { next, junctionRoute, routing } = m;
      if (lent.get(m) === life && m.line === line && m.dir === dir)
        Object.assign(trial, { next, junctionRoute, routing });
      Object.assign(trial, STRAIGHT, { v: v * pm });
      return comingIn(world, guard)(life, trial, m);
    },
  };
}

/** Who in the streets needs a truck of the roads department, and all else that has to do with it. */
export function depotWorld(world: LifeWorld, { serves, id }: Depot): DepotWorld {
  return {
    ...crashWorld(world),
    service: world.service,
    *calls() {
      // The power company's trucks are sent by whoever mends a line (life/line-repair.ts).
      if (serves) return;
      // Of two yards for the roads only the first one answers, or two trucks would come.
      if (world.depots.find(({ depot }) => !depot.serves)?.depot.id !== id) return;
      yield* world.branches.calls();
      if (world.works) yield* world.works.calls();
    },
    tell: ({ id, hauls }, truck) => {
      if (hauls === 'branches') world.branches.tell(id, truck);
    },
  };
}

export function clearWorksCues(world: LifeWorld) {
  world.worksCues?.clear();
  world.worksCues = undefined;
}

/** Adds what the works have in view once all others are there, and then the bubbles round them. */
export function withWorks(
  world: LifeWorld,
  agents: VisibleAgent[],
  zoom: number,
  bounds: LngLatBounds | undefined,
  owners: ReadonlyMap<object, VisibleAgent> | undefined,
) {
  const { works, crash, greeting, worksEnv: env, clock } = world;
  const from = agents.length;
  works?.show(agents, zoom, bounds);
  world.orders?.show(agents, zoom, bounds);
  const cast = crash?.show(agents, zoom, bounds, clock, (m, agent) => {
    const one = world.inspection?.present(m, agent) ?? agent;
    world.tapSources?.present(m, one);
    return one;
  });
  // `owners` are there from where bubbles are.
  const talks =
    owners &&
    env &&
    (works ||
      world.orders ||
      greeting ||
      crash?.any ||
      world.landfills?.length ||
      world.depots.length ||
      world.docks?.length ||
      world.buildings?.length);
  if (talks)
    world.worksCues ??= new WorksCues(
      works?.config,
      world.momentOptions,
      world.emojiMemory,
      world.emojiObserver,
    );
  const present = (owner: object, agent: VisibleAgent) => {
    const one = world.inspection?.present(owner, agent) ?? agent;
    world.tapSources?.present(owner, one);
    return one;
  };
  const talk = talks ? { lines: world.worksCues!.lines, emoji: world.emojiObserver } : undefined;
  for (const place of [
    ...(world.landfills ?? []),
    ...(world.docks ?? []),
    ...(world.buildings ?? []),
  ])
    place.show(agents, zoom, bounds, present, talk);
  for (const depot of world.depots) depot.show(agents, zoom, bounds, present, talk, owners);
  if (!talks || !world.worksCues) return;
  crash?.speak(
    (one) => cast!.get(one) ?? owners.get(one),
    world.worksCues.lines,
    world.emojiObserver,
  );
  const wavers = greeting?.wavers();
  const flying = !!works?.flying;
  world.worksCues.show(
    {
      ...{ agents, from, owners, wavers, flying, bounds, clock, env },
      ...(cast?.size && { accident: new Set(cast.values()) }),
    },
    world.tapSources,
  );
}

export function trainOwner(world: LifeWorld) {
  return world.mixedZoom ? (life: TileLife, p: Point) => world.owns(life, p) : undefined;
}

/**
 * Where in a tile, in its meters, there is a space so wide for someone to stand: on no track, wall
 * or water, and on no street unless they may be there.
 */
export function openGround(
  world: LifeWorld,
  life: TileLife,
  at: Point,
  wide = 1.05,
  street = false,
): boolean {
  const terrain = world.groundTerrain,
    frame = terrain?.origins.get(life);
  const p = { x: at.x * life.perMeter, y: at.y * life.perMeter };
  if (!terrain || !frame || !inTile(p) || !world.owns(life, p)) return false;
  if (world.works?.fenced(life, at)) return false;
  if (world.buildings?.some((building) => building.covers(tileToLngLat(life.tile, p))))
    return false;
  const side = wide * frame.scale;
  const { x, y } = { x: frame.x + at.x * frame.scale, y: frame.y + at.y * frame.scale };
  const body = [{ x, y, hx: 1, hy: 0, length: side, width: side }];
  const { blocked, water, seasonal, roadAccess } = terrain;
  return (
    ![blocked, water, seasonal].some((index) => index.hits(body)) &&
    (street || !roadAccess.roads.hits(body)) &&
    !nearTracks(life, at)
  );
}

/** Takes someone off the map once nobody sees them; true when they are gone. */
export function dismiss(world: LifeWorld, m: Mover): boolean {
  for (const life of [...world.tiles.values(), ...[...world.retired.values()].map((r) => r.life)]) {
    const waits = life.pending.findIndex(({ mover }) => mover === m);
    if (waits >= 0) life.pending.splice(waits, 1);
    if (!life.movers.includes(m)) continue;
    const view = world.viewContext;
    if (!view || !outsideView(life, life.groundBodies(m), view, 0)) return false;
    world.takeOff(life, m);
    return true;
  }
  return ![...world.lifted].some(({ mover }) => mover === m);
}
