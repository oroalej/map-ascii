import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BBox } from '@atlas/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type * as RemoteRaster from './remote-raster';
import { BAND_COUNT, fetchRoofPicture, middleOf } from './roof-picture';
import { toUtm } from './utm';

const files = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('./remote-raster', async (load) => ({
  ...(await load<typeof RemoteRaster>()),
  openRemoteTiff: files.open,
}));

const BOX: BBox = [123.19, 13.62, 123.192, 13.621];
const SCENES = ['S2A_51PWR_20260304_0_L2A', 'S2C_51PWR_20260329_0_L2A', 'S2B_51PWR_20260418_0_L2A'];
/** Where a scene's own corner is, and what it shows in a pixel: its month, its band and the place. */
const [WEST, NORTH] = [499_980, 1_600_020];
const shown = (url: string, column: number, row: number) =>
  1000 * Number(/2026\/(\d)\//.exec(url)![1]) +
  100 * Number(/B0(\d)/.exec(url)![1]) +
  ((column * 7 + row) % 100);

let dir: string;
beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  dir = await mkdtemp(join(tmpdir(), 'roof-picture-'));
  files.open.mockReset().mockImplementation((url: string) =>
    Promise.resolve({
      getImage: () =>
        Promise.resolve({
          getOrigin: () => [WEST, NORTH, 0],
          getResolution: () => [10, -10, 0],
          getWidth: () => 10_980,
          getHeight: () => 10_980,
          readRasters: ({
            window: [x0, y0, x1, y1],
          }: {
            window: [number, number, number, number];
          }) =>
            Promise.resolve([
              Uint16Array.from({ length: (x1 - x0) * (y1 - y0) }, (_, i) =>
                shown(url, x0 + (i % (x1 - x0)), y0 + Math.floor(i / (x1 - x0))),
              ),
            ]),
        }),
    }),
  );
});
afterEach(() => rm(dir, { recursive: true }));

it('takes the middle of what the scenes show', () => {
  const scenes = [[9, 1], [2, 9], [3, 2]].map((values) => Uint16Array.from(values)); // prettier-ignore
  expect([...middleOf(scenes)]).toEqual([3, 2]);
  expect([...middleOf([...scenes, Uint16Array.of(5, 4)])]).toEqual([4, 3]);
  // 0 is where a pass ended.
  const cut = [[0, 7], [4, 0], [0, 5], [8, 9]].map((values) => Uint16Array.from(values)); // prettier-ignore
  expect([...middleOf(cut)]).toEqual([6, 7]);
  expect(() => middleOf([Uint16Array.of(0), Uint16Array.of(0)])).toThrow('no scene shows');
});

it('reads the ground round a city from all scenes once, then a saved copy', async () => {
  const picture = await fetchRoofPicture(BOX, SCENES, dir, { offline: false });
  expect(files.open).toHaveBeenCalledTimes(SCENES.length * 4);
  expect(files.open.mock.calls.flat()).toContain(
    'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/51/P/WR/2026/4/S2B_51PWR_20260418_0_L2A/B08.tif',
  );
  const { west, north, width, height, zone, values } = picture;
  expect(zone).toEqual({ zone: 51, south: false });
  for (const at of [
    [BOX[0], BOX[1]],
    [BOX[2], BOX[3]],
  ]) {
    // prettier-ignore
    const [x, y] = toUtm(at, zone);
    expect(Math.min(x - west, west + width * 10 - x, north - y, y - north + height * 10)).toBeGreaterThanOrEqual(199); // prettier-ignore
  }
  // March, April and March: the middle one is March's, in every band.
  const [column, row] = [(west - WEST) / 10 + 3, (NORTH - north) / 10 + 2];
  const at = (2 * width + 3) * BAND_COUNT;
  expect([...values.subarray(at, at + BAND_COUNT)]).toEqual(
    ['4', '3', '2', '8'].map((band) => 3000 + 100 * Number(band) + ((column * 7 + row) % 100)),
  );

  expect(await fetchRoofPicture(BOX, SCENES, dir, { offline: true })).toEqual(picture);
  expect(await fetchRoofPicture(BOX, SCENES, dir, { offline: false })).toEqual(picture);
  expect(files.open).toHaveBeenCalledTimes(SCENES.length * 4);
  await fetchRoofPicture(BOX, SCENES, dir, { offline: false, refresh: true });
  expect(files.open).toHaveBeenCalledTimes(SCENES.length * 8);
});

it('says what is missing or wrong', async () => {
  const get = (scenes: string[], offline = false) =>
    fetchRoofPicture(BOX, scenes, dir, { offline });
  await expect(get(SCENES, true)).rejects.toThrow('rerun from step 01');
  await expect(get(['S2B_51PWR_2026'])).rejects.toThrow('Not the name of a Sentinel-2 scene');
  await expect(get([])).rejects.toThrow('not all of one tile');
  await expect(get([SCENES[0]!, 'S2A_51PXR_20260304_0_L2A'])).rejects.toThrow(
    'not all of one tile',
  );
  // A saved picture of other scenes, or one that was cut off, is not taken for it.
  await get(SCENES);
  await expect(get(SCENES.slice(1), true)).rejects.toThrow('No saved picture');
  await expect(
    fetchRoofPicture([123.5, 13.6, 131, 13.7], SCENES, dir, { offline: false }),
  ).rejects.toThrow('goes past its edge');
});
