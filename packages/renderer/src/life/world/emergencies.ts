/** Ambulances and patrols: whose they are, and where they set out. */
import { type EmergencyData, isEmergencyData } from '@atlas/shared';
import { lngLatToTile, tileToLngLat } from '../../raster/tile-space';
import { BIRTHS, entryDistances, standsOutside } from '../births';
import { MAX_TILE_AGENTS, spawnRules } from '../config';
import { EMERGENCY, emergencyCraft } from '../emergency';
import {
  EmergencyDispatch,
  type EmergencyOwner,
  type EmergencyRequest,
} from '../emergency-dispatch';
import { EmergencyRouter } from '../emergency-network';
import { inTile, type LifeLine } from '../geometry';
import type { LngLatBounds } from '../procession';
import { hashString } from '../random';
import { type Mover, NO_MOVERS, viewIn } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import { VEHICLES } from '../vehicles';
import { comingIn } from './arrivals';
import type { LifeWorld } from './life-world';

export function emergencyOwners(world: LifeWorld): EmergencyOwner[] {
  const owners: EmergencyOwner[] = [];
  // Asked in every step, of everybody there is: few of them are any.
  const add = (life: TileLife, mover: Mover) => {
    if (mover.emergency && !owners.some((o) => o.mover === mover)) owners.push({ life, mover });
  };
  const look = (life: TileLife) => {
    for (const m of life.movers) add(life, m);
    for (const m of life.suppressedGround?.movers.hidden ?? NO_MOVERS) add(life, m);
    for (const { mover } of life.pending) add(life, mover);
  };
  for (const life of world.tiles.values()) look(life);
  for (const { life } of world.retired.values()) look(life);
  return owners;
}

/** Where things move: within `margin` tile units of the view, and `inset` less than 120 m of help. */
export function activityNear(
  world: LifeWorld,
  life: TileLife,
  bounds: LngLatBounds | undefined,
  margin: number,
  inset = 0,
) {
  const ordinary = viewIn(life.tile, bounds, margin);
  if (!world.emergencyDispatch || !world.emergencyRegions?.length) return ordinary;
  const centers = world.emergencyRegions.map((p) => lngLatToTile(life.tile, ...p)),
    radius = 120 * life.perMeter - inset;
  if (radius < 0) return ordinary;
  // Asked of everybody many times in a step, so without a function for each place.
  return (x: number, y: number) => {
    if (ordinary(x, y)) return true;
    for (let i = 0; i < centers.length; i++) {
      const dx = x - centers[i]!.x,
        dy = y - centers[i]!.y;
      if (dx * dx + dy * dy <= radius * radius) return true;
    }
    return false;
  };
}

export function releaseEmergency(world: LifeWorld, { life, mover }: EmergencyOwner) {
  takeAway(world, life, mover);
  world.emergencyDispatch?.release(mover);
}

export function takeAway(world: LifeWorld, life: TileLife, mover: Mover) {
  world.junctions.release(mover);
  world.inspection?.forgetOwner(mover, world.clock);
  life.release(mover);
}

/** `LifeWorld.setEmergency`. */
export function setEmergency(world: LifeWorld, data?: EmergencyData) {
  const lives = [
    ...world.tiles.values(),
    ...[...world.retired.values()].map((entry) => entry.life),
  ];
  for (const life of lives) {
    for (const mover of [...life.residentMovers()])
      if (mover.emergency) {
        world.junctions.release(mover);
        world.inspection?.forgetOwner(mover, world.clock);
        life.release(mover);
      }
    for (let i = life.pending.length - 1; i >= 0; i--)
      if (life.pending[i]!.mover.emergency) life.pending.splice(i, 1);
  }
  const config = world.emergencyConfig;
  world.emergencyRouter = undefined;
  world.emergencyDispatch = undefined;
  world.emergencyRegions = undefined;
  if (
    config &&
    (config.ambulance?.max || config.police?.max || config.fire?.max) &&
    data &&
    isEmergencyData(data)
  ) {
    const router = new EmergencyRouter(data);
    if (
      router.network.nodes.length &&
      router.network.edges.length &&
      (!config.ambulance?.max ||
        router.network.targets.some((target) => target.kind === 'hospital')) &&
      (!config.police?.max || router.network.targets.some((target) => target.kind === 'police')) &&
      (!config.fire?.max ||
        (router.network.targets.some((target) => target.kind === 'fire') &&
          router.network.targets.some((target) => target.kind === 'building')))
    )
      world.emergencyRouter = router;
  }
  for (const life of lives) life.emergencyRouter = world.emergencyRouter;
  if (config && world.emergencyRouter)
    world.emergencyDispatch = new EmergencyDispatch(config, world.emergencyRouter);
}

export function retainCrossingClaims(world: LifeWorld) {
  if (world.crossingReservations.empty) return;
  const active = new Set<string>();
  for (const life of world.tiles.values()) {
    if (!life.crossingWaits.records.length) continue;
    for (const owner of life.movers) {
      const wait = owner.crossingWait?.waiting;
      if (wait && world.owns(life, owner)) active.add(wait.owner);
    }
    for (const owner of life.gatherers) {
      const wait = owner.crossingWait?.waiting;
      if (wait && world.owns(life, owner)) active.add(wait.owner);
    }
  }
  world.crossingReservations.retain(active);
}

