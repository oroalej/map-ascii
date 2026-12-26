import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { quarterAt, readQuarters } from '@atlas/shared';
import { CityQuarters } from '@atlas/shared/schemas';
import { quartersFrom } from './12-quarters';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.quarters.json', {
  eager: true,
  import: 'default',
});
const file = CityQuarters.parse(Object.values(generated)[0]);
const quarters = readQuarters(file)!;

it('ships what kind of place each part of the city is', () => {
  // It loads beside the first tiles, whose budget it shares (ARCHITECTURE.md §8).
  expect(gzipSync(JSON.stringify(file)).length).toBeLessThan(10 * 1024);
  const at = (lat: number, lng: number) => quarterAt(quarters, lng, lat).quarter;
  expect(at(13.6235, 123.1862)).toBe('center');
  expect(at(13.6196, 123.1964)).toBe('estate');
  expect(at(13.6263, 123.2417)).toBe('estate');
  expect(at(13.6185, 123.1805)).toBe('waterside');
  // Carolina has the uplands' soil, and the Centro the plain's.
  const { shares } = quarters.soils!;
  const share = (lat: number, lng: number) => {
    const [west, south, east, north] = quarters.bounds;
    const row = shares[Math.floor(((north - lat) / (north - south)) * shares.length)]!;
    return Number(row[Math.floor(((lng - west) / (east - west)) * row.length)]);
  };
  expect(share(13.6643, 123.2909)).toBe(9);
  expect(share(13.6235, 123.1862)).toBe(0);
  // Mount Isarog.
  expect(at(13.6579, 123.3729)).toBe('country');
});

it('fails loudly over an estate that is not on the map', async () => {
  const estates = [{ id: 'osm:node/1' as const, reach_m: 200 }];
  await expect(quartersFrom([], { estates, source: 'x' }, [123, 13, 123.1, 13.1])).rejects.toThrow(
    'no place osm:node/1',
  );
});
