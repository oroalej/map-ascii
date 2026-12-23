import { pointInPolygon, type HistoryFeature, type HistorySettlement } from '@atlas/shared';
import { expect, it } from 'vitest';
import { housesOf } from './houses';

/** Meters from the corner of a made-up town. */
const at = (x: number, y: number): [number, number] => [
  123 + x / (111_320 * Math.cos((13.6 * Math.PI) / 180)),
  13.6 + y / 111_320,
];
const box = (x: number, y: number, w: number, h: number) => [
  at(x, y),
  at(x + w, y),
  at(x + w, y + h),
  at(x, y + h),
  at(x, y),
];
const town: HistorySettlement = {
  id: 'history/town',
  start_year: 1700,
  end_year: 1800,
  houses: 60,
  ring: box(0, 0, 200, 150),
};
const street: HistoryFeature = {
  id: 'history/street',
  class: 'path',
  start_year: 1700,
  width: 6,
  geometry: { type: 'LineString', coordinates: [at(-20, 75), at(220, 75)] },
};
const church: HistoryFeature = {
  id: 'history/church',
  class: 'building_religious',
  start_year: 1750,
  geometry: { type: 'Polygon', coordinates: [box(90, 90, 40, 20)] },
};
const middle = (ring: readonly (readonly [number, number])[]) =>
  [0, 1].map((i) => (ring[0]![i]! + ring[2]![i]!) / 2) as [number, number];

it('lays out the houses asked for, in the town and off its street and church', () => {
  const houses = housesOf(town, [street, church]);
  expect(houses).toHaveLength(60);
  expect(new Set(houses.map((h) => h.id)).size).toBe(60);
  const taken = [box(-20, 72, 240, 6), box(90, 90, 40, 20)];
  for (const { ring } of houses) {
    expect(pointInPolygon(middle(ring), [[...town.ring] as [number, number][]])).toBe(true);
    for (const ground of taken)
      for (const corner of ring) expect(pointInPolygon([...corner], [ground])).toBe(false);
  }
});

it('gives the same town the same houses, wherever another town changes', () => {
  const later: HistoryFeature = { ...church, id: 'history/later', start_year: 1850 };
  expect(housesOf(town, [street, later])).toEqual(housesOf(town, [street]));
});

it('draws as many as fit when there is no room for more', () => {
  const crowded = housesOf({ ...town, houses: 600 }, [street, church]);
  expect(crowded.length).toBeGreaterThan(100);
  expect(crowded.length).toBeLessThan(600);
});