/** Admit complete bodies against freshly accepted ordinary births and prior dispatches. */
export function spawnEmergency(
  world: LifeWorld,
  request: EmergencyRequest,
): EmergencyOwner | undefined {
  const view = world.viewContext,
    router = world.emergencyRouter;
  if (!view || !router) return;
  const { kind, run, attempt, station } = request,
    craft = emergencyCraft(kind),
    spec = VEHICLES[craft];
  const seed = hashString(`${kind}/${run}/${attempt}`),
    candidates: (EmergencyOwner & { stationEntry: boolean })[] = [];
  const path =
    kind === 'fire' && station && request.target
      ? router.path(router.targets.get(station)!.at, request.target)
      : undefined;
  for (const life of [...world.tiles.values()].sort(
    (a, b) => a.tile.z - b.tile.z || a.tile.x - b.tile.x || a.tile.y - b.tile.y,
  )) {
    if (life.population >= MAX_TILE_AGENTS) continue;
    for (let line = 0; line < life.geo.kinds.length; line++) {
      const rule = spawnRules[life.geo.kinds[line]! as LifeLine].find((r) => r.kind === 'vehicle');
      if (!rule) continue;
      for (const dir of [1, -1] as const) {
        if (life.geo.oneway?.[line] && life.geo.oneway[line] !== dir) continue;
        const baseSpeedMps =
          (rule.speed[0] + ((rule.speed[1] - rule.speed[0]) * seed) / 0x1_0000_0000) * spec.speed;
        const m: Mover = {
          kind: 'vehicle',
          vehicle: craft,
          line,
          dir,
          from: life.geo.starts[line]!,
          d: 0,
          speed: baseSpeedMps * life.perMeter,
          v: 0,
          paint: kind === 'ambulance' ? 11 : kind === 'police' ? 5 : 3,
          lane: 0,
          pause: 0,
          rank: 0,
          x: 0,
          y: 0,
          hx: 1,
          hy: 0,
          routing: { seed, turns: 0 },
          emergency: {
            id: `${kind}/${run}`,
            kind,
            phase: kind === 'police' ? 'patrol' : 'responding',
            lights: kind !== 'police',
            baseSpeedMps,
            remaining: 0,
            offscreen: 0,
            run,
            ...(station && { station }),
            ...(request.target && { target: request.target }),
          },
        };
        const distances = entryDistances(
          life,
          m,
          view,
          Math.max(BIRTHS.margin, view.spawnMarginM) + spec.length / 2 + 1,
        );
        if (station) {
          const target = router.targets.get(station)!;
          if (life.geo.lineIds?.[line] === hashString(target.road)) {
            const p = lngLatToTile(life.tile, ...target.at),
              c = life.geo.coords;
            let along = 0;
            for (let v = life.geo.starts[line]!; v < life.geo.starts[line + 1]! - 1; v++) {
              const ax = c[v * 2]!,
                ay = c[v * 2 + 1]!,
                dx = c[v * 2 + 2]! - ax,
                dy = c[v * 2 + 3]! - ay,
                length = Math.hypot(dx, dy);
              const t = length
                ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / length ** 2))
                : 0;
              if (Math.hypot(p.x - ax - t * dx, p.y - ay - t * dy) <= 3 * life.perMeter)
                distances.unshift({ line, distance: along + t * length });
              along += length;
            }
          }
        }
        for (const entrance of distances) {
          const candidate = life.placeSeed({ ...m, line: entrance.line }, entrance.distance);
          if (
            !candidate ||
            !inTile(candidate) ||
            !world.owns(life, candidate) ||
            !standsOutside(life, candidate, view, Math.max(BIRTHS.margin, view.spawnMarginM))
          )
            continue;
          const point = tileToLngLat(life.tile, candidate),
            heading = [candidate.hx, candidate.hy] as const;
          if (kind === 'ambulance') {
            const route = router.routeAt(point, 'hospital', heading);
            if (!route || route.cost < EMERGENCY.approachM) continue;
            candidate.emergency = { ...candidate.emergency!, target: route.target.id };
          } else if (
            kind === 'fire' &&
            (!path?.length ||
              !router
                .positions(point, heading)
                .some((p) =>
                  path.some(
                    (leg) =>
                      leg.edge === p.edge &&
                      leg.dir === p.dir &&
                      (p.t - leg.fromT) * p.dir >= -0.03 &&
                      (leg.toT - p.t) * p.dir >= -0.03,
                  ),
                ))
          )
            continue;
          if (
            kind === 'fire' &&
            (router.routeAt(point, request.target!, heading)?.cost ?? 0) < EMERGENCY.approachM
          )
            continue;
          candidates.push({
            life,
            mover: candidate,
            stationEntry:
              !!station &&
              Math.hypot(
                ...(() => {
                  const p = lngLatToTile(life.tile, ...router.targets.get(station)!.at);
                  return [candidate.x - p.x, candidate.y - p.y] as [number, number];
                })(),
              ) <=
                3 * life.perMeter,
          });
        }
      }
    }
  }
  if (!candidates.length) return;
  const preferred = candidates.filter((c) => c.stationEntry),
    choices = preferred.length
      ? [...preferred, ...candidates.filter((c) => !c.stationEntry)]
      : candidates;
  const comeIn = comingIn(world);
  for (let i = 0; i < Math.min(32, choices.length); i++) {
    const owner = choices[(preferred.length ? i : seed + i) % choices.length]!;
    if (comeIn(owner.life, owner.mover)) return owner;
  }
}
