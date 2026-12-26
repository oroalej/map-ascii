import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  packQuarters,
  packRing,
  packRoofColors,
  type LngLat,
  type Quarters,
  type RoofColors,
  type RoofColorsFile,
  roofNumber,
  tileToLngLat,
} from '@atlas/shared';
import type { WorkerRequest } from './tiles';
import type * as PMtilesModule from 'pmtiles';
import type * as OverlayModule from './raster/overlay';
import { MISSED } from './raster/overlay';
import { FetchSource, type Source } from 'pmtiles';
import { RangeCacheSource } from './range-cache';
const fixtures = vi.hoisted(() => ({
  source: vi.fn(),
  fetch: vi.fn(),
  geometry: vi.fn(),
  sites: vi.fn(() => new Float64Array([1, 100, 200])),
  memorials: vi.fn(),
  chickens: vi.fn(),
  greens: vi.fn(),
  overlay: vi.fn(),
}));

vi.mock('./life/seasonal-candles', () => ({ prepareMemorialSites: fixtures.memorials }));
vi.mock('./life/chicken-yards', () => ({ placeChickens: fixtures.chickens }));

vi.mock('./raster/greens', () => ({
  GREENS: 'greens',
  createGreens: () => fixtures.greens,
}));
vi.mock('./raster/overlay', async (load) => ({
  ...(await load<typeof OverlayModule>()),
  createOverlay: () => fixtures.overlay,
}));
vi.mock('@mapbox/vector-tile', () => ({
  VectorTile: class {
    layers = {};
  },
}));
vi.mock('./raster/geometry', () => ({
  buildTileGeometry: fixtures.geometry,
  buildResidentialSites: fixtures.sites,
  createIdRegistry: () => ({ takeNew: () => [] }),
  transferables: () => [],
}));

vi.mock('pmtiles', async (load) => ({
  ...(await load<typeof PMtilesModule>()),
  PMTiles: class {
    constructor(source: unknown) {
      fixtures.source(source);
    }
    getHeader() {
      return Promise.resolve({
        minZoom: 7,
        maxZoom: 16,
        minLon: 123,
        minLat: 13,
        maxLon: 124,
        maxLat: 14,
      });
    }
    getZxy = fixtures.fetch;
  },
}));

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  fixtures.fetch.mockRejectedValue(new Error('network failure'));
  fixtures.geometry.mockImplementation((_layers, _registry, _tile, _zoom, active) =>
    active ? { residential: new Float64Array() } : {},
  );
});

/** A past with nothing in it. */
const HISTORY = {
  stops: [],
  moments: [],
  mapFrom: 2016,
  keep: [],
  countryside: true,
  features: [],
  settlements: [],
  firstSeen: {},
};

it.each([false, true])(
  'selects the pinned range source=%s and keeps Windows misses no-store',
  async (pinned) => {
    const scope = {
      postMessage: vi.fn(),
      onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
    };
    vi.stubGlobal('self', scope);
    vi.stubGlobal('navigator', { userAgent: 'Windows Chrome' });
    vi.stubGlobal('caches', undefined);
    const fetch = vi.fn(() => Promise.resolve(new Response(new Uint8Array(3), { status: 206 })));
    vi.stubGlobal('fetch', fetch);
    await import('./tiles.worker');
    const url = `https://fixture.test/tiles/map.pmtiles${pinned ? '?v=1234abcd' : ''}`;
    scope.onmessage!({ data: { type: 'init', url } } as MessageEvent<WorkerRequest>);
    await vi.waitFor(() => expect(fixtures.source).toHaveBeenCalledTimes(1));
    const source = fixtures.source.mock.calls[0]![0] as Source;
    expect(source.constructor.name).toBe(pinned ? RangeCacheSource.name : FetchSource.name);
    await source.getBytes(0, 3);
    expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ cache: 'no-store' }));
  },
);

