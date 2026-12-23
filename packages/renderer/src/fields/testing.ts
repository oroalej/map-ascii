/** A plain of paddies for the tests, all of it farmland, and a view of the farm they are about. */
import type { ClimateConfig } from '@atlas/shared';
import { skyAnchor } from '../life/sky';
import { gustOverMap } from '../life/gusts';
import { HERE } from '../wildlife/frog-testing';
import { Cover } from './cover';
import { Farms, type Farm, type Job } from './farms';
import { Ground, inFarm, ofFarm, type FarmShape, type Spot } from './land';
import type { FieldScene } from './scene';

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
} satisfies NonNullable<ClimateConfig['crops']>;
const [LNG, LAT] = HERE;
export const ground = new Ground(skyAnchor([LNG - 0.1, LAT - 0.1, LNG + 0.1, LAT + 0.1]));

/** All the farms, on a day of the year; `on` says where there is farmland. */
export function farmsOn(dayOfYear = 150, on: (farm: FarmShape, at: Spot) => boolean = () => true) {
  const farms = new Farms(on, () => true);
  farms.update({ crops: CROPS, year: 2026, dayOfYear });
  return farms;
}
/** The `nth` farm that has a job to do. */
export function farmWith(job: Job, nth = 0, farms = farmsOn()): Farm {
  let left = nth;
  for (let i = 0; i < 60; i++)
    for (let j = 0; j < 60; j++)
      for (const half of [0, 1] as const) {
        const farm = farms.at(i, j, half);
        if (farm.job === job && !left--) return farm;
      }
  throw new Error(`Nobody to ${job}`);
}

/** A view of a farm at noon, everybody at work, `time` shared seconds in. */
export function fieldOn(farm: Farm, more: Partial<FieldScene> = {}): FieldScene {
  const [west, north] = ground.map(inFarm(farm, [-20, -20])),
    [east, south] = ground.map(inFarm(farm, [120, 120]));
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
    pointer: cursor && ground.land(cursor),
    wind,
    gust: gustOverMap(
      { anchor: skyAnchor([LNG - 0.1, LAT - 0.1, LNG + 0.1, LAT + 0.1]), offset: [0, 0] },
      wind,
    ),
    harvest: CROPS.rice.harvest,
    storm: false,
    out: () => true,
    trip: () => undefined,
    worked: () => more.time ?? 0,
    ...more,
  };
}
/** Where an agent is in a farm's own coordinates, m. */
export const placeIn = (farm: Farm, { lng, lat }: { lng: number; lat: number }): Spot =>
  ofFarm(farm, ground.land([lng, lat]));
