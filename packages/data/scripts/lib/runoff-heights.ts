/**
 * How high the ground lies along a city's streets (DATA.md §2 step 10): Copernicus GLO-30, a height
 * every 30 m, smoothed because it is measured from above: roofs and trees count as ground in it.
 */
import type { BBox } from '@atlas/shared';
import { fromArrayBuffer } from 'geotiff';
import { readArrayBuffer } from './dem';
import { bufferBbox } from './geo';

/** What is read around the streets, for the smoothing to have something on every side. */
export const HEIGHTS_MARGIN_KM = 0.5;

/** Heights in meters by rows from the north; the first one lies at (`west`, `north`) itself. */
export type Heights = {
  values: Float64Array;
  across: number;
  down: number;
  west: number;
  north: number;
  step: [lng: number, lat: number];
};

/**
 * The heights around `bbox`, as the files have them: nothing is resampled. What no file covers is
 * sea level.
 */
export async function readHeights(files: readonly string[], bbox: BBox): Promise<Heights> {
  const [west, south, east, north] = bufferBbox(bbox, HEIGHTS_MARGIN_KM);
  let out: Heights | undefined;
  for (const file of files) {
    const image = await (await fromArrayBuffer(await readArrayBuffer(file))).getImage();
    const [stepLng, down] = image.getResolution() as [number, number];
    const stepLat = -down;
    // These tiles tie the middle of a pixel to its place, not its corner, which is easy to miss and
    // half a pixel off (GTRasterTypeGeoKey, "pixel is point").
    const half = image.pixelIsArea() ? 0.5 : 0;
    const [x, y] = image.getOrigin() as [number, number];
    const [lng0, lat0] = [x + half * stepLng, y - half * stepLat];
    if (!out) {
      const first = Math.floor((west - lng0) / stepLng);
      const top = Math.floor((lat0 - north) / stepLat);
      const across = Math.ceil((east - lng0) / stepLng) - first + 1;
      const rows = Math.ceil((lat0 - south) / stepLat) - top + 1;
      out = {
        values: new Float64Array(across * rows),
        across,
        down: rows,
        west: lng0 + first * stepLng,
        north: lat0 - top * stepLat,
        step: [stepLng, stepLat],
      };
    }
    const grid = out;
    const columnAt = (i: number) => Math.round((grid.west + i * grid.step[0] - lng0) / stepLng);
    const rowAt = (j: number) => Math.round((lat0 - grid.north + j * grid.step[1]) / stepLat);
    const [c0, c1] = [Math.max(0, columnAt(0)), Math.min(image.getWidth(), columnAt(grid.across))];
    const [r0, r1] = [Math.max(0, rowAt(0)), Math.min(image.getHeight(), rowAt(grid.down))];
    if (c0 >= c1 || r0 >= r1) continue;
    const rasters = await image.readRasters({ samples: [0], window: [c0, r0, c1, r1] });
    const band = (rasters as unknown as ArrayLike<number>[])[0]!;
    for (let j = 0; j < grid.down; j++) {
      const row = rowAt(j);
      if (row < r0 || row >= r1) continue;
      for (let i = 0; i < grid.across; i++) {
        const column = columnAt(i);
        if (column < c0 || column >= c1) continue;
        const v = band[(row - r0) * (c1 - c0) + column - c0]!;
        // A void is a large negative value.
        grid.values[j * grid.across + i] = v > -1000 ? v : 0;
      }
    }
  }
  if (!out) throw new Error('no heights for the streets; run step 01-fetch');
  return out;
}

/** The middle height of the 13 within two of each: a roof or a tree doesn't count, a hill does. */
const NEAR = [-2, -1, 0, 1, 2].flatMap((y) =>
  [-2, -1, 0, 1, 2].filter((x) => x * x + y * y <= 4).map((x) => [x, y] as const),
);
/** Then a blur, by how many of them. */
const BLUR = 1.5;

/** The one so many to the side and down, or the last there is that way. */
const reader =
  ({ across, down }: Heights) =>
  (values: Float64Array, x: number, y: number) =>
    values[Math.max(0, Math.min(down - 1, y)) * across + Math.max(0, Math.min(across - 1, x))]!;
const each = ({ across, down }: Heights, value: (x: number, y: number) => number) =>
  Float64Array.from({ length: across * down }, (_, i) => value(i % across, Math.floor(i / across)));

/** The ground as well as it can be told: the steps that a roof makes gone, the lie of the land not. */
export function smoothed(heights: Heights): Heights {
  const at = reader(heights);
  const near = new Float64Array(NEAR.length);
  const middle = each(heights, (x, y) => {
    NEAR.forEach(([dx, dy], i) => (near[i] = at(heights.values, x + dx, y + dy)));
    return near.sort()[(NEAR.length - 1) / 2]!;
  });
  return blurred({ ...heights, values: middle }, BLUR);
}

/** Only the blur: where nobody has built, and a gully is not much wider than a tree. */
export function blurred(heights: Heights, by: number): Heights {
  const at = reader(heights);
  const reach = Math.ceil(4 * by);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    Math.exp(-((i - reach) ** 2) / (2 * by ** 2)),
  );
  const total = weights.reduce((sum, w) => sum + w, 0);
  const sum = (value: (offset: number) => number) =>
    weights.reduce((all, w, i) => all + w * value(i - reach), 0) / total;
  const rows = each(heights, (x, y) => sum((d) => at(heights.values, x + d, y)));
  return { ...heights, values: each(heights, (x, y) => sum((d) => at(rows, x, y + d))) };
}

/** The height at a place, between the four around it. */
export function heightAt(
  { values, across, down, west, north, step }: Heights,
  lng: number,
  lat: number,
) {
  const x = Math.max(0, Math.min(across - 1, (lng - west) / step[0]));
  const y = Math.max(0, Math.min(down - 1, (north - lat) / step[1]));
  const [i, j] = [Math.min(across - 2, Math.floor(x)), Math.min(down - 2, Math.floor(y))];
  const [u, v] = [x - i, y - j];
  const row = (at: number) => values[at]! * (1 - u) + values[at + 1]! * u;
  return row(j * across + i) * (1 - v) + row((j + 1) * across + i) * v;
}