it('extracts drawable sites only when active, while finishing queued supplemental work across deactivation', async () => {
  fixtures.fetch.mockResolvedValue({ data: new Uint8Array() });
  const scope = {
    postMessage: vi.fn(),
    onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  };
  vi.stubGlobal('self', scope);
  await import('./tiles.worker');
  const send = (data: WorkerRequest) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>);
  send({ type: 'init', url: '/test.pmtiles', fireworks: true, fireworksActive: false });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(1));
  for (const [n, active] of [false, true, false].entries()) {
    send({ type: 'fireworks', active });
    send({ type: 'tile', key: `12/${n}/2`, z: 12, x: n, y: 2 });
    await vi.waitFor(() => expect(fixtures.geometry).toHaveBeenCalledTimes(n + 1));
    expect(fixtures.geometry).toHaveBeenLastCalledWith(
      {},
      expect.anything(),
      { z: 12, x: n, y: 2 },
      16,
      active,
      false,
      false,
      false,
      false,
      false,
      0,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      true,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
    );
  }
  send({ type: 'residential', key: 'residential/12/1/2', z: 12, x: 1, y: 2 });
  await vi.waitFor(() => expect(fixtures.sites).toHaveBeenCalledTimes(1));
  expect(scope.postMessage).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: 'residential', sites: new Float64Array([1, 100, 200]) }),
    expect.any(Array),
  );
});

it.each([false, true])(
  'passes the folklore=%s pack capability, its lawns and dirt roads into tile extraction',
  async (folklore) => {
    fixtures.fetch.mockResolvedValue({ data: new Uint8Array() });
    const scope = {
      postMessage: vi.fn(),
      onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
    };
    vi.stubGlobal('self', scope);
    await import('./tiles.worker');
    const send = (data: WorkerRequest) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>);
    const own = !folklore;
    send({
      ...{ type: 'init', url: '/test.pmtiles' },
      ...{ folklore, harvest: own, lawns: own, parking: own, humps: folklore },
    });
    // Even while the archive's header is on its way.
    if (folklore) {
      send({ type: 'rivers' });
      send({ type: 'bamboo', share: 0.4 });
      send({ type: 'overgrowth' });
      send({ type: 'surfaces', unpaved: '7,3', concrete: '5' });
    }
    await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(1));
    send({ type: 'tile', key: '16/1/2', z: 16, x: 1, y: 2 });
    await vi.waitFor(() => expect(fixtures.geometry).toHaveBeenCalledOnce());
    expect(fixtures.geometry).toHaveBeenCalledWith(
      {},
      expect.anything(),
      { z: 16, x: 1, y: 2 },
      16,
      false,
      folklore,
      !folklore,
      folklore,
      !folklore,
      !folklore,
      folklore ? 0.4 : 0,
      folklore,
      folklore ? new Set(['osm:way/7', 'osm:way/10']) : undefined,
      undefined,
      undefined,
      undefined,
      true,
      folklore,
      undefined,
      folklore ? new Set(['osm:way/5']) : undefined,
      undefined,
      undefined,
    );
  },
);

it('has tiles wait for the quarters, and does without them when they fail', async () => {
  const quarters: Quarters = { bounds: [123, 13, 124, 14], rows: ['tc'] };
  for (const [answer, given] of [
    [() => Promise.resolve(Response.json(packQuarters(quarters))), quarters],
    [() => Promise.resolve(Response.json({ rows: [] })), undefined],
    [() => Promise.reject(new Error('timed out')), undefined],
  ] as const) {
    vi.resetModules();
    vi.clearAllMocks();
    fixtures.fetch.mockResolvedValue({ data: new Uint8Array() });
    const scope = {
      postMessage: vi.fn(),
      onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
    };
    vi.stubGlobal('self', scope);
    vi.stubGlobal('fetch', vi.fn(answer));
    await import('./tiles.worker');
    const send = (data: WorkerRequest) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>);
    send({ type: 'init', url: '/test.pmtiles' });
    send({ type: 'quarters', url: '/test.quarters.json' });
    send({ type: 'tile', key: '16/1/2', z: 16, x: 1, y: 2 });
    await vi.waitFor(() => expect(fixtures.geometry).toHaveBeenCalledOnce());
    expect(fixtures.geometry.mock.lastCall!.at(-9)).toEqual(given);
    const told = scope.postMessage.mock.calls.some(
      ([m]) => (m as { type: string }).type === 'quarters',
    );
    expect(told).toBe(!!given);
  }
});

