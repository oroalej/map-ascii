/**
 * What the ground looked like through the year, for `lib/greens.ts`: from Sentinel-2's pictures of
 * the days that the city's config names (Copernicus, 10 m), how green each spot is when it is at its
 * barest, usually and at its greenest, and what ESA WorldCover 2021 (10 m, CC BY 4.0) takes it for. Both
 * are Cloud-Optimized GeoTIFFs in public buckets, so only the parts over the city are read.
 */
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import type { BBox, LngLat } from '@atlas/shared';
import { openRemoteTiff, readDownload, saveDownload } from './remote-raster';
import { fromUtm, toUtm } from './utm';

/** A picture's name: which satellite, the square of the grid (its zone, band and letters), and the day. */
export const SCENE = /^S2[A-D]_(\d{1,2})([C-X])([A-Z]{2})_(\d{4})(\d{2})\d{2}_\d+_L2A$/;
const pictures = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs';
const cover = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map';

/** A cell's side, m: Sentinel-2's own. */
export const GREENS_CELL = 10;
/** WorldCover's files are of so many degrees and cells a side. */
const COVER = { degrees: 3, cells: 36_000 } as const;
/** WorldCover's numbers that `lib/greens.ts` asks about. */
export const Covered = { trees: 10, grass: 30, crops: 40, built: 50, water: 80 } as const;

/** What a picture's own notes call a cell: shadow, both kinds of cloud, thin cloud; and no picture. */
const CLOUDY: ReadonlySet<number> = new Set([3, 8, 9, 10]);
/** A bright roof is taken for a cloud in most pictures; a cloud is in fewer than this share of them. */
const ALWAYS = 0.6;
/** How far around a cloud the picture isn't trusted, cells. */
const HAZE = 3;

/** Cells of `GREENS_CELL` in a UTM zone, row 0 in the north; `left` and `top` count them from its origin. */
export type GreensExtent = {
  zone: number;
  left: number;
  top: number;
  width: number;
  height: number;
};
export type GreensGrid = GreensExtent & {
  /** How green (NDVI, 0–1 as 0–250): lower on one day in seven, on half of them, and on six in seven. */
  least: Uint8Array;
  usual: Uint8Array;
  most: Uint8Array;
  /** WorldCover's class, or 0. */
  cover: Uint8Array;
};
const LAYERS = ['least', 'usual', 'most', 'cover'] as const;
const PARTS = [0.15, 0.5, 0.85] as const;
/** What a full green is written as. */
export const GREENEST = 250;

/** Where the middle of a cell is. */
export const cellAt = ({ zone, left, top }: GreensExtent, col: number, row: number): LngLat =>
  fromUtm([(left + col) * GREENS_CELL, (top - row) * GREENS_CELL], { zone, south: false });

const zoneOf = (scenes: readonly string[]) => {
  const zones = new Set(scenes.map((scene) => SCENE.exec(scene)?.slice(1, 4).join('/')));
  const [square] = zones;
  if (zones.size !== 1 || !square) throw new Error('Greens: the pictures must be of one square');
  // Bands from N on are north of the equator, where the grid counts from the equator up.
  if (square.split('/')[1]! < 'N')
    throw new Error('Greens: only for the northern half of the world');
  return Number(square.split('/')[0]);
};

function extentOver([west, south, east, north]: BBox, zone: number): GreensExtent {
  const corners = [
    [west, south],
    [west, north],
    [east, south],
    [east, north],
  ].map((at) => toUtm(at, { zone, south: false }));
  const xs = corners.map(([x]) => x / GREENS_CELL),
    ys = corners.map(([, y]) => y / GREENS_CELL);
  const left = Math.floor(Math.min(...xs)),
    top = Math.ceil(Math.max(...ys));
  return {
    zone,
    left,
    top,
    width: Math.ceil(Math.max(...xs)) - left,
    height: top - Math.floor(Math.min(...ys)),
  };
}

