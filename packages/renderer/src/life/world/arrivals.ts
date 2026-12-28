/** Traffic that drives in from outside, and what leaves. */
import { EXTENT, lngLatToTile, MERCATOR_METERS, tileToLngLat } from '../../raster/tile-space';
import { birthFits, outsideView, viewRect, type LifeViewContext } from '../births';
import { MAX_TILE_AGENTS, STALL, TRAIN } from '../config';
import { inTile, LifeLine } from '../geometry';
import { crossings, NEWCOMERS, type NewcomerWorld } from '../newcomers';
import type { LngLatBounds } from '../procession';
import { hashString, random } from '../random';
import { between, type Mover, onDuty } from '../tile/actors';
import { comesBy } from '../tile/drift';
import { arrive } from '../tile/population';
import { newcomer } from '../tile/spawn';
import type { TileLife } from '../tile/tile-life';
import { trapped } from '../tile/way-round';
import { runningTrains, secondsToView } from '../train-motion';
import { releaseEmergency } from './emergencies';
import type { LifeWorld } from './life-world';
import { RIM, STEP_MARGIN_M, type WorldGroundGuard } from './shapes';
import { dropVehicle, trainOwner } from './works';

/**
 * A vehicle that fixed obstacles have held for `STALL.terrainSeconds` (a mapped road narrower
 * than its traffic, say), or that the guard has refused every move for `STALL.anySeconds` (two
 * bodies locked together), would hold up everyone behind it for good. It leaves once nobody
 * can see it go. Waiting at a signal or in a queue isn't refused movement and doesn't count.
 */
export function retireStalled(world: LifeWorld) {
  const view = world.viewContext;
  if (!view) return;
  for (const life of world.tiles.values())
    for (let i = life.movers.length - 1; i >= 0; i--) {
      const m = life.movers[i]!;
      if (
        m.kind === 'vehicle' &&
        ((m.terrainWait ?? 0) >= STALL.terrainSeconds || (m.guardWait ?? 0) >= STALL.anySeconds) &&
        world.owns(life, m) &&
        outsideView(life, life.groundBodies(m), view, 0)
      ) {
        if (m.emergency) releaseEmergency(world, { life, mover: m });
        else {
          life.release(m);
          if (!m.service && !m.extra) world.newcomers.owe(m.rank);
        }
      }
    }
}

/**
 * Past the rim (`STEP_MARGIN_M`) nothing moves. A vehicle that gets there would stand until the
 * view comes nearer, and the next one on top of it: it leaves instead, as nobody can see it go,
 * and somebody else drives in, but for one that only drove away from somebody who helps.
 */
export function leaveRim(world: LifeWorld, life: TileLife, m: Mover, near: boolean) {
  if (onDuty(m) || m.train || world.inspection?.held(m) || world.inspection?.follows(m)) return;
  if (!world.owns(life, m) || !life.movers.includes(m)) return;
  dropVehicle(world, life, m);
  if (near && !m.extra) world.newcomers.owe(m.rank);
}

