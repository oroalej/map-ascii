/**
 * Meta and WRI's canopy height map (version 2, CC BY 4.0): how high the leaves are above the ground,
 * in whole meters, as a model reads it off satellite pictures. They are Cloud-Optimized GeoTIFFs in
 * a public bucket, one for each web-mercator tile of zoom 10 and named by its quadkey, all on one
 * grid of cells, so only the blocks over the city are read, with range requests.
 */
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import type { BBox, LngLat } from '@atlas/shared';
import { openRemoteTiff, readDownload, saveDownload } from './remote-raster';

const bucket =
  'https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm';
const FILE_ZOOM = 10;
const FILE_CELLS = 32_768;
/** Cells round the equator: 1.19 m each there, and less the further from it. */
const WORLD_CELLS = FILE_CELLS * 2 ** FILE_ZOOM;
const EQUATOR_M = 2 * Math.PI * 6_378_137;
/** The files' own blocks. */
const WINDOW = 512;
const maxWindows = 16;
/** The most cells a city has to a side, some 76 km: ids of trees start over after so many (canopy.ts). */
export const MOST_CELLS = 0x10000;

const compress = promisify(gzip);
const expand = promisify(gunzip);

/** Where a place is in the world's cells, east and south of its north-west corner. */
export function toCells([lng, lat]: readonly number[]): LngLat {
  const sine = Math.sin((lat! * Math.PI) / 180);
  return [(lng! / 360 + 0.5) * WORLD_CELLS, (0.5 - Math.atanh(sine) / (2 * Math.PI)) * WORLD_CELLS];
}

export const fromCells = ([x, y]: readonly number[]): LngLat => [
  (x! / WORLD_CELLS - 0.5) * 360,
  (Math.atan(Math.sinh((0.5 - y! / WORLD_CELLS) * 2 * Math.PI)) * 180) / Math.PI,
];

/** A cell's side on the ground at a latitude, m. */
export const cellMeters = (lat: number) =>
  (EQUATOR_M / WORLD_CELLS) * Math.cos((lat * Math.PI) / 180);

/** Canopy heights in whole meters, row 0 in the north; `left` and `top` count the world's cells. */
export type CanopyGrid = {
  left: number;
  top: number;
  width: number;
  height: number;
  values: Uint8Array;
};
type Extent = Omit<CanopyGrid, 'values'>;

/** The cells that cover a box. */
export function cellsOver([west, south, east, north]: BBox): Extent {
  const [x0, y0] = toCells([west, north]).map(Math.floor) as LngLat;
  const [x1, y1] = toCells([east, south]).map(Math.ceil) as LngLat;
  return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
}

const covers = (outer: Extent, { left, top, width, height }: Extent) =>
  left >= outer.left &&
  top >= outer.top &&
  left + width <= outer.left + outer.width &&
  top + height <= outer.top + outer.height;

/** The name of the file at a column and row of its zoom: the quadkey of its tile. */
export const quadkey = (x: number, y: number) =>
  Array.from({ length: FILE_ZOOM }, (_, i) => {
    const bit = FILE_ZOOM - 1 - i;
    return ((x >> bit) & 1) + 2 * ((y >> bit) & 1);
  }).join('');

/** The part of a grid over `extent`, which it must cover. */
function crop(grid: CanopyGrid, extent: Extent): CanopyGrid {
  const { left, top, width, height } = extent;
  if (covers(extent, grid)) return grid;
  const values = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const start = (top - grid.top + row) * grid.width + left - grid.left;
    values.set(grid.values.subarray(start, start + width), row * width);
  }
  return { ...extent, values };
}

