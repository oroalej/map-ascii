/**
 * Building footprints missing from OSM: the machine-mapped ones (Google Open Buildings, Microsoft…)
 * in Overture Maps' monthly release, GeoParquet files in a public AWS open-data bucket. The files
 * cover the world, so only their footers and the parts near the city are read, with range requests.
 */
import { readFile, rename } from 'node:fs/promises';
import type { BBox } from '@atlas/shared';
import {
  parquetMetadataAsync,
  parquetReadObjects,
  type AsyncBuffer,
  type RowGroup,
} from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { bboxContains, bboxesOverlap } from './geo';
import { writeJson } from './io';

const bucket = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com';
const maxRequests = 16;
const maxAttempts = 5;
const requestTimeoutMs = 60_000;

export type OpenBuilding = {
  /** Overture's id. */
  id: string;
  /** The dataset the footprint comes from, e.g. "Google Open Buildings". */
  source: string;
  /** How sure that dataset is that this is a building (0–1), when it says. */
  confidence?: number;
  /** Closed outer ring; courtyards are dropped. */
  ring: [number, number][];
};

export type OpenBuildings = {
  /** Overture release, e.g. "2026-12-16.0". */
  release: string;
  bbox: BBox;
  buildings: OpenBuilding[];
};

/** The columns read from a building file. */
export type BuildingRow = {
  id: string;
  geometry: Uint8Array;
  sources: { dataset: string; confidence?: number | null }[];
  bbox: { xmin: number; ymin: number; xmax: number; ymax: number };
};