export function newcomerWorld(
  world: LifeWorld,
  bounds: LngLatBounds,
  guard: WorldGroundGuard,
  moves: ReadonlyMap<TileLife, (m: Mover) => boolean>,
): NewcomerWorld<TileLife> {
  const tiles = [...world.tiles.values()],
    margin = STEP_MARGIN_M - RIM.band - RIM.gap,
    drift = tiles[0]?.drift ?? 0;
  return {
    part: `${bounds.join()}/${[...world.tiles.keys()].join()}/${drift}`,
    pace: () => {
      let v = 0,
        wanted = 0;
      for (const life of tiles)
        for (const m of life.movers)
          if (m.kind === 'vehicle' && moves.get(life)?.(m)) {
            v += (m.v ?? m.speed) / life.perMeter;
            wanted += m.speed / life.perMeter;
          }
      return wanted ? v / wanted : 1;
    },
    ways: () =>
      tiles.flatMap((life) => {
        const rect = viewRect(life, { bounds, spawnMarginM: 0 }, margin),
          pm = life.perMeter,
          { geo } = life;
        const box = { x0: rect.x0 * pm, y0: rect.y0 * pm, x1: rect.x1 * pm, y1: rect.y1 * pm };
        return [...geo.kinds].flatMap((kind, line) =>
          kind > LifeLine.roadMinor || geo.navigationOnly?.[line]
            ? []
            : crossings(
                {
                  points: geo.coords,
                  first: geo.starts[line]!,
                  last: geo.starts[line + 1]! - 1,
                  oneway: geo.oneway?.[line] ?? 0,
                  kind: kind as LifeLine,
                },
                box,
              ).map((way) => ({ ...way, weight: way.weight * comesBy(kind, drift), life, line })),
        );
      }),
    enter: ({ life, line, distance, dir }, rank, rng) => {
      if (life.movers.length >= MAX_TILE_AGENTS) return false;
      const m = newcomer(life, line, distance, dir, rank, rng),
        room = NEWCOMERS.room * life.perMeter;
      if (
        !m ||
        !inTile(m) ||
        !world.owns(life, m) ||
        trapped(life, m) ||
        !life.junctionIndex.canSpawnVehicle(m) ||
        life.narrows?.inside(m) ||
        !outsideView(life, life.groundBodies(m), { bounds, spawnMarginM: 0 }, RIM.near) ||
        life.movers.some(
          (o) => o.kind === 'vehicle' && Math.abs(o.x - m.x) < room && Math.abs(o.y - m.y) < room,
        ) ||
        !guard(life, m)
      )
        return false;
      life.movers.push(m);
      return true;
    },
  };
}

/**
 * Puts a vehicle that comes in unseen into the traffic, if there is room for it where it is. `guard`:
 * the one of this step, for whoever has it, as it takes long to make another.
 */
export function comingIn(world: LifeWorld, guard?: WorldGroundGuard) {
  const context = {
    lives: [...world.tiles.values()],
    credit: 0,
    cursor: 0,
    owns: (life: TileLife, point: { x: number; y: number }) => world.owns(life, point),
    guard: () => (guard ??= world.groundGuard(0, undefined, undefined, true)),
    boatRoom: () => false,
  };
  // With `as`, it is somebody we know, who goes on from there.
  return (life: TileLife, mover: Mover, as = mover) => {
    if (!birthFits(context, life, mover, context.guard())) return false;
    life.movers.push(as === mover ? mover : Object.assign(as, mover));
    guard!(life, as);
    return true;
  };
}

/** Connected running routes share an arrival clock, including duplicated buffered lines. */
function arrivalRoutes(world: LifeWorld) {
  const tileKey = [...world.tiles.keys()].join('|');
  if (world.railTopology?.key === tileKey) return world.railTopology.routes;
  const lines: { life: TileLife; line: number; id: number; ends: string[] }[] = [];
  const ends = new Map<string, number>();
  const ids = new Map<number, number>();
  const parents: number[] = [];
  const root = (i: number): number => {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]!]!;
      i = parents[i]!;
    }
    return i;
  };
  for (const life of world.tiles.values())
    for (let line = 0; line < life.geo.kinds.length; line++) {
      if (life.geo.kinds[line] !== LifeLine.rail) continue;
      const id =
        life.geo.lineIds?.[line] ??
        hashString(`${life.tile.z}/${life.tile.x}/${life.tile.y}/${line}`);
      const endpoint = (v: number) => {
        // Quantize world Mercator coordinates at roughly one meter, independent of tile zoom.
        const scale = MERCATOR_METERS / (EXTENT * 2 ** life.tile.z);
        return `${Math.round((life.tile.x * EXTENT + life.geo.coords[v * 2]!) * scale)}/${Math.round((life.tile.y * EXTENT + life.geo.coords[v * 2 + 1]!) * scale)}`;
      };
      const entry = {
        life,
        line,
        id,
        ends: [endpoint(life.geo.starts[line]!), endpoint(life.geo.starts[line + 1]! - 1)],
      };
      const index = lines.length;
      parents.push(index);
      lines.push(entry);
      const same = ids.get(id);
      if (same !== undefined) parents[root(index)] = root(same);
      else ids.set(id, index);
      for (const key of entry.ends) {
        const other = ends.get(key);
        if (other !== undefined) parents[root(index)] = root(other);
        else ends.set(key, index);
      }
    }
  const routes = new Map<number, typeof lines>();
  lines.forEach((line, i) => {
    const key = root(i),
      route = routes.get(key);
    if (route) route.push(line);
    else routes.set(key, [line]);
  });
  world.railTopology = { key: tileKey, routes: [...routes.values()] };
  return world.railTopology.routes;
}

