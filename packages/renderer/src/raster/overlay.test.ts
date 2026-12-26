import type * as Pmtiles from 'pmtiles';
import { beforeEach, expect, it, vi } from 'vitest';
import type { TileLayerLike } from './geometry';
import { createOverlay, overlaid } from './overlay';
import { EXTENT } from './tile-space';

const { opened, getHeader, getZxy } = vi.hoisted(() => ({
  opened: vi.fn(),
  getHeader: vi.fn(),
  getZxy: vi.fn(),
}));
vi.mock('pmtiles', async (load) => ({
  ...(await load<typeof Pmtiles>()),
  PMTiles: class {
    constructor() {
      opened();
    }
    getHeader = getHeader;
    getZxy = getZxy;
  },
}));
vi.mock('@mapbox/vector-tile', () => ({
  VectorTile: class {
    layers = { roads: 'some' };
  },
}));

beforeEach(() => {
  opened.mockReset();
  getHeader.mockReset().mockResolvedValue({ minZoom: 12, maxZoom: 16 });
  getZxy.mockReset().mockResolvedValue({ data: new ArrayBuffer(1) });
});

const cover = { z: 15, x: 10, y: 20, rows: ['#.'] };

it('opens the archive with the first tile that it has something in', async () => {
  const overlay = createOverlay('/tiles/x.beyond.pmtiles', cover);
  expect(await overlay({ z: 15, x: 11, y: 20 })).toBeUndefined();
  expect(opened).not.toHaveBeenCalled();
  expect(await overlay({ z: 15, x: 10, y: 20 })).toEqual({ roads: 'some' });
  expect(await overlay({ z: 16, x: 20, y: 40 })).toEqual({ roads: 'some' });
  expect(opened).toHaveBeenCalledOnce();
});

it('leaves a tile as it is where the archive fails, and asks again with the next one', async () => {
  const overlay = createOverlay('/tiles/x.beyond.pmtiles', cover);
  getHeader.mockRejectedValueOnce(new Error('offline'));
  expect(await overlay({ z: 15, x: 10, y: 20 })).toBeUndefined();
  expect(await overlay({ z: 15, x: 10, y: 20 })).toEqual({ roads: 'some' });
  expect(opened).toHaveBeenCalledTimes(2);
});

const layer = (...features: Record<string, string | boolean>[]): TileLayerLike => ({
  extent: EXTENT,
  length: features.length,
  feature: (i) => ({ type: 2, properties: features[i]!, loadGeometry: () => [] }),
});
const idsIn = (one: TileLayerLike | undefined) =>
  Array.from({ length: one?.length ?? 0 }, (_, i) => one!.feature(i).properties.id);

it('puts what goes on whole in the place of its piece, and the rest beside the layers', () => {
  const city = { roads: layer({ id: 'a' }, { id: 'cut' }), buildings: layer({ id: 'house' }) };
  const out = overlaid(city, {
    roads: layer({ id: 'cut', whole: true }, { id: 'b' }),
    water: layer({ id: 'creek' }),
  });
  expect(idsIn(out.roads)).toEqual(['a', 'cut', 'b']);
  expect(out.roads!.feature(1).properties.whole).toBe(true);
  expect(idsIn(out.buildings)).toEqual(['house']);
  expect(idsIn(out.water)).toEqual(['creek']);
  // What it was given stays as it was.
  expect(idsIn(city.roads)).toEqual(['a', 'cut']);
});

it('refuses an overlay in another tile format', () => {
  expect(() =>
    overlaid({ roads: layer({ id: 'a' }) }, { roads: { ...layer({ id: 'b' }), extent: 512 } }),
  ).toThrow('extent');
});
