/** Empty streets for vehicles the city sends to work: a grid of blocks, or whatever lines one gives. */
import type { RuntimeRides } from '@atlas/shared';
import { EXTENT, metersPerUnit, tileToLngLat } from '../../raster/geometry';
import { LifeBuilder, LifeLine } from '../geometry';
import type { MomentOptions } from '../moments-host';
import { hashString } from '../random';
import type { ServiceOrder, ServiceRun, ServiceStop } from '../service-vehicles';
import { LifeWorld, type LifeTile, type Mover } from '../simulate';
import type { TileId } from '../../tiles';
import { worldTiles } from './scenarios';

export const home: TileId = { z: 16, x: 55192, y: 30266 };
export const homePm = 1 / metersPerUnit(home);
type P = readonly [x: number, y: number];
/** Streets by their points, m from the corner of `home`. */
export type Streets = readonly {
  id: string;
  points: readonly P[];
  width?: number;
  oneway?: 0 | 1 | -1;
  kind?: LifeLine;
}[];

export const at = ([x, y]: P) => tileToLngLat(home, { x: x * homePm, y: y * homePm });

/** The corner of a house, and how wide and deep it is, m. */
export type House = readonly [x: number, y: number, wide: number, deep: number];

/** What one tile has of them, with `buffer` m beyond its edges. */
export function streetTile(
  streets: Streets,
  tile: TileId = home,
  buffer = 20,
  houses: readonly House[] = [],
  /** Whatever else there is, from m to where it goes. */
  more?: (b: LifeBuilder, place: (p: P) => { x: number; y: number }) => void,
): LifeTile {
  const b = new LifeBuilder(),
    scale = 2 ** (tile.z - home.z);
  const project = ([x, y]: P) => ({
    x: (x * homePm + home.x * EXTENT) * scale - tile.x * EXTENT,
    y: (y * homePm + home.y * EXTENT) * scale - tile.y * EXTENT,
  });
  const reach = buffer * homePm * scale;
  const inside = (p: { x: number; y: number }) =>
    p.x >= -reach && p.x <= EXTENT + reach && p.y >= -reach && p.y <= EXTENT + reach;
  for (const { id, points, width = 8, oneway = 0, kind = LifeLine.roadMinor } of streets) {
    // Cut where the buffer ends, as the tiles are.
    let run: { x: number; y: number }[] = [];
    const flush = () => {
      if (run.length > 1) b.line(run, kind, width, hashString(id), oneway);
      run = [];
    };
    points.slice(0, -1).forEach((from, i) => {
      const a = project(from),
        z = project(points[i + 1]!);
      const steps = Math.max(1, Math.ceil(Math.hypot(z.x - a.x, z.y - a.y) / (homePm * scale)));
      for (let n = i ? 1 : 0; n <= steps; n++) {
        const p = { x: a.x + ((z.x - a.x) * n) / steps, y: a.y + ((z.y - a.y) * n) / steps };
        if (!inside(p)) flush();
        // Only the corners of the streets are points of them, and where they are cut.
        else if (n === 0 || n === steps || !run.length) run.push(p);
        else if (!inside({ x: p.x + (z.x - a.x) / steps, y: p.y + (z.y - a.y) / steps }))
          run.push(p);
      }
    });
    flush();
  }
  for (const [x, y, wide, deep] of houses) {
    const ring = [[x, y], [x + wide, y], [x + wide, y + deep], [x, y + deep], [x, y]].map((p) => project(p as [number, number])); // prettier-ignore
    b.area('blocked', [ring], false);
    b.obstacle(ring, true);
  }
  more?.(b, project);
  // Traffic can turn off at every corner, as in the tiles of a city.
  b.splitRoadJunctions(homePm * scale, 0);
  return { key: `${tile.z}/${tile.x}/${tile.y}`, tile, life: b.finish() };
}

