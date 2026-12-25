import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { hillHeights } from '@atlas/shared';
import { CityHills } from '@atlas/shared/schemas';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.hills.json', {
  eager: true,
  import: 'default',
});
const hills = CityHills.parse(Object.values(generated)[0]);

it('ships the slopes of the mountain, finer than the relief and as small', () => {
  expect(gzipSync(JSON.stringify(hills)).length).toBeLessThan(8 * 1024);
  const [west, south, east, north] = hills.bounds;
  const heights = hillHeights(hills);
  const at = (lng: number, lat: number) =>
    heights[
      Math.floor(((north - lat) / (north - south)) * hills.rows) * hills.cols +
        Math.floor(((lng - west) / (east - west)) * hills.cols)
    ]!;
  // The summit, 1,966 m, and the plaza in the plain, where it is flat.
  expect(at(123.3729, 13.6579)).toBeGreaterThan(1850);
  expect(at(123.3729, 13.6579)).toBeLessThan(1970);
  expect(at(123.185, 13.6232)).toBe(at(123.19, 13.63));
});
