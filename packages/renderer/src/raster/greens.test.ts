import { expect, it, vi } from 'vitest';
import { createGreens, cutGreens } from './greens';
import { EXTENT } from './tile-space';

const { getZxy } = vi.hoisted(() => ({ getZxy: vi.fn() }));
vi.mock('pmtiles', async (load) => ({
  ...(await load<typeof import('pmtiles')>()),
  PMTiles: class {
    getHeader = () => Promise.resolve({ minZoom: 12, maxZoom: 14 });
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
          properties: { id: 'green:trees/1/2', class: 'trees' },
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