/** One band of a picture over the grid, a value to a cell; 0 past its edge. */
async function readBand(url: string, extent: GreensExtent): Promise<Uint16Array | Uint8Array> {
  const image = await (await openRemoteTiff(url)).getImage();
  const [x0, y0] = image.getOrigin() as [number, number];
  const side = image.getResolution()[0]!;
  const per = side / GREENS_CELL;
  const col = extent.left - x0 / GREENS_CELL,
    row = y0 / GREENS_CELL - extent.top;
  const window = [
    Math.floor(col / per),
    Math.floor(row / per),
    Math.ceil((col + extent.width) / per),
    Math.ceil((row + extent.height) / per),
  ] as const;
  const wide = window[2] - window[0];
  const rasters = await image.readRasters({ samples: [0], window: [...window], fillValue: 0 });
  const raster = (rasters as unknown as (Uint16Array | Uint8Array)[])[0]!;
  const out = new Uint16Array(extent.width * extent.height);
  for (let r = 0; r < extent.height; r++) {
    const from = (Math.floor((row + r) / per) - window[1]) * wide;
    for (let c = 0; c < extent.width; c++)
      out[r * extent.width + c] = raster[from + Math.floor((col + c) / per) - window[0]]!;
  }
  return out;
}

const folderOf = (scene: string) => {
  const [, zone, band, square, year, month] = SCENE.exec(scene)!;
  return `${pictures}/${zone}/${band}/${square}/${year}/${Number(month)}/${scene}`;
};

/** A picture's red, its near infrared, which leaves throw back, and where there may be a cloud. */
async function readScene(scene: string, extent: GreensExtent) {
  const [red, near, notes] = await Promise.all(
    ['B04', 'B08', 'SCL'].map((band) => readBand(`${folderOf(scene)}/${band}.tif`, extent)),
  );
  return { red: red!, near: near!, cloudy: Uint8Array.from(notes!, (note, i) => (note === 0 || !red![i] ? 2 : CLOUDY.has(note) ? 1 : 0)) }; // prettier-ignore
}
type Scene = Awaited<ReturnType<typeof readScene>>;

/** The cells within `HAZE` of a cloud that is not one of the roofs taken for one, or without a picture. */
export function unclear({ cloudy }: Pick<Scene, 'cloudy'>, often: Uint8Array, width: number) {
  const height = cloudy.length / width;
  const is = (i: number) => cloudy[i] === 2 || (cloudy[i] === 1 && !often[i]);
  const across = new Uint8Array(cloudy.length),
    out = new Uint8Array(cloudy.length);
  for (let i = 0; i < cloudy.length; i++) {
    if (!is(i)) continue;
    const col = i % width;
    across.fill(1, i - Math.min(col, HAZE), i + Math.min(width - 1 - col, HAZE) + 1);
  }
  for (let i = 0; i < cloudy.length; i++)
    if (across[i])
      for (let row = -HAZE; row <= HAZE; row++) {
        const at = Math.floor(i / width) + row;
        if (at >= 0 && at < height) out[i + row * width] = 1;
      }
  return out;
}

/** How green each cell is through the year, from pictures of it. */
export function greenThrough(scenes: readonly Scene[], width: number) {
  const cells = scenes[0]!.red.length;
  const often = Uint8Array.from({ length: cells }, (_, i) =>
    scenes.filter(({ cloudy }) => cloudy[i] === 1).length >= ALWAYS * scenes.length ? 1 : 0,
  );
  const hidden = scenes.map((scene) => unclear(scene, often, width));
  const out = PARTS.map(() => new Uint8Array(cells));
  const days: number[] = [];
  for (let i = 0; i < cells; i++) {
    days.length = 0;
    scenes.forEach(({ red, near }, k) => {
      if (!hidden[k]![i]) days.push((near[i]! - red[i]!) / (near[i]! + red[i]!));
    });
    if (!days.length) continue;
    days.sort((a, b) => a - b);
    PARTS.forEach((part, k) => {
      const green = days[Math.round(part * (days.length - 1))]!;
      // 0 is kept for where no day was clear.
      out[k]![i] = Math.max(1, Math.round(GREENEST * Math.min(1, green)));
    });
  }
  return { least: out[0]!, usual: out[1]!, most: out[2]! };
}

