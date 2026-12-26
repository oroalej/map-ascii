/**
 * A clear picture of a city from above: of several passes of the Sentinel-2 satellites, the middle
 * value of each pixel, so that neither a cloud nor its shadow is left. The scenes are Cloud-Optimized
 * GeoTIFFs in a public bucket, 10 m a pixel, so only the blocks over the city are read.
 */
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import type { BBox } from '@atlas/shared';
import { openRemoteTiff, readDownload, saveDownload } from './remote-raster';
import { toUtm } from './utm';

const bucket = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs';
/** Red, green, blue and near infrared, in which leaves shine. */
const BANDS = ['B04', 'B03', 'B02', 'B08'] as const;
export const BAND_COUNT = BANDS.length;
export const PIXEL_M = 10;
/** Ground past the city's edge, m: its last houses are seen against it. */
const MARGIN_M = 200;

const compress = promisify(gzip);
const expand = promisify(gunzip);

type Extent = {
  /** Its north-west corner on the UTM grid, m. */
  west: number;
  north: number;
  width: number;
  height: number;
};
export type RoofPicture = Extent & {
  zone: { zone: number; south: boolean };
  /** Reflectance in ten-thousandths: pixel by pixel, row 0 in the north, `BAND_COUNT` to each. */
  values: Uint16Array;
};
type Header = Extent & { scenes: readonly string[] };

/** A scene's name says where on the grid it is and when it was taken: S2B_51PWR_20260418_0_L2A. */
function placeOf(scene: string) {
  const [, zone, band, square, year, month] = /^S2[A-D]_(\d{2})([C-X])([A-Z]{2})_(\d{4})(\d{2})\d{2}_\d_L2A$/.exec(scene) ?? []; // prettier-ignore
  if (!zone) throw new Error(`Not the name of a Sentinel-2 scene: ${scene}`);
  return {
    tile: zone + band! + square!,
    folder: `${bucket}/${Number(zone)}/${band}/${square}/${year}/${Number(month)}/${scene}`,
    zone: { zone: Number(zone), south: band! < 'N' },
  };
}

/** The pixels that cover a box. */
function pixelsOver([west, south, east, north]: BBox, zone: RoofPicture['zone']): Extent {
  const corners = [[west, south], [west, north], [east, south], [east, north]].map((at) => toUtm(at, zone)); // prettier-ignore
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const down = (v: number) => Math.floor((v - MARGIN_M) / PIXEL_M) * PIXEL_M;
  const up = (v: number) => Math.ceil((v + MARGIN_M) / PIXEL_M) * PIXEL_M;
  const [x0, y1] = [down(Math.min(...xs)), up(Math.max(...ys))];
  return {
    west: x0,
    north: y1,
    width: (up(Math.max(...xs)) - x0) / PIXEL_M,
    height: (y1 - down(Math.min(...ys))) / PIXEL_M,
  };
}

async function readBand(url: string, { west, north, width, height }: Extent) {
  const image = await (await openRemoteTiff(url)).getImage();
  const [x, y] = image.getOrigin() as [number, number];
  const [column, row] = [(west - x) / PIXEL_M, (y - north) / PIXEL_M];
  if (Math.abs(image.getResolution()[0]!) !== PIXEL_M || column % 1 || row % 1)
    throw new Error(`Sentinel-2 ${url}: not on the grid of 10 m`);
  const window = [column, row, column + width, row + height];
  if (column < 0 || row < 0 || window[2]! > image.getWidth() || window[3]! > image.getHeight())
    throw new Error(`Sentinel-2 ${url}: the city goes past its edge`);
  const rasters = await image.readRasters({ samples: [0], window });
  return (rasters as unknown as Uint16Array[])[0]!;
}

/** Of each value, the middle one of the scenes that have any: 0 is where a pass of the satellite ended. */
export function middleOf(scenes: readonly Uint16Array[]): Uint16Array {
  const all = new Uint16Array(scenes.length);
  return Uint16Array.from({ length: scenes[0]!.length }, (_, i) => {
    scenes.forEach((scene, s) => (all[s] = scene[i]!));
    all.sort();
    // The zeros come first, and leave the middle farther on.
    const none = all.lastIndexOf(0) + 1;
    if (none === all.length) throw new Error('Sentinel-2: no scene shows all of the city');
    return (all[(none + all.length - 1) >> 1]! + all[(none + all.length) >> 1]!) / 2;
  });
}

/** The picture over `bbox`, saved in `dir` and reused while it is of the same scenes and ground. */
export async function fetchRoofPicture(
  bbox: BBox,
  scenes: readonly string[],
  dir: string,
  { offline, refresh = false }: { offline: boolean; refresh?: boolean },
): Promise<RoofPicture> {
  const places = scenes.map(placeOf);
  const [first] = places;
  if (!first || places.some(({ tile }) => tile !== first.tile))
    throw new Error('Sentinel-2: the scenes are not all of one tile');
  const { zone } = first;
  const extent = pixelsOver(bbox, zone);
  const header: Header = { ...extent, scenes };
  const path = { header: join(dir, 'picture.json'), values: join(dir, 'picture.bin.gz') };
  if (offline || !refresh) {
    const saved = await readDownload(path.header);
    const packed = saved?.toString().trim() === JSON.stringify(header) && (await readDownload(path.values)); // prettier-ignore
    if (packed) {
      const bytes = await expand(packed);
      if (bytes.length === extent.width * extent.height * BAND_COUNT * 2) {
        console.log(`  cached ${path.values}`);
        return { ...extent, zone, values: new Uint16Array(new Uint8Array(bytes).buffer) };
      }
    }
  }
  // Step 14 reads it this way too, whether or not the pipeline runs offline.
  if (offline)
    throw new Error(
      `No saved picture of these scenes over the city in ${dir}; rerun from step 01 without --offline`,
    );
  console.log(`  downloading ${scenes.length} satellite pictures…`);
  const values = new Uint16Array(extent.width * extent.height * BAND_COUNT);
  await Promise.all(
    BANDS.map(async (band, b) => {
      const middle = middleOf(await Promise.all(places.map(({ folder }) => readBand(`${folder}/${band}.tif`, extent)))); // prettier-ignore
      middle.forEach((value, i) => (values[i * BAND_COUNT + b] = value));
    }),
  );
  // The header goes last, so an interrupted write isn't taken for a download.
  await saveDownload(path.values, await compress(new Uint8Array(values.buffer)));
  await saveDownload(path.header, JSON.stringify(header) + '\n');
  return { ...extent, zone, values };
}
