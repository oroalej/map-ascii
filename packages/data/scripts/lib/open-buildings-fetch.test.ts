import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BBox } from '@atlas/shared';
import type { RowGroup } from 'hyparquet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchOpenBuildings,
  groupMayOverlap,
  latestRelease,
  openBuildings,
  wkbOuterRing,
  type BuildingRow,
  type OpenBuildings,
} from './open-buildings-fetch';

type Ring = [number, number][];
const city: BBox = [123, 13, 124, 14];
const square = (x: number, y: number, size: number): Ring => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
  [x, y],
];

const uint = (n: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(n);
  return bytes;
};
const double = (n: number) => {
  const bytes = Buffer.alloc(8);
  bytes.writeDoubleLE(n);
  return bytes;
};
const header = (type: number, count: number) => [Buffer.from([1]), uint(type), uint(count)];
const polygon = (...rings: Ring[]) =>
  Buffer.concat([
    ...header(3, rings.length),
    ...rings.flatMap((ring) => [uint(ring.length), ...ring.flat().map(double)]),
  ]);
const multiPolygon = (...polygons: Buffer[]) =>
  Buffer.concat([...header(6, polygons.length), ...polygons]);

describe('latestRelease', () => {
  const listing = (...names: string[]) =>
    `<Prefix>release/</Prefix>${names.map((n) => `<CommonPrefixes><Prefix>release/${n}/</Prefix></CommonPrefixes>`).join('')}`;

  it('takes the newest date, then the highest number', () => {
    expect(latestRelease(listing('2026-12-16.9', '2026-12-16.10', '2026-11-18.11'))).toBe(
      '2026-12-16.10',
    );
  });

  it('fails when nothing is listed', () => {
    expect(() => latestRelease(listing())).toThrow('no release');
  });
});

describe('groupMayOverlap', () => {
  const group = ([west, south, east, north]: BBox) => {
    const column = (name: string, min_value: number, max_value: number) => ({
      meta_data: { path_in_schema: ['bbox', name], statistics: { min_value, max_value } },
    });
    return {
      columns: [
        column('xmin', west, east - 0.1),
        column('xmax', west + 0.1, east),
        column('ymin', south, north - 0.1),
        column('ymax', south + 0.1, north),
      ],
    } as unknown as RowGroup;
  };

  it('keeps only row groups that reach into the bbox', () => {
    expect(groupMayOverlap(group([120, 10, 123.5, 13.5]), city)).toBe(true);
    expect(groupMayOverlap(group([120, 10, 122.9, 13.5]), city)).toBe(false);
    expect(groupMayOverlap(group([123.2, 14.1, 123.5, 15]), city)).toBe(false);
  });

  it('keeps a row group without statistics', () => {
    expect(groupMayOverlap({ columns: [] }, city)).toBe(true);
  });
});

describe('wkbOuterRing', () => {
  it('drops holes and rounds to 7 decimals', () => {
    const outer = square(123.123456789, 13, 1);
    expect(wkbOuterRing(polygon(outer, square(123.5, 13.5, 0.1)))[0]).toEqual([123.1234568, 13]);
    expect(wkbOuterRing(polygon(outer, square(123.5, 13.5, 0.1)))).toHaveLength(5);
  });

  it('takes the largest part of a multipolygon', () => {
    const big = square(5, 5, 2);
    expect(
      wkbOuterRing(multiPolygon(polygon(square(0, 0, 1)), polygon(big), polygon(square(9, 9, 1)))),
    ).toEqual(big);
  });

  it('rejects other geometry', () => {
    expect(() => wkbOuterRing(Buffer.concat(header(2, 0)))).toThrow('WKB type 2');
  });
});

describe('openBuildings', () => {
  const row = (id: string, sources: BuildingRow['sources'], x = 123.5): BuildingRow => ({
    id,
    sources,
    geometry: polygon(square(x, 13.5, 0.25)),
    bbox: { xmin: x, ymin: 13.5, xmax: x + 0.25, ymax: 13.75 },
  });
  const google = { dataset: 'Google Open Buildings', confidence: 0.8 };

  it('skips rows with any OSM source and rows outside the bbox', () => {
    const rows = [
      row('google', [google]),
      row('osm', [{ dataset: 'OpenStreetMap', confidence: null }]),
      row('mixed', [google, { dataset: 'OpenStreetMap' }]),
      row('outside', [google], 125),
      row('microsoft', [{ dataset: 'Microsoft ML Buildings', confidence: null }]),
    ];
    expect(openBuildings(rows, city)).toEqual([
      {
        id: 'google',
        source: 'Google Open Buildings',
        confidence: 0.8,
        ring: square(123.5, 13.5, 0.25),
      },
      { id: 'microsoft', source: 'Microsoft ML Buildings', ring: square(123.5, 13.5, 0.25) },
    ]);
  });
});

describe('fetchOpenBuildings', () => {
  const saved: OpenBuildings = { release: '2026-01-01.0', bbox: city, buildings: [] };
  const inside: BBox = [123.2, 13.2, 123.4, 13.4];
  const beyond: BBox = [122, 13, 124, 14];
  const fetch = vi.fn();
  let dir: string;
  let path: string;

  beforeEach(async () => {
    fetch.mockReset().mockResolvedValue(new Response('', { status: 403 }));
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    dir = await mkdtemp(join(tmpdir(), 'atlas-open-buildings-'));
    path = join(dir, 'open-buildings.json');
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it('reuses a saved download that covers the bbox', async () => {
    await writeFile(path, JSON.stringify(saved));
    expect(await fetchOpenBuildings(inside, path, { offline: false })).toEqual(saved);
    expect(await fetchOpenBuildings(inside, path, { offline: true })).toEqual(saved);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('downloads again on refresh or for a bbox reaching further, failing on a refusal', async () => {
    await writeFile(path, JSON.stringify(saved));
    await expect(
      fetchOpenBuildings(inside, path, { offline: false, refresh: true }),
    ).rejects.toThrow('HTTP 403');
    await expect(fetchOpenBuildings(beyond, path, { offline: false })).rejects.toThrow('HTTP 403');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('names the file when offline without a usable download', async () => {
    await expect(fetchOpenBuildings(inside, path, { offline: true })).rejects.toThrow(path);
    await writeFile(path, JSON.stringify(saved));
    await expect(fetchOpenBuildings(beyond, path, { offline: true })).rejects.toThrow(path);
    expect(fetch).not.toHaveBeenCalled();
  });
});
