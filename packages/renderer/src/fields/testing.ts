/** A plain of paddies for the tests, all of it farmland, and a view of the farm they are about. */
import type { ClimateConfig, Lay, StripsConfig } from '@atlas/shared';
import { skyAnchor } from '../life/sky';
import { gustOverMap } from '../life/gusts';
import { HERE } from '../wildlife/frog-testing';
import { Cover } from './cover';
import { Farms, type Farm, type Job } from './farms';
import { farmShape, Ground, LAND, ofFarm, type FarmShape, type Spot } from './land';
import { FieldLay, OPEN } from './lay';
import type { FieldScene } from './scene';
import { lookAt } from './under';

/** A rice calendar with everything in it, and farms at all times of it. */
export const CROPS = {
  rice: {
    calendar: [
      { from: '01-01', stage: 'flooded' },
      { from: '02-01', stage: 'transplanted' },
      { from: '03-01', stage: 'growing' },
      { from: '05-01', stage: 'ripe' },
      { from: '06-01', stage: 'harvested' },
      { from: '07-15', stage: 'fallow' },
    ],
    source: 'test',
    harvest: {
      dryingHours: [8, 16],
      burningHours: [15, 18],
      nightBurning: [19, 23],
      tractors: true,
      ducks: true,
      source: 'test',
    },
    stagger: { days: 20, offSeason: 1, source: 'test' },
  },
  others: [
    {
      plant: 'corn',
      areas: [{ share: 0.2 }],
      calendar: [
        { from: '01-01', stage: 'bare' },
        { from: '03-01', stage: 'sprouting' },
        { from: '05-01', stage: 'growing' },
        { from: '08-01', stage: 'ripe' },
        { from: '10-01', stage: 'cut' },
      ],
      stagger: { days: 20, offSeason: 1, source: 'test' },
      source: 'test',
    },
    {
      plant: 'sugarcane',
      areas: [{ share: 0.2 }],
      calendar: [
        { from: '01-01', stage: 'bare' },
        { from: '03-01', stage: 'sprouting' },
        { from: '05-01', stage: 'growing' },
        { from: '08-01', stage: 'ripe' },
        { from: '10-01', stage: 'cut' },
      ],
      stagger: { days: 20, offSeason: 1, source: 'test' },
      source: 'test',
    },
  ],
  pastures: { areas: [{ share: 0.08 }], source: 'test' },
  gardens: { share: 1, source: 'test' },
} satisfies NonNullable<ClimateConfig['crops']>;
const [LNG, LAT] = HERE;
/** Where the bent fields start, m from the anchor. */
const ORIGIN = 9000;
export const ANCHOR = skyAnchor([LNG - 0.1, LAT - 0.1, LNG + 0.1, LAT + 0.1]);
export const ground = new Ground(ANCHOR);

/** The same plain with a lay (lay.ts): a road that bends both ways, and a creek beside it that ends. */
export const BENDS: Lay = (() => {
  const at = (x: number, y: number) => ground.lngLat([ORIGIN + x, ORIGIN + y]);
  const [cols, rows] = [40, 32];
  return {
    lines: [
      {
        from: at(200, 500),
        heading: 0.3,
        bends: Array.from({ length: 40 }, (_, i) => 0.0095 * Math.sin(i / 2)),
      },
      { from: at(600, 1500), heading: -0.6, bends: Array.from({ length: 14 }, () => -0.002) },
    ],
    corner: at(0, 0),
    cols,
    rows,
    // All of it is farmland, but for a corner.
    farmed: Uint8Array.from({ length: cols * rows }, (_, i) => +(i % cols > 2 || i > 3 * cols)),
  };
})();
export const bent = new Ground(ANCHOR, BENDS);

