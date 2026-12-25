import { expect, it } from 'vitest';
import type { LifeArea } from '../life/geometry';
import { buildTileGeometry, createIdRegistry, metersPerUnit } from './geometry';
import { markMallLots } from './lot-malls';

const tile = { z: 16, x: 55192, y: 30266 };
const perMeter = 1 / metersPerUnit(tile);
/** A closed box, in m. */
const box = (x: number, y: number, w: number, h: number) =>
  [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ].map(([px, py]) => ({ x: px! * perMeter, y: py! * perMeter }));
const lot = (x: number, y: number): LifeArea => ({ kind: 'parking', rings: [box(x, y, 40, 30)] });
const building = (
  rings: ReturnType<typeof box>[],
  properties: Record<string, string | number | boolean> = {},
) => ({
  feature: {
    type: 3 as const,
    properties: { class: 'building_market', height: 9, ...properties },
    loadGeometry: () => rings,
  },
  rings,
});
const marked = (areas: LifeArea[], ...features: ReturnType<typeof building>[]) => {
  markMallLots(areas, features, 1 / perMeter);
  return areas.map((area) => area.mall);
};

it('marks the lots beside a mall, and no others', () => {
  const mall = building([box(100, 100, 150, 90)]);
  // Right beside it, across its service road, too far off, and in its yard.
  const areas = [lot(60, 100), lot(100, 210), lot(30, 100), lot(150, 130)];
  areas.push({ kind: 'blocked', rings: [box(60, 100, 40, 30)] });
  expect(marked(areas, mall)).toEqual([true, true, undefined, true, undefined]);
});

it('goes by how large the building is, not by how much of it is in this tile', () => {
  expect(marked([lot(60, 100)], building([box(100, 100, 40, 30)]))).toEqual([undefined]);
  const corner = building([box(100, 100, 40, 30)], { shop_radius_m: 138 });
  expect(marked([lot(60, 100)], corner)).toEqual([true]);
  const store = building([box(100, 100, 150, 90)], { shop_radius_m: 45 });
  expect(marked([lot(60, 100)], store)).toEqual([undefined]);
  const school = building([box(100, 100, 150, 90)], { class: 'building_school' });
  expect(marked([lot(60, 100)], school)).toEqual([undefined]);
});

it('reaches the life geometry, whichever of the two comes first in the tile', () => {
  const features = [
    { ...building([box(60, 100, 40, 30)]).feature, properties: { class: 'parking', id: 'lot' } },
    building([box(100, 100, 150, 90)]).feature,
  ];
  for (const all of [features, [...features].reverse()]) {
    const layers = { ground: { length: 2, extent: 4096, feature: (i: number) => all[i]! } };
    // Only in a city whose lots have hours.
    for (const parking of [true, undefined]) {
      const { life } = buildTileGeometry(
        ...([layers, createIdRegistry(), tile, undefined] as const),
        ...([false, false, false, false, false, parking] as const),
      );
      const lots = life.areas!.filter(({ kind }) => kind === 'parking');
      expect(lots.map(({ mall }) => mall)).toEqual([parking]);
    }
  }
});