it('has tiles of today wait for the roof colors, and does without them when they fail', async () => {
  const roofs: RoofColorsFile = {
    bounds: [123, 13, 124, 14],
    own: { blue: roofNumber('osm:way/7').toString(36) },
    mixes: [[10, 10, 10, 10, 10, 20, 10, 10, 10]],
    rows: ['.'],
  };
  for (const [answer, blue] of [
    [() => Promise.resolve(Response.json(packRoofColors(roofs))), 'blue'],
    [() => Promise.resolve(Response.json({ rows: [] })), undefined],
    [() => Promise.reject(new Error('timed out')), undefined],
  ] as const) {
    vi.resetModules();
    vi.clearAllMocks();
    fixtures.fetch.mockResolvedValue({ data: new Uint8Array() });
    const scope = {
      postMessage: vi.fn(),
      onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
    };
    vi.stubGlobal('self', scope);
    vi.stubGlobal('fetch', vi.fn(answer));
    await import('./tiles.worker');
    const send = (data: WorkerRequest) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>);
    send({ type: 'init', url: '/test.pmtiles' });
    send({ type: 'roofs', url: '/test.roofs.json' });
    send({ type: 'surfaces', promenades: { 'osm:way/9': 15 } });
    send({ type: 'tile', key: '16/1/2', z: 16, x: 1, y: 2 });
    await vi.waitFor(() => expect(fixtures.geometry).toHaveBeenCalledOnce());
    const given = fixtures.geometry.mock.lastCall!.at(-2) as RoofColors | undefined;
    expect(given?.own(roofNumber('osm:way/7'))).toBe(blue);
    expect(fixtures.geometry.mock.lastCall!.at(-1)).toEqual(new Map([['osm:way/9', 15]]));
    // Nobody measured the roofs of another year, and its promenade had no lamps yet.
    send({ type: 'history', history: HISTORY });
    send({ type: 'tile', key: '1573@16/1/2', z: 16, x: 1, y: 2, era: 1573 });
    await vi.waitFor(() => expect(fixtures.geometry).toHaveBeenCalledTimes(2));
    expect(fixtures.geometry.mock.lastCall!.at(-2)).toBeUndefined();
    expect(fixtures.geometry.mock.lastCall!.at(-1)).toBeUndefined();
  }
});

it('builds a tile of another year even where the archive has none', async () => {
  fixtures.fetch.mockResolvedValue(undefined);
  const scope = {
    postMessage: vi.fn(),
    onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  };
  vi.stubGlobal('self', scope);
  await import('./tiles.worker');
  const send = (data: WorkerRequest) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>);
  send({ type: 'init', url: '/test.pmtiles' });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(1));
  send({
    type: 'history',
    history: HISTORY,
  });
  send({ type: 'tile', key: '16/1/2', z: 16, x: 1, y: 2 });
  send({ type: 'tile', key: '1573@16/1/2', z: 16, x: 1, y: 2, era: 1573 });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(3));
  expect(scope.postMessage).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ key: '16/1/2', geometry: null }),
  );
  expect(fixtures.geometry).toHaveBeenCalledOnce();
  expect(fixtures.geometry.mock.calls[0]![0]).toHaveProperty('history_poi');
  // Its roofs keep to what is known of them.
  expect(fixtures.geometry.mock.lastCall!.at(-9)).toBe(false);
  // Nobody knows of a lone lamp then.
  expect(fixtures.geometry.mock.lastCall!.at(-6)).toBe(false);
});

it('identifies failed drawable and residential requests so their queue slots can be released', async () => {
  const scope = {
    postMessage: vi.fn(),
    onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  };
  vi.stubGlobal('self', scope);
  await import('./tiles.worker');
  scope.onmessage!({
    data: { type: 'init', url: '/test.pmtiles', fireworks: true },
  } as MessageEvent<WorkerRequest>);
  await vi.waitFor(() =>
    expect(scope.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'header' })),
  );
  for (const type of ['tile', 'residential'] as const) {
    const key = `${type}/12/1/2`;
    scope.onmessage!({ data: { type, key, z: 12, x: 1, y: 2 } } as MessageEvent<WorkerRequest>);
    await vi.waitFor(() =>
      expect(scope.postMessage).toHaveBeenCalledWith({
        type: 'error',
        key,
        message: 'network failure',
      }),
    );
  }
});

it('prepares memorial sites once at archive maximum zoom for capable packs before any preview', async () => {
  fixtures.fetch.mockResolvedValue({ data: new Uint8Array() });
  const life = {};
  fixtures.geometry.mockReturnValue({ life });
  const scope = {
    postMessage: vi.fn(),
    onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  };
  vi.stubGlobal('self', scope);
  await import('./tiles.worker');
  const send = (data: WorkerRequest) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>);
  send({ type: 'init', url: '/test.pmtiles', memorials: false });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(1));
  send({ type: 'tile', key: '16/1/2', z: 16, x: 1, y: 2 });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(2));
  expect(fixtures.memorials).not.toHaveBeenCalled();
  send({ type: 'init', url: '/test.pmtiles', memorials: true });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(3));
  send({ type: 'tile', key: '15/1/2', z: 15, x: 1, y: 2 });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(4));
  expect(fixtures.memorials).not.toHaveBeenCalled();
  send({ type: 'tile', key: '16/1/3', z: 16, x: 1, y: 3 });
  await vi.waitFor(() => expect(fixtures.memorials).toHaveBeenCalledOnce());
  expect(fixtures.memorials).toHaveBeenCalledWith({ z: 16, x: 1, y: 3 }, life);
});

