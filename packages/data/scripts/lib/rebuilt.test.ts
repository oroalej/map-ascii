import type { Feature } from 'geojson';
import { expect, it } from 'vitest';
import { rebuiltOf } from './grounds';

/** A place so many m east and south of one near Naga. */
const at = (x: number, y: number): [number, number] => [
  123.19 + x / (111_320 * Math.cos((13.63 * Math.PI) / 180)),
  13.63 - y / 110_574,
];
const way = (id: string, ...line: [number, number][]): Feature => ({
  ...{ type: 'Feature', properties: { id: `osm:way/${id}`, class: 'road_minor', width: 6 } },
  geometry: { type: 'LineString', coordinates: line },
});
const house = (x: number, y: number): Feature => ({
  ...{ type: 'Feature', properties: { class: 'building' } },
  geometry: { type: 'Polygon', coordinates: [[at(x, y), at(x + 6, y), at(x + 6, y + 6), at(x, y + 6), at(x, y)]] }, // prettier-ignore
});
const street = {
  ...{ name: 'Long Avenue', osm_id: 'osm:way/1', width_m: 12 },
  // It is mapped the other way round.
  line: [at(200, 0), at(0, 0)] as [[number, number], [number, number]],
  ...{ since: '2026-09-30', until: '2026-10-10' },
};

it('finds from where they begin what comes in, on which side, and what room the houses leave', () => {
  const now = rebuiltOf(street, [
    way('1', at(0, 0), at(200, 0)),
    way('2', at(150, 0), at(150, 80)),
    way('3', at(60, -90), at(60, 0)),
    way('4', at(20, 40), at(180, 40)),
    house(100, 8),
  ]);
  // Seen from the east, south is to the left.
  expect(now.mouths).toEqual([[50, -1, 3], [140, 1, 3]]); // prettier-ignore
  expect(now.days[1] - now.days[0]).toBe(10);
  const [left, right] = now.room;
  expect(left).toHaveLength(Math.ceil(200 / now.every));
  expect(right.every((free) => free === 3.6)).toBe(true);
  // A house 8 m from the middle leaves 2 m, less what its wall takes.
  expect(Math.min(...left)).toBeCloseTo(1.6, 1);
  expect(left.filter((free) => free < 3.6).length).toBeLessThan(3);
});

it('fails for a street that the map does not have', () => {
  expect(() => rebuiltOf(street, [])).toThrow(/no street/);
});
