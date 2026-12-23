/**
 * JRC's GHSL built-up surface: how many square meters of each 3 arc-second cell are roofed, found
 * in Landsat and Sentinel-2 pictures. One GeoTIFF of the whole world per year in JRC's own public
 * bucket, so only the blocks over the city are read, with range requests.
 */
import { join } from 'node:path';
import type { BBox } from '@atlas/shared';
import type { RoofGrid } from './built-up';
import { openRemoteTiff, readDownload, saveDownload } from './remote-raster';

const bucket = 'https://jrc-ghsl.s3.eu-central-1.amazonaws.com/ghs-built-s/r2023a/4326/3asec';
const NO_DATA = 65_535;

const fileUrl = (year: number) =>
  `${bucket}/${year}/GHS_BUILT_S_E${year}_GLOBE_R2023A_4326_3ss_V1_0.tif`;

/** Every cell that `bounds` (degrees) touches. */
async function readGrid(year: number, bounds: BBox): Promise<RoofGrid> {
  const image = await (await openRemoteTiff(fileUrl(year))).getImage();
  const [west, north] = image.getOrigin() as [number, number];
  const cell = image.getResolution()[0]!;
  const left = Math.floor((bounds[0] - west) / cell);
  const top = Math.floor((north - bounds[3]) / cell);
  const window = [
    left,
    top,
    Math.ceil((bounds[2] - west) / cell),
    Math.ceil((north - bounds[1]) / cell),
  ];
  const rasters = await image.readRasters({ samples: [0], window });
  const raster = (rasters as unknown as ArrayLike<number>[])[0]!;
  return {
    year,
    west: west + left * cell,
    north: north - top * cell,
    cell,
    width: window[2]! - left,
    values: Array.from(raster, (roofed) => (roofed === NO_DATA ? 0 : roofed)),
  };
}

/**
 * Roofed ground over `bounds` in each of `years`. Each is saved in `dir` and reused while the
 * bounds stay the same (the measurements don't change).
 */
export async function roofGrids(
  bounds: BBox,
  years: readonly number[],
  dir: string,
  { offline }: { offline: boolean },
): Promise<RoofGrid[]> {
  const grids: RoofGrid[] = [];
  for (const year of years) {
    const file = join(dir, `built-up-${year}.json`);
    const text = await readDownload(file);
    const saved = text && (JSON.parse(text.toString()) as { bounds: BBox; grid: RoofGrid });
    if (saved?.bounds.join() === bounds.join()) {
      grids.push(saved.grid);
      continue;
    }
    if (offline) throw new Error(`--offline: no saved built-up surface for ${year} and this area`);
    console.log(`  downloading ${year}…`);
    const grid = await readGrid(year, bounds);
    await saveDownload(file, JSON.stringify({ bounds, grid }) + '\n');
    grids.push(grid);
  }
  return grids;
}