/**
 * A train that is asked for: the tracks it may come by, the place it is to come by, for how long it has
 * been looked for, s, and what comes of it: `slow` while another one is in its way.
 */
export type CalledTrain = {
  readonly ids: ReadonlySet<number>;
  readonly at: readonly [number, number];
  waits: number;
  answer?: 'comes' | 'slow' | 'none';
};
/**
 * Has a train come by the track nearest to a place soon, at any hour; or lets the one be it that is
 * about to come by anyway. Without a track nobody is asked.
 */
export function callTrain(world: LifeWorld, [lng, lat]: readonly [number, number]) {
  let best: { ids: ReadonlySet<number>; at: [number, number]; off: number } | undefined;
  for (const route of arrivalRoutes(world))
    for (const { life, line } of route) {
      const { geo, perMeter: pm } = life,
        p = lngLatToTile(life.tile, lng, lat),
        c = geo.coords;
      for (let v = geo.starts[line]!; v < geo.starts[line + 1]! - 1; v++) {
        const [ax, ay] = [c[v * 2]!, c[v * 2 + 1]!],
          [dx, dy] = [c[v * 2 + 2]! - ax, c[v * 2 + 3]! - ay],
          t = ((p.x - ax) * dx + (p.y - ay) * dy) / (dx * dx + dy * dy || 1),
          q = {
            x: ax + dx * Math.min(1, Math.max(0, t)),
            y: ay + dy * Math.min(1, Math.max(0, t)),
          },
          off = Math.hypot(p.x - q.x, p.y - q.y) / pm;
        if (off > (best?.off ?? TRAIN.called.reach) || !inTile(q) || !world.owns(life, q)) continue;
        best = { ids: new Set(route.map(({ id }) => id)), at: tileToLngLat(life.tile, q), off };
      }
    }
  if (!best) return;
  const { ids, at } = best;
  // Whoever clicks twice means the same one.
  let train = world.calledTrains.find((one) => [...ids].some((id) => one.ids.has(id)));
  if (!train) world.calledTrains.push((train = { ids, at, waits: 0 }));
  return { train, at };
}

