import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BBox } from '@atlas/shared';
import { writeArrayBuffer } from 'geotiff';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cellAt,
  cropGrid,
  emptyGrid,
  paste,
  presenceAt,
  presenceGrids,
  sourcesOver,
  toUtm,
  utmEpsg,
  utmZone,
  type Manifest,
} from './first-seen-rasters';

describe('toUtm', () => {
  it('places a known landmark (the CN Tower) and mirrors it south of the equator', () => {
    const [lng, lat] = [-(79 + 23 / 60 + 13.7 / 3600), 43 + 38 / 60 + 33.24 / 3600];
    expect(utmZone(lng)).toBe(17);
    const [x, y] = toUtm([lng, lat], 17);
    expect(x).toBeCloseTo(630_084, -1);
    expect(y).toBeCloseTo(4_833_438, -1);
    const [southX, southY] = toUtm([lng, -lat], 17);
    expect(southX).toBeCloseTo(x, 6);
    expect(southY).toBeCloseTo(10_000_000 - y, 6);
    expect([utmEpsg(17, false), utmEpsg(17, true)]).toEqual([32_617, 32_717]);
  });
});

describe('presence grids', () => {
  it('pastes over what it overlaps, keeps gaps apart from zero, and crops', () => {
    const grid = emptyGrid(2016, 32_651, [10.4, 20.2, 13.5, 21.9]);
    expect(grid).toMatchObject({ bbox: [10, 20, 14, 22], width: 4, height: 2 });
    paste(grid, [0.1, 0.2, 0.3, 0.4, -99, 0], { west: 9, north: 22, width: 3 });
    const at = (x: number, y: number) => presenceAt(grid, cellAt(grid, x, y));
    expect([at(10, 21), at(11, 21), at(10, 20), at(11, 20)]).toEqual([0.2, 0.3, undefined, 0]);
    expect([at(12, 21), at(9, 21), at(14, 21), at(10, 22)]).toEqual(Array(4).fill(undefined));

    const part = cropGrid(grid, [11, 20, 13, 22]);
    expect(part).toMatchObject({ bbox: [11, 20, 13, 22], width: 2, height: 2 });
    expect([...part.values]).toEqual([60, 255, 0, 255]);
  });
});

const manifest: Manifest = {
  uriPrefix: 'gs://open-buildings-temporal-data/v1/geotiffs/3',
  bands: [{ id: 'building_height' }, { id: 'building_presence', tilesetBandIndex: 0 }],
  tilesets: [
    {
      crs: 'EPSG:32651',
      sources: [100, 104].map((west) => ({
        uris: [`3a_2016/tile_${west}.tif`],
        affineTransform: { scaleX: 0.5, translateX: west, scaleY: -0.5, translateY: 204 },
        dimensions: { width: 8, height: 8 },
      })),
    },
  ],
};
const url = 'https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/33a_2016/';

it('finds the files over an area', () => {
  expect(sourcesOver(manifest, [101, 201, 102, 202])).toEqual([
    { url: `${url}tile_100.tif`, band: 0, bbox: [100, 200, 104, 204] },
  ]);
  expect(sourcesOver(manifest, [101, 201, 106, 202])).toHaveLength(2);
  expect(sourcesOver(manifest, [120, 201, 121, 202])).toEqual([]);
});

describe('presenceGrids', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads a year over the network once, then from its saved copy', async () => {
    const tiff = writeArrayBuffer(new Float32Array(16).fill(0.5), {
      width: 4,
      height: 4,
      SampleFormat: [3],
      BitsPerSample: [32],
    });
    const request = vi.fn((input: string, { headers }: RequestInit) => {
      if (input.includes('/storage/v1/b/'))
        return Promise.resolve(
          Response.json({
            items: [
              { name: 'v1/manifests/33_EPSG_32651_2016_06_30.json' },
              { name: 'v1/manifests/33_EPSG_32652_2016_06_30.json' },
            ],
          }),
        );
      if (input.endsWith('33_EPSG_32651_2016_06_30.json'))
        return Promise.resolve(Response.json(manifest));
      const [, from, to] = /bytes=(\d+)-(\d+)/.exec(new Headers(headers).get('range')!)!;
      const end = Math.min(tiff.byteLength, Number(to) + 1);
      return Promise.resolve(
        new Response(tiff.slice(Number(from), end), {
          status: 206,
          headers: { 'content-range': `bytes ${from}-${end - 1}/${tiff.byteLength}` },
        }),
      );
    });
    vi.stubGlobal('fetch', request);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const dir = await mkdtemp(join(tmpdir(), 'first-seen-'));
    const read = async (bbox: BBox, years: number[], offline: boolean) => {
      const grids = [];
      for await (const grid of presenceGrids(bbox, 32_651, years, dir, { offline }))
        grids.push(grid);
      return grids;
    };
    try {
      const [grid] = await read([102, 201, 107, 203], [2016], false);
      expect([...grid!.values]).toEqual(Array(10).fill(100));
      const requests = request.mock.calls.length;
      const [smaller] = await read([103, 201, 105, 202], [2016], true);
      expect(smaller).toMatchObject({ year: 2016, width: 2, height: 1 });
      expect(request).toHaveBeenCalledTimes(requests);
      await expect(read([90, 201, 105, 202], [2016], true)).rejects.toThrow('--offline');
      await expect(read([102, 201, 107, 203], [2017], false)).rejects.toThrow('nothing over');
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});