/** Read what one file has over the grid into it; false where there is no such file (open sea). */
async function readFile(column: number, row: number, grid: CanopyGrid): Promise<boolean> {
  const url = `${bucket}/${quadkey(column, row)}.tif`;
  const tiff = await openRemoteTiff(url).catch((error: unknown) => {
    if (error instanceof Error && error.message.endsWith('HTTP 404')) return undefined;
    throw error;
  });
  if (!tiff) return false;
  const image = await tiff.getImage();
  if (image.getWidth() !== FILE_CELLS || image.getHeight() !== FILE_CELLS)
    throw new Error(`Canopy height map ${url}: expected ${FILE_CELLS} cells a side`);
  // The grid in the file's own cells.
  const [west, north] = [grid.left - column * FILE_CELLS, grid.top - row * FILE_CELLS];
  const [right, bottom] = [west + grid.width, north + grid.height].map((v) =>
    Math.min(v, FILE_CELLS),
  ) as LngLat;
  const windows: [number, number, number, number][] = [];
  // Along the file's blocks, so that none is read twice.
  for (let y = Math.floor(Math.max(0, north) / WINDOW) * WINDOW; y < bottom; y += WINDOW)
    for (let x = Math.floor(Math.max(0, west) / WINDOW) * WINDOW; x < right; x += WINDOW)
      windows.push([
        Math.max(x, west),
        Math.max(y, north),
        Math.min(x + WINDOW, right),
        Math.min(y + WINDOW, bottom),
      ]);
  const worker = async () => {
    for (let window = windows.pop(); window; window = windows.pop()) {
      const rasters = await image.readRasters({ samples: [0], window });
      const raster = (rasters as unknown as Uint8Array[])[0]!;
      const [x0, y0, x1, y1] = window;
      for (let y = y0; y < y1; y++) {
        const from = (y - y0) * (x1 - x0);
        grid.values.set(
          raster.subarray(from, from + x1 - x0),
          (y - north) * grid.width + x0 - west,
        );
      }
    }
  };
  await Promise.all(Array.from({ length: maxWindows }, worker));
  return true;
}

const savedPaths = (dir: string) => ({
  header: join(dir, 'canopy.json'),
  values: join(dir, 'canopy.bin.gz'),
});

/** The saved grid when it covers `extent`, cut down to it. */
async function readSaved(dir: string, extent: Extent): Promise<CanopyGrid | undefined> {
  const path = savedPaths(dir);
  const saved = await readDownload(path.header);
  if (!saved) return undefined;
  const header = JSON.parse(saved.toString()) as Extent;
  if (!covers(header, extent)) return undefined;
  const packed = await readDownload(path.values);
  const values = packed && new Uint8Array(await expand(packed));
  // Of another size, they are another download's: a new one was stopped before its header.
  if (values?.length !== header.width * header.height) return undefined;
  return crop({ ...header, values }, extent);
}

/**
 * Canopy heights over `bbox`, saved in `dir` and reused while they cover it (the map doesn't
 * change); a saved grid covering more is cut down.
 */
export async function fetchCanopy(
  bbox: BBox,
  dir: string,
  { offline, refresh = false }: { offline: boolean; refresh?: boolean },
): Promise<CanopyGrid> {
  const extent = cellsOver(bbox);
  if (Math.max(extent.width, extent.height) > MOST_CELLS)
    throw new Error('Canopy height map: the city is too wide for the ids of its trees');
  if (offline || !refresh) {
    const saved = await readSaved(dir, extent);
    if (saved) {
      console.log(`  cached ${savedPaths(dir).values}`);
      return saved;
    }
  }
  // Step 04 reads them this way too, whether or not the pipeline runs offline.
  if (offline)
    throw new Error(
      `No saved canopy heights covering the city in ${dir}; rerun from step 01 without --offline`,
    );
  console.log('  downloading canopy heights…');
  const { left, top, width, height } = extent;
  const grid: CanopyGrid = { ...extent, values: new Uint8Array(width * height) };
  let found = false;
  for (let row = Math.floor(top / FILE_CELLS); row * FILE_CELLS < top + height; row++)
    for (let column = Math.floor(left / FILE_CELLS); column * FILE_CELLS < left + width; column++)
      found = (await readFile(column, row, grid)) || found;
  if (!found) throw new Error('Canopy height map: nothing over the city');
  // The header goes last, so an interrupted write isn't taken for a download.
  const path = savedPaths(dir);
  await saveDownload(path.values, await compress(grid.values));
  await saveDownload(path.header, JSON.stringify(extent) + '\n');
  return grid;
}