export function stepArrivals(world: LifeWorld, dt: number) {
  const keep = new Set<string>();
  const lives = [...world.tiles.values()],
    view = world.viewContext,
    owns = trainOwner(world);
  if (view)
    for (const { life, m } of runningTrains(lives, owns)) {
      if (world.metTrains.has(m)) continue;
      world.metTrains.add(m);
      // One that starts out of sight and doesn't come by would only keep the next one waiting.
      if (
        outsideView(life, life.birthBodies(m), view, view.spawnMarginM) &&
        secondsToView(lives, life, m, view, owns) === Infinity
      )
        life.release(m);
    }
  const known = [...world.arrivals];
  for (const route of arrivalRoutes(world)) {
    const ids = new Set(route.map((r) => r.id));
    const key = [...ids].sort((a, b) => a - b).join('/');
    keep.add(key);
    let clock = world.arrivals.get(key);
    if (!clock) {
      const rng = random(hashString(key) ^ 0x47bd5c31);
      // A step to the side only adds some track to a route, or takes some off.
      const same = known.find(([other]) => other.split('/').some((id) => ids.has(+id)))?.[1];
      const left = between(rng, view ? TRAIN.first : TRAIN.arrivals);
      world.arrivals.set(key, (clock = same ? { ...same } : { rng, left, occupied: false }));
    }
    const called = world.calledTrains.find((one) => [...ids].some((id) => one.ids.has(id)));
    const running =
      ({ life, line }: (typeof route)[number]) =>
      (m: Mover) =>
        !!m.train && m.line === line && world.owns(life, m);
    if (called) {
      for (const one of route)
        for (const m of one.life.movers.filter(running(one))) {
          // The one that is about to come by is the one. One that is out of sight and stays there makes
          // way for it, and whoever is in view goes first.
          if (passesBy(world, lives, one.life, m, called.at)) meets(world, called, 'comes');
          else if (view && inSightSoon(world, lives, one.life, m, view)) called.answer = 'slow';
          else one.life.release(m);
        }
    }
    const occupied = route.some((one) => one.life.movers.some(running(one)));
    if (occupied) {
      clock.occupied = true;
      continue;
    }
    if (clock.occupied) {
      clock.left = between(clock.rng, TRAIN.arrivals);
      clock.occupied = false;
    }
    clock.left = called ? 0 : clock.left - dt * (world.lastLevels?.train ?? 1);
    if (clock.left > 0) continue;
    // Try the longest track fragments first; short isolated tracks cannot hold a train.
    const meters = (r: (typeof route)[number]) => r.life.lineLength(r.line) / r.life.perMeter;
    const ordered = [...route].sort((a, b) => meters(b) - meters(a) || a.id - b.id);
    const { rng } = clock;
    const arrives = (suits?: (life: TileLife, m: Mover) => boolean) =>
      ordered.some(({ life, line }) =>
        arrive(
          life,
          line,
          rng,
          world.covers.has(life) ? (m) => world.owns(life, m) : undefined,
          suits && ((m) => suits(life, m)),
        ),
      );
    const [soonest, latest] = (called ? TRAIN.called : TRAIN).approach;
    let comes = false;
    // It comes from out of sight and through the view, wherever the track runs through that.
    const arrived = view
      ? arrives((life, m) => {
          const seconds = secondsToView(lives, life, m, view, owns);
          comes ||= seconds < Infinity;
          return seconds >= soonest && seconds <= latest;
        }) ||
        // Or whichever comes through it at all: nobody needs one that doesn't. One that was called looks
        // round for a while first, so as to be there soon.
        (comes &&
          !(called && called.waits < TRAIN.called.picky) &&
          arrives((life, m) => secondsToView(lives, life, m, view, owns) < Infinity))
      : arrives();
    clock.left = arrived ? between(clock.rng, TRAIN.arrivals) : 10;
    clock.occupied = arrived;
    if (called && arrived) meets(world, called, 'comes');
    else if (called && (called.waits += dt) > TRAIN.called.patience) meets(world, called, 'none');
  }
  for (const key of world.arrivals.keys()) if (!keep.has(key)) world.arrivals.delete(key);
}

/** What comes of one that was called for is settled. */
function meets(world: LifeWorld, called: CalledTrain, answer: 'comes' | 'none') {
  // Whoever was told that it takes a while has had an answer.
  called.answer = answer;
  world.calledTrains = world.calledTrains.filter((one) => one !== called);
}
/** Whether a train is on a place by the track, or comes by there before long. */
function passesBy(
  world: LifeWorld,
  lives: readonly TileLife[],
  life: TileLife,
  m: Mover,
  [lng, lat]: readonly [number, number],
): boolean {
  // The place is a view of its own, so small that whatever runs through it runs over it.
  const by = TRAIN.called.by / 111_320;
  const bounds: LifeViewContext['bounds'] = [lng - by, lat - by, lng + by, lat + by];
  return inSightSoon(world, lives, life, m, { bounds, spawnMarginM: 0 });
}
/** Whether a train can be seen, or is going to be. */
function inSightSoon(
  world: LifeWorld,
  lives: readonly TileLife[],
  life: TileLife,
  m: Mover,
  view: LifeViewContext,
): boolean {
  return (
    !outsideView(life, life.birthBodies(m), view, view.spawnMarginM) ||
    secondsToView(lives, life, m, view, trainOwner(world)) < Infinity
  );
}