/** WorldCover's class of every cell. */
async function readCover(extent: GreensExtent): Promise<Uint8Array> {
  const out = new Uint8Array(extent.width * extent.height);
  const at = Array.from(out, (_, i) =>
    cellAt(extent, (i % extent.width) + 0.5, Math.floor(i / extent.width) + 0.5),
  );
  const { degrees, cells } = COVER;
  const corner = ([lng, lat]: LngLat) => [lng, lat].map((v) => Math.floor(v / degrees) * degrees);
  for (const name of new Set(at.map((place) => corner(place).join()))) {
    const [west, south] = name.split(',').map(Number) as LngLat;
    const code = `${south < 0 ? 'S' : 'N'}${String(Math.abs(south)).padStart(2, '0')}${west < 0 ? 'W' : 'E'}${String(Math.abs(west)).padStart(3, '0')}`; // prettier-ignore
    const url = `${cover}/ESA_WorldCover_10m_2021_v200_${code}_Map.tif`;
    const image = await (await openRemoteTiff(url)).getImage();
    const spots = at.flatMap(([lng, lat], i) =>
      corner([lng, lat]).join() === name
        ? [{ i, col: Math.floor(((lng - west) / degrees) * cells), row: Math.floor(((south + degrees - lat) / degrees) * cells) }] // prettier-ignore
        : [],
    );
    let [x0, y0, x1, y1] = [Infinity, Infinity, 0, 0];
    for (const { col, row } of spots)
      [x0, y0, x1, y1] = [Math.min(x0, col), Math.min(y0, row), Math.max(x1, col + 1), Math.max(y1, row + 1)]; // prettier-ignore
    const rasters = await image.readRasters({ samples: [0], window: [x0, y0, x1, y1] });
    const raster = (rasters as unknown as Uint8Array[])[0]!;
    for (const { i, col, row } of spots) out[i] = raster[(row - y0) * (x1 - x0) + col - x0]!;
  }
  return out;
}

const compress = promisify(gzip);
const expand = promisify(gunzip);

/** Over `bbox`, saved in `dir` and reused for the same pictures of the same ground. */
export async function fetchGreens(
  bbox: BBox,
  scenes: readonly string[],
  dir: string,
  { offline, refresh = false }: { offline: boolean; refresh?: boolean },
): Promise<GreensGrid> {
  const extent = extentOver(bbox, zoneOf(scenes));
  const cells = extent.width * extent.height;
  const header = JSON.stringify({ ...extent, scenes }) + '\n';
  const path = { header: join(dir, 'greens.json'), values: join(dir, 'greens.bin.gz') };
  if (offline || !refresh) {
    const packed = (await readDownload(path.header))?.toString() === header && (await readDownload(path.values)); // prettier-ignore
    const values = packed ? new Uint8Array(await expand(packed)) : undefined;
    if (values?.length === LAYERS.length * cells) {
      console.log(`  cached ${path.values}`);
      const [least, usual, most, cover] = LAYERS.map((_, i) => values.subarray(i * cells, (i + 1) * cells)) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array]; // prettier-ignore
      return { ...extent, least, usual, most, cover };
    }
  }
  if (offline)
    throw new Error(
      `No saved greens of these pictures in ${dir}; rerun from step 13 without --offline`,
    );
  console.log(`  reading ${scenes.length} Sentinel-2 pictures…`);
  const read: Scene[] = [];
  // Four at a time: a picture's three bands are some 10 MB of memory over a city.
  for (let i = 0; i < scenes.length; i += 4)
    read.push(
      ...(await Promise.all(scenes.slice(i, i + 4).map((scene) => readScene(scene, extent)))),
    );
  const grid: GreensGrid = {
    ...extent,
    ...greenThrough(read, extent.width),
    cover: await readCover(extent),
  };
  // The header goes last, so an interrupted write isn't taken for a download.
  await saveDownload(path.values, await compress(Buffer.concat(LAYERS.map((name) => grid[name]))));
  await saveDownload(path.header, header);
  return grid;
}
