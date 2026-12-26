import type * as Pmtiles from 'pmtiles';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGreens, cutGreens } from './greens';
import { EXTENT } from './tile-space';

const { getHeader, getZxy, traced } = vi.hoisted(() => ({
  getHeader: vi.fn(),
  getZxy: vi.fn(),
  /** What its feature says besides. */
  traced: { now: {} },
}));
vi.mock('pmtiles', async (load) => ({
  ...(await load<typeof Pmtiles>()),
  PMTiles: class {
    getHeader = getHeader;
    getZxy = getZxy;
  },
}));
vi.mock('@mapbox/vector-tile', () => ({
  VectorTile: class {
    // Half as fine as the map's own tiles, and wood all over.
    layers = {
      greens: {
        extent: EXTENT / 2,
        length: 1,
        feature: () => ({
          type: 3,
          properties: { id: 'green:trees/1/2', class: 'trees', ...traced.now },
          loadGeometry: () => [
            [[0, 0], [EXTENT / 2, 0], [EXTENT / 2, EXTENT / 2], [0, EXTENT / 2], [0, 0]].map(([x, y]) => ({ x, y })), // prettier-ignore
          ],
        }),
      },
    };
  },
}));

const area = (x0: number, y0: number, x1: number, y1: number) => ({
  rings: [
    [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
      { x: x0, y: y0 },
    ],
  ],
  properties: { id: 'green:trees/1/2', class: 'trees', wild: true },
  box: [x0, y0, x1, y1] as [number, number, number, number],
});

const HEADER = { minZoom: 12, maxZoom: 14 };
beforeEach(() => {
  getHeader.mockReset().mockResolvedValue(HEADER);
  getZxy.mockReset();
});
afterEach(() => vi.useRealTimers());

it("cuts a finer tile's part out of the tile it is in", () => {
  const half = EXTENT / 2,
    quarter = EXTENT / 4;
  const wood = area(half, half, half + quarter / 2, EXTENT);
  // Two zooms further in, the third tile of the third row starts where the wood does.
  const layer = cutGreens([wood], 2, 2, 2)!;
  expect(layer.length).toBe(1);
  expect(layer.feature(0).properties).toEqual(wood.properties);
  const [ring] = layer.feature(0).loadGeometry();
  const [xs, ys] = [ring!.map((p) => p.x), ring!.map((p) => p.y)];
  expect([Math.min(...xs), Math.max(...xs), Math.min(...ys)]).toEqual([0, half, 0]);
  // It goes on past the tile's south edge, but not far.
  expect(Math.max(...ys)).toBeGreaterThan(EXTENT);
  expect(Math.max(...ys)).toBeLessThan(EXTENT * 1.1);
  expect(cutGreens([wood], 2, 0, 0)).toBeUndefined();
  // In its own zoom it stays as it is.
  expect(cutGreens([wood], 0, 0, 0)!.feature(0).loadGeometry()).toEqual(wood.rings);
});

it('reads each of its tiles once for all the map tiles in it, and asks again for one that failed', async () => {
  const greens = createGreens('/test.greens.pmtiles');
  getZxy.mockRejectedValueOnce(new Error('offline'));
  await expect(greens({ z: 16, x: 8, y: 12 })).resolves.toBeUndefined();
  getZxy.mockResolvedValue({ data: new ArrayBuffer(0) });
  const [layer, beside] = await Promise.all([
    greens({ z: 16, x: 9, y: 12 }),
    greens({ z: 16, x: 11, y: 15 }),
  ]);
  expect(getZxy.mock.calls.map((call) => call.slice(0, 3) as unknown)).toEqual([
    [14, 2, 3],
    [14, 2, 3],
  ]);
  expect(layer!.feature(0).properties).toEqual({ id: 'green:trees/1/2', class: 'trees', wild: true }); // prettier-ignore
  expect(beside!.length).toBe(1);
  // From farther off it has tiles of its own, and none from where nothing would show.
  getZxy.mockResolvedValueOnce(undefined);
  await expect(greens({ z: 12, x: 1, y: 2 })).resolves.toBeUndefined();
  expect(getZxy.mock.lastCall!.slice(0, 3)).toEqual([12, 1, 2]);
  await expect(greens({ z: 11, x: 1, y: 2 })).resolves.toBeUndefined();
  expect(getZxy).toHaveBeenCalledTimes(3);
});

it('takes what somebody has traced for mapped', async () => {
  traced.now = { traced: true, variant: 'wall' };
  getZxy.mockResolvedValue({ data: new ArrayBuffer(0) });
  const layer = await createGreens('/test.greens.pmtiles')({ z: 14, x: 2, y: 3 });
  traced.now = {};
  expect(layer!.feature(0).properties).toEqual({ id: 'green:trees/1/2', class: 'trees', traced: true, variant: 'wall' }); // prettier-ignore
});

it('keeps a hole open where the tile cuts through it', () => {
  const wood = area(0, 0, EXTENT, EXTENT);
  // Wound the other way.
  const hole = area(EXTENT / 4, EXTENT / 4, EXTENT, EXTENT / 2)
    .rings[0]!.slice()
    .reverse();
  const layer = cutGreens([{ ...wood, rings: [...wood.rings, hole] }], 1, 1, 0)!;
  const [outer, inner] = layer.feature(0).loadGeometry();
  const right = (ring: typeof hole) => Math.max(...ring.map(({ x }) => x));
  expect(right(inner!)).toBeLessThanOrEqual(right(outer!));
  const west = (ring: typeof hole) => Math.min(...ring.map(({ x }) => x));
  expect(west(inner!)).toBe(west(outer!) + 1);
});

it('holds the map back once at most, and has greens again when they come after all', async () => {
  vi.useFakeTimers();
  let answer: (header: object) => void = () => {};
  getHeader.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  getZxy.mockResolvedValue({ data: new ArrayBuffer(0) });
  const greens = createGreens('/test.greens.pmtiles');
  const tile = { z: 14, x: 2, y: 3 };
  const first = greens(tile);
  await vi.advanceTimersByTimeAsync(4000);
  await expect(first).resolves.toBeUndefined();
  const second = greens(tile);
  await vi.advanceTimersByTimeAsync(0);
  await expect(second).resolves.toBeUndefined();
  answer(HEADER);
  await vi.advanceTimersByTimeAsync(0);
  expect((await greens(tile))!.length).toBe(1);
});

it('asks again after a header that failed', async () => {
  const greens = createGreens('/test.greens.pmtiles');
  getHeader.mockRejectedValueOnce(new Error('offline'));
  getZxy.mockResolvedValue({ data: new ArrayBuffer(0) });
  await expect(greens({ z: 14, x: 2, y: 3 })).resolves.toBeUndefined();
  expect((await greens({ z: 14, x: 2, y: 3 }))!.length).toBe(1);
});
