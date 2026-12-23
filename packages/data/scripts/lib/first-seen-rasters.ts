/**
 * Google's Open Buildings 2.5D Temporal rasters: one picture per year (2016 on) of how sure a
 * model is, from 0 to 1, that a spot is a building. They are Cloud-Optimized GeoTIFFs in UTM in a
 * public bucket covering much of the world, so only the blocks over the city are read, with range
 * requests, and only the presence band, at 1 m: the files hold that as a ready-made average of
 * their 0.5 m cells, and the pictures behind them are coarser still.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import type { BBox, LngLat } from '@atlas/shared';
import {
  BaseClient,
  BaseResponse,
  fromCustomClient,
  type BlockedSourceOptions,
  type GeoTIFFImage,
  type RemoteSourceOptions,
} from 'geotiff';
import { bboxContains, bboxesOverlap } from './geo';

const api = 'https://storage.googleapis.com/storage/v1/b/open-buildings-temporal-data/o';
const bucket = 'https://storage.googleapis.com/open-buildings-temporal-data';
const PRESENCE_BAND = 'building_presence';
/** Grid cells hold presence as 0–200, so half a percent per step. */
const SCALE = 200;
const NO_DATA = 255;
/** The years in the data set's first (and so far only) version. */
export const YEARS = [2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023] as const;
const maxAttempts = 5;
const requestTimeoutMs = 60_000;
const maxWindows = 16;
const WINDOW = 512;

const compress = promisify(gzip);
const expand = promisify(gunzip);

/** The UTM zone (1–60) of a longitude. */
export const utmZone = (lng: number) => Math.min(60, Math.floor((lng + 180) / 6) + 1);

/** The EPSG code of a WGS 84 UTM zone. */
export const utmEpsg = (zone: number, south: boolean) => (south ? 32_700 : 32_600) + zone;

/** WGS 84 to UTM meters (Krüger's series, good to under a millimeter inside the zone). */
export function toUtm([lng, lat]: LngLat, zone: number, south = lat < 0): LngLat {
  const flattening = 1 / 298.257223563;
  const n = flattening / (2 - flattening);
  const radius = (6_378_137 / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64);
  const series = [
    n / 2 - (2 / 3) * n ** 2 + (5 / 16) * n ** 3,
    (13 / 48) * n ** 2 - (3 / 5) * n ** 3,
    (61 / 240) * n ** 3,
  ];
  const lambda = ((lng - (zone * 6 - 183)) * Math.PI) / 180;
  const sine = Math.sin((lat * Math.PI) / 180);
  const e = (2 * Math.sqrt(n)) / (1 + n);
  const t = Math.sinh(Math.atanh(sine) - e * Math.atanh(e * sine));
  const xi = Math.atan2(t, Math.cos(lambda));
  const eta = Math.atanh(Math.sin(lambda) / Math.hypot(1, t));
  let [x, y] = [eta, xi];
  series.forEach((a, i) => {
    const k = 2 * (i + 1);
    x += a * Math.cos(k * xi) * Math.sinh(k * eta);
    y += a * Math.sin(k * xi) * Math.cosh(k * eta);
  });
  return [500_000 + 0.9996 * radius * x, (south ? 10_000_000 : 0) + 0.9996 * radius * y];
}

/** The part of a manifest that says where its files are. */
export type Manifest = {
  uriPrefix: string;
  bands: { id: string; tilesetBandIndex?: number }[];
  tilesets: {
    crs: string;
    sources: {
      uris: string[];
      affineTransform: { scaleX: number; translateX: number; scaleY: number; translateY: number };
      dimensions: { width: number; height: number };
    }[];
  }[];
};

export type RasterSource = { url: string; band: number; bbox: BBox };