/** Streets both ways, `block` m apart, from `from` to `to` m. */
export function grid(from: number, to: number, block: number, width = 8): Streets {
  const ways = Array.from(
    { length: Math.floor((to - from) / block) + 1 },
    (_, i) => from + block * i,
  );
  const ends = [from - 30, ...ways, to + 30];
  return ways.flatMap((way) => [
    { id: `row ${way}`, points: ends.map((x): P => [x, way]), width },
    { id: `column ${way}`, points: ends.map((y): P => [way, y]), width },
  ]);
}

export function serviceTown(
  streets: Streets,
  /** The view, m from the corner of `home`. */
  view: readonly [left: number, top: number, right: number, bottom: number],
  tiles: readonly TileId[] = [home],
  houses?: readonly House[],
  /** What people there may say. */
  speech?: MomentOptions,
  more?: Parameters<typeof streetTile>[4],
  rides?: RuntimeRides,
) {
  const world = new LifeWorld(undefined, undefined, speech, true);
  world.setRides(rides);
  world.sync(tiles.map((tile) => streetTile(streets, tile, undefined, houses, more)));
  const lives = () => [...worldTiles(world).values()];
  const empty = () => {
    for (const life of lives())
      life.movers.length = life.pending.length = life.parked.length = life.stalls.length = 0;
  };
  empty();
  const look = ([left, top, right, bottom]: typeof view) => {
    const nw = at([left, top]),
      se = at([right, bottom]);
    const bounds: [number, number, number, number] = [nw[0], se[1], se[0], nw[1]];
    world.updateView({ bounds, spawnMarginM: 12 });
    return bounds;
  };
  let bounds = look(view);
  return {
    /** The day and the weather there. */
    env: { rain: 0, minutes: 600 } as NonNullable<Parameters<LifeWorld['step']>[5]>,
    /** What the visitor does, or the storm. */
    acts: undefined as Parameters<LifeWorld['step']>[14],
    world,
    lives,
    empty,
    /** Moves the view. */
    look: (to: typeof view) => void (bounds = look(to)),
    step(dt = 0.05) {
      const { env, acts } = this;
      world.step(dt, undefined, 18, bounds, undefined, env, 0.5, undefined, undefined, undefined, undefined, undefined, undefined, undefined, acts); // prettier-ignore
    },
    /** Runs until `done`, or for so many s; how long it took. */
    until(done: () => boolean, seconds = 240, dt = 0.05, each?: () => void) {
      let time = 0;
      for (; time < seconds && !done(); time += dt) {
        this.step(dt);
        each?.();
      }
      return time;
    },
    /** Where one is, m from the corner of `home`. */
    where: (run: ServiceRun) => {
      const body = world.service.bodyOf(run);
      if (!body) return;
      const { tile, perMeter } = run.life!,
        scale = 2 ** (home.z - tile.z);
      const metres = (m: number, by: number, tile: number, own: number) =>
        ((m * by + tile * EXTENT) * scale - own * EXTENT) / homePm;
      return {
        x: metres(body.x, perMeter, tile.x, home.x),
        y: metres(body.y, perMeter, tile.y, home.y),
        hx: body.hx,
        hy: body.hy,
      };
    },
    /** A car on a line of the only tile, so many m along it. */
    car(line: number, along: number, dir: 1 | -1 = 1, speed = 6): Mover {
      const life = lives()[0]!;
      const car = life.placeSeed(
        {
          kind: 'vehicle',
          vehicle: 'car',
          line,
          dir,
          from: 0,
          d: 0,
          speed: speed * life.perMeter,
          v: 0,
          paint: 0,
          lane: 0,
          pause: 0,
          rank: 0.3,
          x: 0,
          y: 0,
          hx: 1,
          hy: 0,
          routing: { seed: 5, turns: 0 },
        },
        along * life.perMeter,
      )!;
      life.movers.push(car);
      return car;
    },
  };
}

/** An order for a round of `stops`, one after another. */
export const round = (
  id: string,
  stops: readonly ServiceStop[],
  rest: Partial<ServiceOrder> = {},
): ServiceOrder => ({
  id,
  craft: 'garbagetruck',
  paint: 0,
  seed: 7,
  next: (run) => stops[run.made] ?? 'done',
  ...rest,
});
