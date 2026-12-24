/** A street for trying `narrows.ts` on: one straight road, and traffic that keeps coming from both ends. */
import { metersPerUnit, tileToLngLat, type TileAddress } from '../../raster/geometry';
import { lngLatToTile } from '../../raster/tile-space';
import { activityLevels } from '../config';
import { LifeBuilder, LifeLine, type LifeGeometry } from '../geometry';
import type { Narrow } from '../narrows';
import { bodiesOverlap, type Body } from '../occupancy';
import type { LngLatBounds } from '../procession';
import { LifeWorld, type Mover, type TileLife } from '../simulate';
import { VEHICLES, type CraftType } from '../vehicles';
import { worldTiles } from './scenarios';

export const streetTile = { z: 16, x: 55192, y: 30266 };
export const streetPm = 1 / metersPerUnit(streetTile);
/** Where the street runs, from west to east through the middle of the tile, tile units. */
export const STREET = { y: 2048, middle: 2048 } as const;

/** `x` m east of the middle of the street and `y` m south of its center line, in tile units. */
export const spot = (x: number, y = 0) => ({
  x: STREET.middle + x * streetPm,
  y: STREET.y + y * streetPm,
});
/** The same as [lng, lat]. */
export const place = (x: number, y = 0): [number, number] => tileToLngLat(streetTile, spot(x, y));

const inTileOf = (tile: TileAddress, p: { x: number; y: number }) =>
  tile === streetTile ? p : lngLatToTile(tile, ...tileToLngLat(streetTile, p));

/** One straight road, and `more` on the same tile. */
export function streetGeometry({
  width = 6,
  ends = [-160, 160],
  kind = LifeLine.roadMinor,
  oneway = 0,
  tile = streetTile,
  more,
}: {
  width?: number;
  /** From where to where, m east of the middle. */
  ends?: [number, number];
  kind?: LifeLine;
  oneway?: 0 | 1 | -1;
  /** The tile to put it in, for the same street at another zoom. */
  tile?: TileAddress;
  more?: (b: LifeBuilder) => void;
} = {}): LifeGeometry {
  const b = new LifeBuilder();
  b.line(
    ends.map((x) => inTileOf(tile, spot(x))),
    kind,
    width,
    7,
    oneway,
  );
  more?.(b);
  return b.finish();
}

export function streetWorld(geo = streetGeometry(), tile = streetTile, inspected = false) {
  const world = new LifeWorld(undefined, undefined, undefined, inspected);
  world.sync([{ key: 'street', tile, life: geo }]);
  const life = worldTiles(world).get('street')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.flocks.length = life.scenes.sites.length = 0;
  const center = place(0);
  world.visible(18, activityLevels(1), center);
  return { world, life, center };
}

/** One step at noon of a dry day. With `bounds`, whoever is far out of them stands still. */
export const stepStreet = (world: LifeWorld, dt = 0.05, bounds?: LngLatBounds) =>
  world.step(dt, undefined, 18, bounds, undefined, { minutes: 720, rain: 0 });

/** Something 8 m long over the south lane, unless told otherwise. */
export const inTheWay = (more: Partial<Narrow> = {}): Narrow => ({
  id: 'pit',
  at: place(0),
  heading: [1, 0],
  length: 8,
  across: [0.3, 3],
  ...more,
});

/** A vehicle `at` m from the middle of the street, driving east (1) or west. */
export function driver(
  life: TileLife,
  vehicle: CraftType,
  at: number,
  dir: 1 | -1,
  speed = 8,
  more: Partial<Mover> = {},
): Mover {
  const x = STREET.middle + at * streetPm,
    [from, to] = [life.geo.starts[0]!, life.geo.starts[1]! - 1],
    start = dir === 1 ? from : to;
  const { speed: pace, maxSpeed = Infinity } = VEHICLES[vehicle];
  const v = Math.min(speed * pace, maxSpeed) * streetPm;
  return {
    kind: 'vehicle',
    vehicle,
    line: 0,
    from: start,
    dir,
    d: Math.abs(x - life.geo.coords[start * 2]!),
    speed: v,
    v,
    paint: 0,
    lane: 0.5,
    pause: 0,
    rank: 0,
    x,
    y: STREET.y,
    hx: dir,
    hy: 0,
    ...more,
  };
}

/** Where a vehicle is, m east of the middle, and how far south of the center line. */
export const placeOf = (life: TileLife, m: Mover) => {
  const p = life.pose(m);
  return {
    x: (p.x - STREET.middle) / streetPm,
    y: (p.y - STREET.y) / streetPm,
    hx: p.hx,
    hy: p.hy,
  };
};