it('places chickens in the closest tiles, for a city whose roosters are heard', async () => {
  fixtures.fetch.mockResolvedValue({ data: new Uint8Array() });
  const life = {};
  fixtures.geometry.mockReturnValue({ life });
  const scope = {
    postMessage: vi.fn(),
    onmessage: null as ((event: MessageEvent<WorkerRequest>) => void) | null,
  };
  vi.stubGlobal('self', scope);
  await import('./tiles.worker');
  const send = (data: WorkerRequest) => scope.onmessage!({ data } as MessageEvent<WorkerRequest>);
  const asked = async (data: WorkerRequest) => {
    const answers = scope.postMessage.mock.calls.length;
    send(data);
    await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(answers + 1));
  };
  for (const roosters of [false, true]) {
    await asked({ type: 'init', url: '/test.pmtiles', ...(roosters && { roosters }) });
    for (const z of [15, 16]) await asked({ type: 'tile', key: `${z}/1/2`, z, x: 1, y: 2 });
  }
  expect(fixtures.chickens.mock.calls).toEqual([[{ z: 16, x: 1, y: 2 }, life]]);
});

it('has old giants today and in the years just before, by the houses of today, and none long ago', async () => {
  const scope = { postMessage: vi.fn(), onmessage: null as ((event: object) => void) | null };
  vi.stubGlobal('self', scope);
  vi.stubGlobal('navigator', { userAgent: 'Linux' });
  vi.stubGlobal('caches', undefined);
  fixtures.fetch.mockResolvedValue({ data: new ArrayBuffer(0) });
  fixtures.geometry.mockReturnValue({ life: {} });
  await import('./tiles.worker');
  const send = (data: object) => scope.onmessage!({ data });
  const old = { share: 1, kinds: [{ look: 'grand', to: 1 }] };
  send({ type: 'init', url: 'https://fixture.test/map.pmtiles' });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalled());
  send({ type: 'old', old });
  send({ type: 'planting', planting: { creeks: 0.5, places: {} } });
  send({ type: 'history', history: HISTORY });
  for (const era of [undefined, 2017, 1945]) {
    fixtures.geometry.mockClear();
    send({ type: 'tile', key: `${era}`, z: 16, x: 1, y: 2, ...(era && { era }) });
    await vi.waitFor(() => expect(fixtures.geometry).toHaveBeenCalled());
    const args = fixtures.geometry.mock.lastCall!;
    expect(args[14], `${era}`).toEqual(era === 1945 ? undefined : old);
    expect(args[15], `${era}`).toEqual(era ? {} : undefined);
    // Its creeks had their trees then too.
    expect(args[18], `${era}`).toEqual({ creeks: 0.5, ...(era !== 1945 && { places: {} }) });
  }
});

it('adds what satellites see, also where the archive has no tile, but not long ago', async () => {
  const scope = { postMessage: vi.fn(), onmessage: null as ((event: object) => void) | null };
  vi.stubGlobal('self', scope);
  const grown = { extent: 4096, length: 0 };
  fixtures.greens.mockResolvedValue(grown);
  await import('./tiles.worker');
  const send = (data: object) => scope.onmessage!({ data });
  send({ type: 'init', url: '/test.pmtiles' });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalled());
  send({ type: 'greens', url: '/test.greens.pmtiles' });
  send({ type: 'history', history: HISTORY });
  for (const [era, data] of [[undefined, new ArrayBuffer(0)], [undefined], [1945]] as const) {
    fixtures.geometry.mockClear();
    fixtures.fetch.mockResolvedValue(data && { data });
    send({ type: 'tile', key: 'a', z: 16, x: 1, y: 2, ...(era && { era }) });
    await vi.waitFor(() => expect(fixtures.geometry).toHaveBeenCalled());
    const layers = fixtures.geometry.mock.lastCall![0] as Record<string, unknown>;
    expect(layers.greens, `${era}`).toBe(era ? undefined : grown);
  }
});

