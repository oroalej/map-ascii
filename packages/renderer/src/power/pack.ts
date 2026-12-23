/** Puts the marks of a brownout (mark.ts) on the cells that have no power just now. */
import type { LightGrid } from '../life/lights';
import { markOf } from './mark';
import { outNow, type Outage } from './outage';

/**
 * Only once all else is in `out`: whatever is packed after it would take a mark for a lamp's head.
 * `candles` is the share of rooms with one by now.
 */
export function packOutage(
  out: Uint8Array,
  { cols, rows, world }: Pick<LightGrid, 'cols' | 'rows' | 'world'>,
  outage: Outage,
  now: number,
  candles: number,
) {
  if (!world) return;
  const [sx, sy, ox, oy] = world;
  const { west, north, step, size, order } = outage.block;
  const mark = markOf(candles);
  const first = (edge: number, scale: number, origin: number) =>
    Math.max(0, Math.floor(edge * scale - origin));
  const last = (edge: number, scale: number, origin: number, most: number) =>
    Math.min(most, Math.ceil((edge + size * step) * scale - origin));
  const [c0, c1] = [first(west, sx, ox), last(west, sx, ox, cols)];
  for (let r = first(north, sy, oy); r < last(north, sy, oy, rows); r++) {
    const row = Math.floor(((r + 0.5 + oy) / sy - north) / step);
    if (row < 0 || row >= size) continue;
    for (let c = c0; c < c1; c++) {
      const col = Math.floor(((c + 0.5 + ox) / sx - west) / step);
      if (col < 0 || col >= size || !outNow(outage, order[row * size + col]!, now)) continue;
      const at = (r * cols + c) * 4 + 2;
      if (!out[at]) out[at] = mark;
    }
  }
}
