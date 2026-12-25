/** A street with a mall's lot beside it, for tests of the cars that come and go there. */
import { metersPerUnit, tileToLngLat } from '../../raster/tile-space';
import { activityLevels, type Activity } from '../config';
import { LifeBuilder, LifeLine, type LifeGeometry } from '../geometry';
import type { Point } from '../occupancy';
import type { LngLatBounds } from '../procession';
import { LifeWorld, type Gatherer, type Mover, type TileLife } from '../simulate';
import type { Errand } from './errand';
import type { LotPlace } from './routes';
import type { TileLots } from './tile-lots';

const tile = { z: 16, x: 55192, y: 30266 };
export const perMeter = 1 / metersPerUnit(tile);
export const DT = 1 / 30;
const KEY = 'lot-town';
const p = (x: number, y: number) => ({ x: x * perMeter, y: y * perMeter });

/** Metres from the tile's corner: a street, a way into the lot, and four aisles round a block of bays. */
function geography(mall: boolean): LifeGeometry {
  const b = new LifeBuilder();
  const street = 250;
  b.line([p(0, street), p(300, street)], LifeLine.roadMid, 8);
  b.line([p(300, street), p(590, street)], LifeLine.roadMid, 8);
  const lane = (...points: [number, number][]) =>
    b.line(
      points.map(([x, y]) => p(x, y)),
      LifeLine.roadMinor,
      6,
    );
  lane([300, street], [300, 272]);
  lane([300, 272], [260, 272], [260, 306], [300, 306]);
  lane([300, 272], [340, 272], [340, 306], [300, 306]);
  b.area('parking', [[p(250, 260), p(350, 260), p(350, 318), p(250, 318), p(250, 260)]]);
  const life = b.finish();
  if (mall) for (const area of life.areas ?? []) area.mall = true;
  return life;
}

/** As the city's day has it: how full its lots are is all that matters here. */
export const hours = (level: number): Activity => ({
  ...activityLevels(1),
  parking: { lot: level, centre: 1, home: 1, mall: level },
});

export function lotTown({ level = 0.6, mall = true, parking = true, life = geography(mall) } = {}) {
  const world = new LifeWorld();
  if (parking) world.setParking({});
  const corner = (x: number, y: number) => tileToLngLat(tile, p(x, y));
  const [west, north] = corner(240, 235),
    [east, south] = corner(360, 330);
  const bounds: LngLatBounds = [west, south, east, north];
  const center = corner(300, 285);
  world.sync([{ key: KEY, tile, life }], center, { bounds, spawnMarginM: 10 });
  const [town] = (world as unknown as { tiles: Map<string, TileLife> }).tiles.values() as Iterable<TileLife> as [TileLife]; // prettier-ignore
  let levels = hours(level);
  /** What is drawn, of that share of the crowd. */
  const see = (crowd?: number) => world.visible(19, levels, center, undefined, bounds, crowd);
  see();
  return {
    world,
    life: town,
    lots: town.lots as TileLots,
    see,
    /** Whether someone is where things move: near what is on screen. */
    near: (m: Mover) => m.x > 150 * perMeter && m.x < 450 * perMeter,
    /** Another hour: from now on lots are this full. */
    set(next: number) {
      levels = hours(next);
      see();
    },
    step(dt = DT) {
      world.step(dt, undefined, 19, bounds, undefined, { rain: 0, minutes: 720 }, 0.5);
    },
    /** Lets time pass, until something happens; how long it took, s. */
    pass(seconds: number, until?: () => boolean | void, dt = DT): number {
      for (let i = 1; i <= seconds / dt; i++) {
        this.step(dt);
        if (i % 3 === 0) see();
        if (until?.()) return i * dt;
      }
      return Infinity;
    },
  };
}
export type LotTown = ReturnType<typeof lotTown>;

/** What goes on at the lots. */
export const errandsOf = ({ lots }: LotTown): readonly Errand[] => [
  ...(lots as unknown as { errands: Set<Errand> }).errands,
];

/** The same town with no traffic, and nothing goes on at its lot but what the test starts. */
export function quietTown(level?: number) {
  const town = lotTown({ level }),
    { life, lots, world } = town,
    lot = lots.lots[0]!;
  town.step();
  lots.rest();
  lot.next = lot.asks = Infinity;
  const { takeOff } = world as unknown as { takeOff: (life: TileLife, m: Mover) => void };
  for (const m of [...life.movers]) if (m.vehicle) takeOff.call(world, life, m);
  return { ...town, lot };
}

/** A car on a street, at so many m/s. */
export function driveAt({ lots }: Pick<LotTown, 'lots'>, place: LotPlace, v: number): Mover {
  const { streets, drivers } = lots;
  streets.guard = Object.assign(() => true, { remove: () => undefined }) as never;
  const m = drivers.drives(lots.lots[0]!, place)!;
  streets.guard = undefined;
  m.v = v * perMeter;
  return m;
}

/** Somebody on foot who stands in a place, in tile units, and stays there. */
export function standAt({ life }: LotTown, { x, y }: Point): Gatherer {
  const someone: Gatherer = {
    ...{ x, y, hx: 1, hy: 0, cx: x, cy: y, tx: x, ty: y, inner: 0, outer: perMeter },
    ...{ place: 'pitch', behavior: 'gather', speed: 0, pause: 1000, walked: 0, rank: 0 },
    ...{ rx: 0, ry: 0, sign: 1 },
    walker: { figure: 'adult', shirt: 9, umbrella: 0, canopy: 0, lateral: 0, back: 0, step: 0 },
  };
  life.gatherers.push(someone);
  return someone;
}