/** The newest `release/<date>.<n>/` in a bucket listing. */
export function latestRelease(listing: string): string {
  const releases = [...listing.matchAll(/<Prefix>release\/(\d{4}-\d{2}-\d{2})\.(\d+)\/<\/Prefix>/g)]
    .map(([, date, n]) => ({ date: date!, n: Number(n) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.n - b.n);
  const newest = releases.at(-1);
  if (!newest) throw new Error('Overture: no release in the bucket listing');
  return `${newest.date}.${newest.n}`;
}

/** Whether a row group can hold rows inside `bbox`, going by its column statistics. */
export function groupMayOverlap(group: Pick<RowGroup, 'columns'>, bbox: BBox): boolean {
  const statistics = (name: string) =>
    group.columns.find((c) => c.meta_data?.path_in_schema.join('.') === `bbox.${name}`)?.meta_data
      ?.statistics;
  // A missing statistic rules nothing out.
  const min = (name: string) => Number(statistics(name)?.min_value ?? -Infinity);
  const max = (name: string) => Number(statistics(name)?.max_value ?? Infinity);
  return bboxesOverlap([min('xmin'), min('ymin'), max('xmax'), max('ymax')], bbox);
}

/** Twice a ring's area, taken from its first point to keep precision. */
const ringSize = (ring: [number, number][]) => {
  const [x0, y0] = ring[0]!;
  return Math.abs(
    ring.reduce((sum, [x, y], i) => {
      const [nx, ny] = ring[(i + 1) % ring.length]!;
      return sum + (x - x0) * (ny - y0) - (nx - x0) * (y - y0);
    }, 0),
  );
};

const round = (n: number) => Math.round(n * 1e7) / 1e7;

/** The outer ring of a 2D WKB Polygon, or of a MultiPolygon's largest part. */
export function wkbOuterRing(wkb: Uint8Array): [number, number][] {
  const view = new DataView(wkb.buffer, wkb.byteOffset, wkb.byteLength);
  let offset = 0;
  /** Read a geometry's header: its type, its count of rings or parts, and its number reader. */
  const header = () => {
    const little = view.getUint8(offset) === 1;
    const type = view.getUint32(offset + 1, little);
    offset += 5;
    const uint = () => {
      offset += 4;
      return view.getUint32(offset - 4, little);
    };
    const double = () => {
      offset += 8;
      return view.getFloat64(offset - 8, little);
    };
    return { type, uint, double };
  };
  const polygon = ({ type, uint, double }: ReturnType<typeof header>) => {
    if (type !== 3) throw new Error(`Overture: expected a building polygon, got WKB type ${type}`);
    const rings = Array.from({ length: uint() }, () =>
      Array.from({ length: uint() }, (): [number, number] => [double(), double()]),
    );
    if (!rings[0]?.length) throw new Error('Overture: building polygon without an outer ring');
    return rings[0];
  };

  const first = header();
  const parts =
    first.type === 6
      ? Array.from({ length: first.uint() }, () => polygon(header()))
      : [polygon(first)];
  if (!parts.length) throw new Error('Overture: building without polygons');
  const largest = parts.reduce((a, b) => (ringSize(b) > ringSize(a) ? b : a));
  return largest.map(([lng, lat]) => [round(lng), round(lat)]);
}

/** The rows inside `bbox` that owe nothing to OSM, whose own buildings come from Overpass. */
export function openBuildings(rows: BuildingRow[], bbox: BBox): OpenBuilding[] {
  const found: OpenBuilding[] = [];
  for (const { id, geometry, sources, bbox: b } of rows) {
    if (!bboxesOverlap([b.xmin, b.ymin, b.xmax, b.ymax], bbox)) continue;
    if (sources.some((source) => source.dataset === 'OpenStreetMap')) continue;
    const [source] = sources;
    if (!source) throw new Error(`Overture: building ${id} has no source`);
    found.push({
      id,
      source: source.dataset,
      ...(source.confidence != null && { confidence: source.confidence }),
      ring: wkbOuterRing(geometry),
    });
  }
  return found;
}

let running = 0;
const waiting: (() => void)[] = [];

/** Run `task` once fewer than `maxRequests` others are running. */
async function limited<T>(task: () => Promise<T>): Promise<T> {
  // A finished task hands its place straight to the next in line, so `running` stays put.
  if (running >= maxRequests) await new Promise<void>((resolve) => waiting.push(resolve));
  else running++;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

/** GET from the bucket (`range` is [start, end), in bytes), retrying a busy server or lost connection. */
const get = (pathAndQuery: string, range?: [number, number]): Promise<ArrayBuffer> =>
  limited(async () => {
    for (let attempt = 1; ; attempt++) {
      let problem: string;
      let cause: unknown;
      try {
        const response = await fetch(`${bucket}/${pathAndQuery}`, {
          headers: range ? { range: `bytes=${range[0]}-${range[1] - 1}` } : {},
          signal: AbortSignal.timeout(requestTimeoutMs),
        });
        if (response.status === (range ? 206 : 200)) return await response.arrayBuffer();
        await response.body?.cancel();
        problem = `HTTP ${response.status}`;
        if (response.status < 500) attempt = maxAttempts;
      } catch (error) {
        problem = `connection failed (${error instanceof Error ? error.message : String(error)})`;
        cause = error;
      }
      if (attempt >= maxAttempts) {
        throw new Error(`Overture ${pathAndQuery}: ${problem}`, { cause });
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
    }
  });

const getText = async (query: string) => new TextDecoder().decode(await get(query));

/** Every building file of a release, with its size. */
async function listFiles(release: string): Promise<{ key: string; size: number }[]> {
  const prefix = encodeURIComponent(`release/${release}/theme=buildings/type=building/`);
  const files: { key: string; size: number }[] = [];
  let token: string | undefined;
  do {
    const page = await getText(
      `?list-type=2&prefix=${prefix}${token ? `&continuation-token=${encodeURIComponent(token)}` : ''}`,
    );
    for (const [, key, size] of page.matchAll(/<Key>([^<]*)<\/Key>.*?<Size>(\d+)<\/Size>/gs)) {
      files.push({ key: key!, size: Number(size) });
    }
    token = /<NextContinuationToken>([^<]*)</.exec(page)?.[1];
  } while (token);
  if (!files.length) throw new Error(`Overture: release ${release} has no building files`);
  return files;
}

/** Leave geometry as WKB, so that only the rows kept are decoded. */
const parsers = {
  geometryFromBytes: (bytes: Uint8Array) => bytes,
  geographyFromBytes: (bytes: Uint8Array) => bytes,
};

/** The wanted buildings of one file. */
async function readBuildings(key: string, size: number, bbox: BBox): Promise<OpenBuilding[]> {
  const path = key.split('/').map(encodeURIComponent).join('/');
  const file: AsyncBuffer = {
    byteLength: size,
    slice: (start, end = size) => get(path, [start, end]),
  };
  const metadata = await parquetMetadataAsync(file);
  const reads: Promise<OpenBuilding[]>[] = [];
  let rowStart = 0;
  for (const group of metadata.row_groups) {
    const rowEnd = rowStart + Number(group.num_rows);
    if (groupMayOverlap(group, bbox)) {
      reads.push(
        parquetReadObjects({
          file,
          metadata,
          rowStart,
          rowEnd,
          columns: ['id', 'geometry', 'sources', 'bbox'],
          compressors,
          parsers,
        }).then((rows) => openBuildings(rows as BuildingRow[], bbox)),
      );
    }
    rowStart = rowEnd;
  }
  return (await Promise.all(reads)).flat();
}

/** The saved download at `path`, or undefined when there is none. */
async function readSaved(path: string): Promise<OpenBuildings | undefined> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as OpenBuildings;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * Building footprints around `bbox` that OSM lacks, from the newest Overture release, saved at
 * `path`. A saved download covering `bbox` is reused as is (it may reach further) until refreshed.
 */
export async function fetchOpenBuildings(
  bbox: BBox,
  path: string,
  { offline, refresh = false }: { offline: boolean; refresh?: boolean },
): Promise<OpenBuildings> {
  if (offline || !refresh) {
    const saved = await readSaved(path);
    if (saved && bboxContains(saved.bbox, bbox)) {
      console.log(`  cached ${path}`);
      return saved;
    }
  }
  if (offline) {
    throw new Error(
      `--offline: no cached open buildings at ${path} covering ${JSON.stringify(bbox)}`,
    );
  }
  const release = latestRelease(
    await getText(`?list-type=2&prefix=${encodeURIComponent('release/')}&delimiter=/`),
  );
  const files = await listFiles(release);
  console.log(`  downloading open buildings from Overture ${release} (${files.length} files)…`);
  const found = await Promise.all(files.map(({ key, size }) => readBuildings(key, size, bbox)));
  const buildings = found.flat().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const result: OpenBuildings = { release, bbox, buildings };
  // Whole or not at all: an interrupted write must not pass for a saved download.
  await writeJson(`${path}.partial`, result);
  await rename(`${path}.partial`, path);
  return result;
}
