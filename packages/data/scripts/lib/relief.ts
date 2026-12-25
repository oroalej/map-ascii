/**
 * How high the ground lies, for the browser (`<city>.relief.json`, DATA.md §2): the elevation
 * model averaged onto a coarse grid whose cells divide the map's bounds exactly, as `reliefAt` reads it.
 */
import type { BBox, Relief } from '@atlas/shared';
import type { DemGrid } from './terrain';

/** Cells to a degree: about 230 m each, which keeps the ridges of a mountain and stays a few KiB. */
export const RELIEF_CELLS = 480;

/** Steps of height, m. They widen only where 255 of them would not reach the top. */
const UNIT = 10;

/** `grid` must cover `bounds` and be finer than the cells: each holds the mean of what lies in it. */
export function reliefOf(
  { values, width, height, west, north, step }: DemGrid,
  bounds: BBox,
  perDegree = RELIEF_CELLS,
  least = UNIT,
): Relief {
  const [w, s, e, n] = bounds;
  const cols = Math.max(2, Math.round((e - w) * perDegree));
  const rows = Math.max(2, Math.round((n - s) * perDegree));
  const sums = new Float64Array(cols * rows);
  const counts = new Uint32Array(cols * rows);
  for (let j = 0; j < height; j++) {
    const row = Math.floor(((n - north + (j + 0.5) * step) / (n - s)) * rows);
    if (row < 0 || row >= rows) continue;
    for (let i = 0; i < width; i++) {
      const col = Math.floor(((west + (i + 0.5) * step - w) / (e - w)) * cols);
      if (col < 0 || col >= cols) continue;
      sums[row * cols + col]! += values[j * width + i]!;
      counts[row * cols + col]!++;
    }
  }
  const means = Array.from(sums, (sum, i) => sum / counts[i]!);
  const highest = means.reduce((most, mean) => Math.max(most, mean), 0);
  const unit = Math.max(least, Math.ceil(highest / 255));
  return {
    bounds: [w, s, e, n],
    cols,
    rows,
    unit,
    heights: means.map((m) => Math.round(m / unit)),
  };
}