/** A manifest's files over `bbox` (meters in the manifest's own zone). */
export function sourcesOver(manifest: Manifest, bbox: BBox): RasterSource[] {
  const presence = manifest.bands.find((b) => b.id === PRESENCE_BAND);
  if (!presence) throw new Error(`Open Buildings Temporal: no ${PRESENCE_BAND} band`);
  const prefix = manifest.uriPrefix.replace(/^gs:\/\/[^/]+\//, '');
  return manifest.tilesets.flatMap(({ sources }) =>
    sources.flatMap(({ uris, affineTransform: t, dimensions: d }) => {
      const box: BBox = [
        t.translateX,
        t.translateY + t.scaleY * d.height,
        t.translateX + t.scaleX * d.width,
        t.translateY,
      ];
      if (!bboxesOverlap(box, bbox)) return [];
      return [
        { url: `${bucket}/${prefix}${uris[0]!}`, band: presence.tilesetBandIndex ?? 0, bbox: box },
      ];
    }),
  );
}

/** Building presence over `bbox` in one year, in 1 m cells, row 0 at the north edge. */
export type PresenceGrid = {
  year: number;
  epsg: number;
  /** Whole meters, [west, south, east, north]. */
  bbox: BBox;
  width: number;
  height: number;
  values: Uint8Array;
};

/** The index of the cell whose south-west corner is (x, y) in UTM meters; -1 outside the grid. */
export function cellAt(
  { bbox: [west, , , north], width, height }: PresenceGrid,
  x: number,
  y: number,
) {
  const column = x - west;
  const row = north - y - 1;
  return column < 0 || row < 0 || column >= width || row >= height ? -1 : row * width + column;
}

/** The presence (0–1) in a cell, or undefined where the pictures have none. */
export function presenceAt({ values }: PresenceGrid, cell: number): number | undefined {
  const value = values[cell];
  return value === undefined || value === NO_DATA ? undefined : value / SCALE;
}

/** An empty grid over `bbox`, grown to whole meters. */
export function emptyGrid(year: number, epsg: number, [w, s, e, n]: BBox): PresenceGrid {
  const bbox: BBox = [Math.floor(w), Math.floor(s), Math.ceil(e), Math.ceil(n)];
  const width = bbox[2] - bbox[0];
  const height = bbox[3] - bbox[1];
  return { year, epsg, bbox, width, height, values: new Uint8Array(width * height).fill(NO_DATA) };
}

/** Copy raster values (1 m, north-up, `width` wide, from `west`/`north`) into the grid. */
export function paste(
  grid: PresenceGrid,
  raster: ArrayLike<number>,
  { west, north, width }: { west: number; north: number; width: number },
) {
  for (let i = 0; i < raster.length; i++) {
    const value = raster[i]!;
    // No-data is -99; NaN fails the comparison too.
    if (!(value >= 0)) continue;
    const cell = cellAt(grid, west + (i % width), north - Math.floor(i / width) - 1);
    if (cell >= 0) grid.values[cell] = Math.round(Math.min(1, value) * SCALE);
  }
}

/** The part of a grid over `bbox`, which it must contain. */
export function cropGrid(grid: PresenceGrid, bbox: BBox): PresenceGrid {
  const part = emptyGrid(grid.year, grid.epsg, bbox);
  if (part.bbox.every((edge, i) => edge === grid.bbox[i])) return grid;
  for (let row = 0; row < part.height; row++) {
    const start = cellAt(grid, part.bbox[0], part.bbox[3] - row - 1);
    part.values.set(grid.values.subarray(start, start + part.width), row * part.width);
  }
  return part;
}

/** GET with retries for a busy server or a lost connection; the body is part of the attempt. */
async function get(
  url: string,
  headers: RequestInit['headers'] = {},
): Promise<{ status: number; headers: Headers; data: ArrayBuffer }> {
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let cause: unknown;
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(requestTimeoutMs) });
      const data = await response.arrayBuffer();
      if (response.ok) return { status: response.status, headers: response.headers, data };
      problem = `HTTP ${response.status}`;
      if (response.status < 500 && response.status !== 429) attempt = maxAttempts;
    } catch (error) {
      problem = `connection failed (${error instanceof Error ? error.message : String(error)})`;
      cause = error;
    }
    if (attempt >= maxAttempts) {
      throw new Error(`Open Buildings Temporal ${url}: ${problem}`, { cause });
    }
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
  }
}

const getJson = async <T>(url: string) =>
  JSON.parse(new TextDecoder().decode((await get(url)).data)) as T;

class FinishedResponse extends BaseResponse {
  constructor(private readonly result: Awaited<ReturnType<typeof get>>) {
    super();
  }
  override get ok() {
    return true;
  }
  override get status() {
    return this.result.status;
  }
  override getHeader(name: string) {
    return this.result.headers.get(name) ?? undefined;
  }
  override getData() {
    return Promise.resolve(this.result.data);
  }
}

/** geotiff's own client gives up at the first dropped connection. */
class RetryingClient extends BaseClient {
  override async request({ headers }: RequestInit = {}) {
    return new FinishedResponse(await get(this.url, headers));
  }
}

/** The names of the bucket's manifests for a UTM zone, by year. */
async function listManifests(epsg: number): Promise<Map<number, string[]>> {
  const byYear = new Map<number, string[]>();
  let token = '';
  do {
    const page = await getJson<{ nextPageToken?: string; items?: { name: string }[] }>(
      `${api}?prefix=${encodeURIComponent('v1/manifests/')}&fields=nextPageToken,items(name)` +
        `&maxResults=1000&pageToken=${encodeURIComponent(token)}`,
    );
    for (const { name } of page.items ?? []) {
      const [, zone, year] = /_EPSG_(\d+)_(\d{4})_\d{2}_\d{2}\.json$/.exec(name) ?? [];
      if (Number(zone) !== epsg) continue;
      byYear.set(Number(year), [...(byYear.get(Number(year)) ?? []), name]);
    }
    token = page.nextPageToken ?? '';
  } while (token);
  return byYear;
}

