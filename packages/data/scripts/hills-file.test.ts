import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { hillHeights, streamLine } from '@atlas/shared';
import { CityHills } from '@atlas/shared/schemas';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.hills.json', {
  eager: true,
  import: 'default',
});
const hills = CityHills.parse(Object.values(generated)[0]);

const heights = hillHeights(hills);
const [west, south, east, north] = hills.bounds;
const at = (lng: number, lat: number) =>
  heights[
    Math.floor(((north - lat) / (north - south)) * hills.rows) * hills.cols +
      Math.floor(((lng - west) / (east - west)) * hills.cols)
  ]!;

it('ships the slopes of the mountain, fine enough for its ridges, and small', () => {
  expect(gzipSync(JSON.stringify(hills)).length).toBeLessThan(8 * 1024);
  expect(((north - south) * 111_320) / hills.rows).toBeLessThan(32);
  // The summit, 1,966 m.
  expect(at(123.3729, 13.6579)).toBeGreaterThan(1850);
  expect(at(123.3729, 13.6579)).toBeLessThan(1980);
});

it('has the streams in its ravines, and each runs down', () => {
  const lines = hills.streams!.map((stream) => streamLine(hills, stream));
  expect(lines.length).toBeGreaterThan(50);
  for (const line of lines) {
    for (const [lng, lat] of line) {
      expect(lng).toBeGreaterThanOrEqual(west);
      expect(lng).toBeLessThanOrEqual(east);
      expect(lat).toBeGreaterThanOrEqual(south);
      expect(lat).toBeLessThanOrEqual(north);
    }
    const [from, to] = [line[0]!, line.at(-1)!];
    // But for what the file leaves out of the heights.
    expect(at(...to)).toBeLessThan(at(...from) + 15);
  }
});