it('adds what another archive has, also where the own one has no tile', async () => {
  vi.resetModules();
  const scope = { postMessage: vi.fn(), onmessage: null as ((event: object) => void) | null };
  vi.stubGlobal('self', scope);
  const roads = { extent: 4096, length: 0 };
  await import('./tiles.worker');
  const send = (data: object) => scope.onmessage!({ data });
  send({ type: 'init', url: '/test.pmtiles' });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalled());
  send({
    type: 'overlay',
    url: '/test.beyond.pmtiles',
    cover: { z: 0, x: 0, y: 0, rows: ['#'], from: 0 },
  });
  for (const [data, added] of [
    [new ArrayBuffer(0), { roads }],
    [undefined, { roads }],
    [undefined, undefined],
    [undefined, MISSED],
  ] as const) {
    fixtures.geometry.mockClear();
    scope.postMessage.mockClear();
    fixtures.fetch.mockResolvedValue(data && { data });
    fixtures.overlay.mockResolvedValue(added);
    send({ type: 'tile', key: 'a', z: 16, x: 1, y: 2 });
    await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalled());
    expect(fixtures.overlay).toHaveBeenLastCalledWith({ z: 16, x: 1, y: 2 });
    if (typeof added === 'object') {
      expect(fixtures.geometry.mock.lastCall![0]).toMatchObject({ roads: { length: 0 } });
      continue;
    }
    expect(fixtures.geometry).not.toHaveBeenCalled();
    // One that it missed is asked for again.
    expect(scope.postMessage.mock.lastCall![0]).toMatchObject({ partial: added === MISSED });
  }
  // The greens come first, so what is traced there wins from a park of the same height.
  fixtures.overlay.mockResolvedValue({ roads });
  fixtures.greens.mockResolvedValue({ extent: 4096, length: 0 });
  send({ type: 'greens', url: '/test.greens.pmtiles' });
  fixtures.geometry.mockClear();
  send({ type: 'tile', key: 'a', z: 16, x: 1, y: 2 });
  await vi.waitFor(() => expect(fixtures.geometry).toHaveBeenCalled());
  expect(Object.keys(fixtures.geometry.mock.lastCall![0] as object)).toEqual(['greens', 'roads']);
});

it('parts a row of houses today and in the years before the map', async () => {
  const scope = { postMessage: vi.fn(), onmessage: null as ((event: object) => void) | null };
  vi.stubGlobal('self', scope);
  const at = { z: 16, x: 55195, y: 30266 };
  const corners = [[1000, 1000], [2000, 1000], [2000, 1070], [1000, 1070]].map(([x, y]) => ({ x: x!, y: y! })); // prettier-ignore
  const layer = (properties: object) => ({
    extent: 4096,
    length: 1,
    feature: () => ({ type: 3, properties, loadGeometry: () => [[...corners, corners[0]!]] }),
  });
  const ring = packRing(corners.map((corner): LngLat => tileToLngLat(at, corner)));
  fixtures.fetch.mockResolvedValue(undefined);
  fixtures.overlay.mockResolvedValue({
    buildings: layer({ id: 'osm:way/7', class: 'building', height: 6 }),
    sites: layer({ id: 'osm:way/7', class: 'row', ring, long: 7 }),
  });
  await import('./tiles.worker');
  const send = (data: object) => scope.onmessage!({ data });
  send({ type: 'init', url: '/test.pmtiles' });
  await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalled());
  send({ type: 'overlay', url: '/test.houses.pmtiles', cover: { z: 0, x: 0, y: 0, rows: ['#'], from: 0 } }); // prettier-ignore
  const [west, north] = tileToLngLat(at, { x: 0, y: 0 });
  const [east, south] = tileToLngLat(at, { x: 4096, y: 4096 });
  const town = { id: 'history/town', name: 'Town', start_year: 1900, end_year: 2016, houses: 'today', ring: [[west, north], [east, north], [east, south], [west, south], [west, north]] }; // prettier-ignore
  send({ type: 'history', history: { ...HISTORY, settlements: [town] } });
  for (const era of [undefined, 2000]) {
    fixtures.geometry.mockClear();
    send({ type: 'tile', key: 'a', ...at, ...(era && { era }) });
    await vi.waitFor(() => expect(fixtures.geometry).toHaveBeenCalled());
    const layers = fixtures.geometry.mock.lastCall![0] as Record<string, { length: number; feature: (i: number) => { properties: { id: string } } }>; // prettier-ignore
    const ids = Object.values(layers).flatMap((of) => Array.from({ length: of.length }, (_, i) => of.feature(i).properties.id)); // prettier-ignore
    expect(ids, `${era}`).toContain('osm:way/7/3');
    expect(ids, `${era}`).not.toContain('osm:way/7');
  }
});
