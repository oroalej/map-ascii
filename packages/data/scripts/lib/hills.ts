/**
 * The lie of a mountain's slopes, for the browser (`<city>.hills.json`, DATA.md §2): what the elevation
 * model has every 30 m, averaged onto cells of some 75 m, which keep each ravine and take a few KiB.
 */
import { packHills, type BBox, type Hills } from '@atlas/shared';
import { heightAt, type Heights } from './runoff-heights';

/** How wide a cell is, m, and a step of height. */
const CELL = 75,
  UNIT = 5;
/** What lies lower than so far under the foot of the mountain is as flat as it looks, m. */
const UNDER = 50;
/** Looks to a cell, each way. */
const LOOKS = 3;

/** `heights` must cover `bounds` and be smoothed; `foot` is how high the mountain begins, m. */
export function hillsOf(heights: Heights, bounds: BBox, foot: number): Hills {
  const [west, south, east, north] = bounds;
  const degree = 111_320,
    across = (east - west) * degree * Math.cos((((south + north) / 2) * Math.PI) / 180);
  const cols = Math.round(across / CELL),
    rows = Math.round(((north - south) * degree) / CELL);
  const steps = Array.from({ length: cols * rows }, (_, i) => {
    let sum = 0;
    for (let look = 0; look < LOOKS * LOOKS; look++) {
      const x = (i % cols) + ((look % LOOKS) + 0.5) / LOOKS,
        y = Math.floor(i / cols) + (Math.floor(look / LOOKS) + 0.5) / LOOKS;
      sum += heightAt(heights, west + (x / cols) * (east - west), north - (y / rows) * (north - south)); // prettier-ignore
    }
    return Math.round(Math.max(foot - UNDER, sum / LOOKS ** 2) / UNIT);
  });
  return {
    bounds: [west, south, east, north],
    cols,
    rows,
    unit: UNIT,
    steps: packHills(steps, cols),
  };
}
