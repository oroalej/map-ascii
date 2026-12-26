import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { readRoofColors, roofNumber, unpackRoofColors } from '@atlas/shared';
import { CityRoofs } from '@atlas/shared/schemas';
import type { Feature } from 'geojson';
import { roofedHouses } from './15-roofs';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.roofs.json', {
  eager: true,
  import: 'default',
});
const file = CityRoofs.parse(Object.values(generated)[0]);

it("ships the colors of the city's roofs", () => {
  // It loads beside the first tiles, whose budget it shares (ARCHITECTURE.md §8).
  expect(gzipSync(JSON.stringify(file)).length).toBeLessThan(8 * 1024);
  const roofs = readRoofColors(unpackRoofColors(file))!;
  const own = (id: string) => roofs.own(roofNumber(id));
  // SM City, the Jesse M. Robredo Coliseum, Immaculate Conception and the cathedral, as on photos.
  expect(own('osm:way/175408605')).toBe('white');
  expect(own('osm:way/425056186')).toBe('cobalt');
  expect(['blue', 'cobalt']).toContain(own('osm:way/605107791'));
  expect(file.mixes.length).toBeGreaterThan(5);
});

it('takes only what has a roof', async () => {
  const ring = [[0, 0], [1, 0], [1, 1], [0, 0]]; // prettier-ignore
  const one = (properties: object, geometry: object = { type: 'Polygon', coordinates: [ring] }) =>
    ({ type: 'Feature', properties, geometry }) as Feature;
  const houses = await roofedHouses([
    one({ id: 'a', class: 'building', height: 4 }),
    one({ id: 'b', class: 'building_market', height: 9 }, { type: 'MultiPolygon', coordinates: [[ring], [ring]] }), // prettier-ignore
    one({ id: 'c', class: 'building', height: 0 }),
    one({ id: 'd', class: 'road_minor', height: 4 }),
    one({ class: 'building', height: 4 }),
    one({ id: 'e', class: 'building', height: 4 }, { type: 'Point', coordinates: [0, 0] }),
  ]);
  expect(houses.map(({ id, polygons }) => [id, polygons.length])).toEqual([['a', 1], ['b', 2]]); // prettier-ignore
});