/** The file's image with 1 m cells: an overview half the size of the full one. */
async function meterImage({ url, bbox }: RasterSource): Promise<GeoTIFFImage> {
  // Room for every window being read at once: a block evicted halfway fails the read.
  const options: RemoteSourceOptions & BlockedSourceOptions = { cacheSize: 1024 };
  const tiff = await fromCustomClient(new RetryingClient(url), options);
  for (let i = 0, count = await tiff.getImageCount(); i < count; i++) {
    const image = await tiff.getImage(i);
    if (image.getWidth() === bbox[2] - bbox[0]) return image;
  }
  throw new Error(`Open Buildings Temporal ${url}: no image with 1 m cells`);
}

/** Read one file's presence over the grid into it. */
async function readSource(source: RasterSource, grid: PresenceGrid): Promise<void> {
  const image = await meterImage(source);
  const [west, , , north] = source.bbox;
  const left = Math.max(0, grid.bbox[0] - west);
  const top = Math.max(0, north - grid.bbox[3]);
  const right = Math.min(image.getWidth(), grid.bbox[2] - west);
  const bottom = Math.min(image.getHeight(), north - grid.bbox[1]);
  const windows: [number, number, number, number][] = [];
  // Along the file's own blocks, so that none is read twice.
  for (let y = Math.floor(top / WINDOW) * WINDOW; y < bottom; y += WINDOW)
    for (let x = Math.floor(left / WINDOW) * WINDOW; x < right; x += WINDOW)
      windows.push([
        Math.max(x, left),
        Math.max(y, top),
        Math.min(x + WINDOW, right),
        Math.min(y + WINDOW, bottom),
      ]);
  const worker = async () => {
    for (let window = windows.pop(); window; window = windows.pop()) {
      const rasters = await image.readRasters({ samples: [source.band], window });
      const raster = (rasters as unknown as ArrayLike<number>[])[0]!;
      const [x, y, x1] = window;
      paste(grid, raster, { west: west + x, north: north - y, width: x1 - x });
    }
  };
  await Promise.all(Array.from({ length: maxWindows }, worker));
}

/** A file's own name, which is the same in every year's folder. */
const tileName = ({ url }: RasterSource) => url.slice(url.lastIndexOf('/') + 1);

const savedPaths = (dir: string, year: number) => ({
  header: join(dir, `presence-${year}.json`),
  values: join(dir, `presence-${year}.bin.gz`),
});

/** A saved year covering `bbox`, or undefined. */
async function readSaved(
  dir: string,
  year: number,
  epsg: number,
  bbox: BBox,
): Promise<PresenceGrid | undefined> {
  const path = savedPaths(dir, year);
  try {
    const header = JSON.parse(await readFile(path.header, 'utf8')) as Omit<PresenceGrid, 'values'>;
    if (header.epsg !== epsg || !bboxContains(header.bbox, bbox)) return undefined;
    const values = new Uint8Array(await expand(await readFile(path.values)));
    return cropGrid({ ...header, values }, bbox);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Save a year; the header goes last, so an interrupted write isn't taken for a download. */
async function save(dir: string, { values, ...header }: PresenceGrid): Promise<void> {
  const path = savedPaths(dir, header.year);
  await mkdir(dir, { recursive: true });
  for (const [file, data] of [
    [path.values, await compress(values)],
    [path.header, JSON.stringify(header) + '\n'],
  ] as const) {
    await writeFile(`${file}.partial`, data);
    await rename(`${file}.partial`, file);
  }
}

/**
 * Building presence over `bbox` (meters in UTM zone `epsg`) for each of `years`, one at a time:
 * a year is a few hundred megabytes for a large city. Each is saved in `dir` and reused (the pictures
 * don't change); a saved year covering more is cut down.
 */
export async function* presenceGrids(
  bbox: BBox,
  epsg: number,
  years: readonly number[],
  dir: string,
  { offline }: { offline: boolean },
): AsyncGenerator<PresenceGrid> {
  let manifests: Map<number, string[]> | undefined;
  for (const year of years) {
    const saved = await readSaved(dir, year, epsg, bbox);
    if (saved) {
      yield saved;
      continue;
    }
    if (offline) throw new Error(`--offline: no saved presence for ${year} covering the city`);
    manifests ??= await listManifests(epsg);
    const sources = (
      await Promise.all(
        (manifests.get(year) ?? []).map(async (name) =>
          sourcesOver(await getJson<Manifest>(`${bucket}/${name}`), bbox),
        ),
      )
    )
      .flat()
      .sort((a, b) => (tileName(a) < tileName(b) ? -1 : 1));
    if (!sources.length)
      throw new Error(`Open Buildings Temporal: nothing over the city in ${year}`);
    console.log(`  downloading ${year} (${sources.length} rasters)…`);
    const grid = emptyGrid(year, epsg, bbox);
    // Where files of neighboring manifests overlap, the last one wins: the same one every year.
    for (const source of sources) await readSource(source, grid);
    await save(dir, grid);
    yield grid;
  }
}
