/**
 * The lie of a mountain's slopes, for the browser (`<city>.hills.json`, DATA.md §2): what the elevation
 * model has every 30 m, over as much of the map as lies on the mountain, which keeps each ridge and
 * gully and still takes a few KiB.
 */
import { packHills, type BBox, type Hills } from '@atlas/shared';
import { heightAt, type Heights } from './runoff-heights';

/** How wide a cell is, m: as the elevation model's own; and how exact its finest differences are. */
const CELL = 30,
  UNIT = 15;
/** What lies lower than so far under the foot of the mountain is as flat as it looks, m. */
export const UNDER = 50;
/** So much of it is blurred away: the crowns that are measured from above, in cells. */
export const CROWNS = 0.9;

/** `heights` must cover `bounds` and be blurred by `CROWNS`; `foot` is how high the mountain begins, m. */
export function hillsOf(heights: Heights, bounds: BBox, foot: number): Hills {
  const [west, south, east, north] = bounds;
  const degree = 111_320,
    across = (east - west) * degree * Math.cos((((south + north) / 2) * Math.PI) / 180);
  const [cols, rows] = [Math.round(across / CELL), Math.round(((north - south) * degree) / CELL)];
  const [wide, high] = [(east - west) / cols, (north - south) / rows];
  const all = Array.from(
    { length: cols * rows },
    (_, i) =>
    heightAt(heights, west + ((i % cols) + 0.5) * wide, north - (Math.floor(i / cols) + 0.5) * high), // prettier-ignore
  );
  // Only as far as the mountain goes.
  const least = foot - UNDER;
  let [left, top, right, bottom] = [cols, rows, 0, 0];
  all.forEach((height, i) => {
    if (height <= least) return;
    const [col, row] = [i % cols, Math.floor(i / cols)];
    [left, top] = [Math.min(left, col), Math.min(top, row)];
    [right, bottom] = [Math.max(right, col + 1), Math.max(bottom, row + 1)];
  });
  if (left >= right) throw new Error(`hills: nothing within the map is as high as ${least} m`);
  const kept = all.filter((_, i) => {
    const [col, row] = [i % cols, Math.floor(i / cols)];
    return col >= left && col < right && row >= top && row < bottom;
  });
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  return {
    bounds: [west + left * wide, north - bottom * high, west + right * wide, north - top * high].map(round) as Hills['bounds'], // prettier-ignore
    cols: right - left,
    rows: bottom - top,
    unit: UNIT,
    steps: packHills(kept.map((height) => Math.max(least, height)), right - left, UNIT), // prettier-ignore
  };
}