/** How far a body reaches into a box, in m from the middle of the street. */
export function reachesInto(body: Body, [x0, x1]: number[], [y0, y1]: number[]) {
  return bodiesOverlap(
    body,
    {
      x: (x0! + x1!) / 2,
      y: (y0! + y1!) / 2,
      hx: 1,
      hy: 0,
      length: x1! - x0!,
      width: Math.abs(y1! - y0!),
    },
    0,
  );
}

type Traffic = {
  seconds?: number;
  hz?: number;
  /** One comes from either side this often, s, where there is room for it. */
  every?: number;
  kinds?: CraftType[];
  /** How far from the middle they come in and go out, m. */
  edge?: number;
  ways?: (1 | -1)[];
  lanes?: number[];
  /** Called before each step. */
  tick?: (time: number) => void;
};

/**
 * Traffic from both ends for `seconds`: a vehicle every `every` s on either side while there is room
 * for it, of the `kinds` in turn. Throws as soon as anyone does what nobody may.
 */
export function trafficThrough(
  world: LifeWorld,
  life: TileLife,
  narrow: Narrow,
  {
    seconds = 180,
    hz = 30,
    every = 6,
    kinds = ['car', 'motorcycle', 'tricycle', 'jeepney', 'truck', 'bus', 'bicycle'],
    edge = 150,
    ways = [1, -1],
    tick,
    lanes = [0.5],
  }: Traffic = {},
) {
  const through = { east: 0, west: 0 };
  // `sideways` is how fast anyone moves over, m/s, other than to overtake.
  let longest = 0,
    turns = 0,
    turn: number | undefined,
    sideways = 0,
    born = 0;
  const waits = new Map<Mover, number>(),
    last = new Map<Mover, { x: number; y: number }>(),
    next = [0, every / 2];
  const middle = (lngLatToTile(streetTile, ...narrow.at).x - STREET.middle) / streetPm;
  const ring = [
    [middle - narrow.length / 2, middle + narrow.length / 2],
    narrow.across.map((right) => right * narrow.heading[0]),
  ];
  const dt = 1 / hz;
  for (let step = 0; step < seconds * hz; step++) {
    const time = step * dt;
    ways.forEach((dir, i) => {
      if (time < next[i]!) return;
      const ahead = life.movers.filter((m) => m.dir === dir);
      if (ahead.some((m) => dir * placeOf(life, m).x < -edge + 25)) return;
      // Nobody comes out of nowhere right before someone who overtakes.
      if (life.movers.some((m) => m.maneuver && m.dir !== dir && dir * placeOf(life, m).x < 0))
        return;
      const vehicle = kinds[born % kinds.length]!;
      life.movers.push(
        driver(life, vehicle, -dir * edge, dir, 7 + (born % 4), {
          lane: lanes[born % lanes.length]!,
          rank: (born * 0.37) % 0.9,
        }),
      );
      born++;
      next[i] = time + every;
    });
    tick?.(time);
    stepStreet(world, dt);
    const state = world.narrows.get(narrow.id);
    if (state?.placed && state.turn && state.turn !== turn) {
      turn = state.turn;
      turns++;
    }
    const bodies: { m: Mover; body: Body }[] = [];
    for (const m of [...life.movers]) {
      const p = placeOf(life, m),
        { length, width } = VEHICLES[m.vehicle!];
      const was = last.get(m);
      last.set(m, p);
      if (was) {
        const moved = Math.hypot(p.x - was.x, p.y - was.y) / dt;
        if (!m.maneuver) sideways = Math.max(sideways, Math.abs(p.y - was.y) / dt);
        // Whoever overtakes drives faster than anyone comes in.
        if (moved > 16) throw new Error(`${m.vehicle} jumps at ${time.toFixed(2)} s: ${moved} m/s`);
      }
      if (m.dir * p.x > edge) {
        if (m.dir === 1) through.east++;
        else through.west++;
        life.release(m);
        continue;
      }
      const wait = (m.v ?? 0) < 0.3 * streetPm ? (waits.get(m) ?? 0) + dt : 0;
      waits.set(m, wait);
      longest = Math.max(longest, wait);
      bodies.push({ m, body: { ...p, length, width } });
    }
    if (state?.placed)
      for (const { m, body } of bodies)
        if (reachesInto(body, ring[0]!, ring[1]!))
          throw new Error(`${m.vehicle} is in it at ${time.toFixed(2)} s, ${JSON.stringify(body)}`);
    for (let i = 0; i < bodies.length; i++)
      for (let j = i + 1; j < bodies.length; j++)
        if (bodiesOverlap(bodies[i]!.body, bodies[j]!.body, 0))
          throw new Error(
            `${bodies[i]!.m.vehicle} runs into ${bodies[j]!.m.vehicle} at ${time.toFixed(2)} s`,
          );
  }
  return { through, longest, turns, sideways, left: life.movers.length };
}
