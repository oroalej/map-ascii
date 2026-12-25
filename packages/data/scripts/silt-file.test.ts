import { gzipSync } from 'node:zlib';
import { siltLine, type City, type Relief } from '@atlas/shared';
import { CitySilt } from '@atlas/shared/schemas';
import { expect, it } from 'vitest';
import { risesFrom } from './11-silt';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.silt.json', {
  eager: true,
  import: 'default',
});
const packs = import.meta.glob('../../content/cities/naga/city.json', {
  eager: true,
  import: 'default',
});
const silt = CitySilt.parse(Object.values(generated)[0]);
const city = Object.values(packs)[0] as City;
const DEGREE = 111_320;
const from = ([lng, lat]: readonly [number, number], at: { lng: number; lat: number }) =>
  Math.hypot((lng - at.lng) * DEGREE * 0.97, (lat - at.lat) * DEGREE);

it('ships the way from the mountain to where the river is watched', () => {
  expect(gzipSync(JSON.stringify(silt)).length).toBeLessThan(16 * 1024);
  const { view } = city.climate!.mountain!.rain!.river;
  const watched = silt.reaches.filter((reach) =>
    siltLine(reach).some((at) => from(at, view) < 100),
  );
  expect(watched.length).toBeGreaterThan(0);
  for (const { own } of watched) expect(own!.from).toBeGreaterThan(15_000);
  // Some of it starts high up on the slopes.
  expect(Math.min(...silt.reaches.map(({ own }) => own?.from ?? 0))).toBeLessThan(-4000);
});

it('has the Naga River run into a clear Bicol River, over its right bank', () => {
  const mouth = { lng: 123.18035, lat: 13.61643 };
  const joined = silt.reaches.filter(
    (reach) => reach.joins && !reach.own && from(siltLine(reach)[0]!, mouth) < 30,
  );
  expect(joined).toHaveLength(1);
  expect(joined[0]!.joins).toMatchObject({ bank: 1, part: 1, since: 0 });
  expect(joined[0]!.joins!.share).toBeLessThan(0.4);
});

it('takes a creek that starts below the foot, but well up, for one of the mountain', () => {
  // West to east: the plain, a slope half as high as the foot, and the mountain.
  const relief: Relief = {
    ...{ bounds: [123, 13.6, 123.03, 13.61], cols: 3, rows: 2, unit: 10 },
    heights: [1, 15, 40, 1, 15, 40],
  };
  const rises = risesFrom(relief, 200);
  expect(rises([123.025, 13.605])).toBe(0);
  expect(rises([123.015, 13.605])).toBeGreaterThan(900);
  expect(rises([123.015, 13.605])).toBeLessThan(1200);
  expect(rises([123.004, 13.605])).toBeUndefined();
});
