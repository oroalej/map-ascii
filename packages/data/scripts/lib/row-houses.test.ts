import type { City, LngLat } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { AtlasFeature } from '../03-normalize';
import { roofedHouses } from '../15-roofs';
import { localFrame } from './geo';
import { houseColor, housesOf, packColors, rowOf, rowProperties } from './row-houses';

const { toLngLat } = localFrame([123.2, 13.6]);
const box = (long: number, deep: number): LngLat[] =>
  [[0, 0], [long, 0], [long, deep], [0, deep], [0, 0]].map(([x, y]) => toLngLat([x!, y!])); // prettier-ignore
const building = (long: number, deep: number, more: object = {}): AtlasFeature => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [box(long, deep)] },
  properties: { id: 'osm:way/1', class: 'building', kind: 'building=yes', height: 5, ...more },
  tippecanoe: { layer: 'buildings', minzoom: 12, maxzoom: 16 },
});
const config: City['row_houses'] = { house_m: 7, areas: [[123.19, 13.59, 123.21, 13.61]], ways: ['osm:way/9'], source: 's' }; // prettier-ignore
const away = { ...config, areas: [] };

it("takes terraces anywhere, long narrow buildings in the pack's areas, and the ways it names", () => {
  const terrace = { kind: 'building=terrace', name: 'Block 8' };
  expect(rowOf(building(90, 18, terrace), away)).toMatchObject({ id: 'osm:way/1', long: 7 });
  expect(rowOf(building(90, 18, terrace), undefined)).toBeUndefined();
  expect(rowOf(building(15, 8, terrace), away)).toBeUndefined();
  expect(rowOf(building(60, 8), config)).toBeDefined();
  expect(rowOf(building(60, 8), away)).toBeUndefined();
  expect(rowOf(building(60, 8, { id: 'osm:way/9', name: 'Block 14' }), away)).toBeDefined();
  // A shop with a name, a hall, a house, and what was traced house by house.
  expect(rowOf(building(60, 10, { name: 'Plaza' }), config)).toBeUndefined();
  expect(rowOf(building(60, 30), config)).toBeUndefined();
  expect(rowOf(building(12, 8), config)).toBeUndefined();
  expect(rowOf(building(60, 8, { id: 'laid:1' }), config)).toBeUndefined();
});

it('has the colors of each house of a row seen, not of the row', async () => {
  const row = building(70, 9, { kind: 'building=terrace' });
  const found: Parameters<typeof roofedHouses>[2] = [];
  const houses = await roofedHouses([row, building(12, 8, { id: 'osm:way/2' })], config, found);
  expect(houses.map(({ id }) => id)).toEqual([...Array.from({ length: 10 }, (_, i) => `osm:way/1/${i}`), 'osm:way/2']); // prettier-ignore
  expect(found).toHaveLength(1);
  expect(housesOf(found[0]!)).toHaveLength(10);
  expect(rowProperties(found[0]!, '01')).toMatchObject({ class: 'row', id: 'osm:way/1', long: 7, roofs: '01' }); // prettier-ignore
});

it('calls a pale roof with a warm tint cream, by how light it is', () => {
  const seen = (...color: number[]) =>
    houseColor({ id: 'a', area: 60, at: [0, 0], color, around: color, sure: 0.5 });
  expect(seen(2100, 1900, 1700, 2300)).toBe('white');
  expect(seen(1750, 1600, 1450, 2000)).toBe('tan');
  expect(seen(1700, 1700, 1700, 1900)).toBe('pale');
  expect(seen(2300, 1300, 1200, 2000)).toBe('red');
  expect(packColors(['white', undefined, 'red'])).toBe('0.5');
});
