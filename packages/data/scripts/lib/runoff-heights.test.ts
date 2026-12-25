import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BBox } from '@atlas/shared';
import { writeArrayBuffer } from 'geotiff';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { heightAt, readHeights, smoothed, type Heights } from './runoff-heights';

const STEP = 1 / 3600;
const SIZE = 80;

let dir: string;
beforeAll(async () => (dir = await mkdtemp(join(tmpdir(), 'atlas-heights-'))));
afterAll(() => rm(dir, { recursive: true, force: true }));

/** A tile tied to (`west`, 14) whose pixels are as high as their column and `more`. */
async function tile(name: string, west: number, pixelIs: 'point' | 'area', more = 0) {
  const values = Uint8Array.from({ length: SIZE * SIZE }, (_, i) => (i % SIZE) + more);
  const file = join(dir, name);
  const tiff = writeArrayBuffer(values, {
    width: SIZE,
    height: SIZE,
    ModelPixelScale: [STEP, STEP, 0],
    ModelTiepoint: [0, 0, 0, west, 14, 0],
    GeographicTypeGeoKey: 4326,
    GTModelTypeGeoKey: 2,
    GTRasterTypeGeoKey: pixelIs === 'point' ? 2 : 1,
  });
  await writeFile(file, new Uint8Array(tiff));
  return file;
}
const within = (from: number, to: number): BBox => [
  123 + from * STEP,
  14 - to * STEP,
  123 + to * STEP,
  14 - from * STEP,
];

describe('heights of a DEM tile', () => {
  it('lie at the middle of its pixels, which is where such a tile is tied', async () => {
    const bounds = within(30, 40);
    const points = await readHeights([await tile('point.tif', 123, 'point')], bounds);
    const areas = await readHeights([await tile('area.tif', 123, 'area')], bounds);
    for (const [column, row] of [
      [30, 30],
      [35.25, 32.5],
      [40, 40],
    ] as const) {
      const at = [123 + column * STEP, 14 - row * STEP] as const;
      expect(heightAt(points, ...at)).toBeCloseTo(column, 6);
      // One tied by its corner has the same heights half a pixel farther on.
      expect(heightAt(areas, ...at)).toBeCloseTo(column - 0.5, 6);
    }
  });

  it('go on from one tile to the next, and are sea level where there is none', async () => {
    const heights = await readHeights(
      [
        await tile('west.tif', 123, 'point'),
        await tile('east.tif', 123 + SIZE * STEP, 'point', SIZE),
      ],
      within(SIZE - 5, SIZE + 5),
    );
    for (const column of [SIZE - 5, SIZE - 1, SIZE, SIZE + 5])
      expect(heightAt(heights, 123 + column * STEP, 14 - 40 * STEP)).toBeCloseTo(column, 6);
    const alone = await readHeights([await tile('one.tif', 123, 'point')], within(75, 85));
    expect(heightAt(alone, 123 + 85 * STEP, 14 - 40 * STEP)).toBe(0);
  });
});

it('smooths a roof away and leaves a slope alone', () => {
  const size = 30;
  const land = (roof: number): Heights => ({
    values: Float64Array.from({ length: size * size }, (_, i) => {
      const [x, y] = [i % size, Math.floor(i / size)];
      return 0.5 * x + (x >= 14 && x < 16 && y >= 14 && y < 16 ? roof : 0);
    }),
    across: size,
    down: size,
    west: 0,
    north: 0,
    step: [1, 1],
  });
  const [bare, built] = [smoothed(land(0)), smoothed(land(12))];
  expect(heightAt(bare, 15, -15)).toBeCloseTo(7.5, 1);
  expect(Math.abs(heightAt(built, 15, -15) - heightAt(bare, 15, -15))).toBeLessThan(0.5);
  expect(heightAt(built, 20, -15) - heightAt(built, 10, -15)).toBeCloseTo(5, 1);
});