/** And that with an area of long strips in it, across the road and the creek. */
export const STRIPS: StripsConfig = {
  areas: [
    { middle: ground.lngLat([ORIGIN + 1500, ORIGIN + 1000]), bearing: 161, size: [820, 820] },
  ],
  plants: { corn: 4, sugarcane: 2, camote: 1, cassava: 1, grass: 1 },
  stagger: { days: 40, offSeason: 0.3, source: 'test' },
  source: 'test',
};
export const striped = new Ground(ANCHOR, BENDS, STRIPS);
/** The strip that their area is, and all of its farms. */
export const AREA = 2 * BENDS.lines.length;
export const LONG_FARMS: readonly FarmShape[] = Array.from({ length: 4 * 8 * 2 }, (_, n) =>
  farmShape(striped.lay, [AREA, n % 4, Math.floor(n / 4) % 8], n < 32 ? 0 : 1),
);

/** All the farms, on a day of the year; `on` says where of a farm there is farmland. */
export function farmsOn(
  dayOfYear = 150,
  on?: (farm: FarmShape, at: Spot) => boolean,
  lay = new FieldLay(),
  crops: NonNullable<ClimateConfig['crops']> = CROPS,
) {
  const shapes = new Map<string, FarmShape>();
  const covered = (spot: Spot) => {
    const block = lay.blockOf(lay.find(...spot)!);
    return ([0, 1] as const).some((half) => {
      const key = [...block, half].join();
      const farm = shapes.get(key) ?? farmShape(lay, block, half);
      shapes.set(key, farm);
      const at = ofFarm(farm, spot);
      const inside = at[0] >= 0 && at[0] <= farm.long && at[1] >= 0 && at[1] <= LAND.deep;
      return inside && on!(farm, at);
    });
  };
  const farms = new Farms(on ? covered : () => true, () => true, lay);
  farms.update({ crops, year: 2026, dayOfYear });
  return farms;
}
/** The `nth` farm that has a job to do. */
export function farmWith(job: Job, nth = 0, farms = farmsOn()): Farm {
  let left = nth;
  for (let i = 0; i < 60; i++)
    for (let j = 0; j < 60; j++)
      for (const half of [0, 1] as const) {
        const farm = farms.at([OPEN, i, j], half);
        if (farm.job === job && !left--) return farm;
      }
  throw new Error(`Nobody to ${job}`);
}

/** A view of a farm at noon, everybody at work, `time` shared seconds in. */
export function fieldOn(farm: Farm, more: Partial<FieldScene> = {}): FieldScene {
  const [west, north] = ground.mapIn(farm, [-20, -20]),
    [east, south] = ground.mapIn(farm, [120, 120]);
  const wind = { from: 270, dir: [1, 0] as [number, number], strength: 0.5 };
  const { cursor } = more;
  return {
    clock: 0,
    time: 0,
    zoom: 19.5,
    bounds: [
      Math.min(west, east),
      Math.min(south, north),
      Math.max(west, east),
      Math.max(south, north),
    ],
    wide: 0.3,
    tall: 0.5,
    agents: [],
    tiles: [],
    fixtures: [],
    lit: false,
    sunAltitude: 40,
    minutes: 12 * 60,
    rain: 0,
    wet: 0,
    crowd: 1,
    farms: [farm],
    ground,
    cover: new Cover([]),
    covers: (at) => lookAt(farm, ofFarm(farm, ground.meters(at)), more.time ?? 0),
    whirls: false,
    pointer: cursor && ground.meters(cursor),
    wind,
    gust: gustOverMap(
      { anchor: skyAnchor([LNG - 0.1, LAT - 0.1, LNG + 0.1, LAT + 0.1]), offset: [0, 0] },
      wind,
    ),
    harvest: CROPS.rice.harvest,
    lines: [],
    night: false,
    storm: false,
    out: () => true,
    trip: () => undefined,
    worked: () => more.time ?? 0,
    ...more,
  };
}
/** Where an agent is in a farm's own coordinates, m. */
export const placeIn = (farm: Farm, { lng, lat }: { lng: number; lat: number }): Spot =>
  ofFarm(farm, ground.meters([lng, lat]));
