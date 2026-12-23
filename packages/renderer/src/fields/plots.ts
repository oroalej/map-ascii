/**
 * The plots as the ground's shader reads them (shader.ts): a small texture with a patch of texels for
 * each block, round the sky's wrap, so a block has the same place in it wherever the camera is. Two
 * texels say what a plot is covered with and how far its work has got, and two more how its farm is
 * cut. Only what changed goes up, which in most frames is a plot or two.
 */
import type { Corner } from './fronts';
import { LAND } from './land';
import type { Farm, PlotLook } from './farms';

/** Texels to a block, across and down, and to a plot. */
export const PATCH = { cols: 8, rows: 4, plot: 2 } as const;
export const SHEET = { cols: PATCH.cols * LAND.around, rows: PATCH.rows * LAND.around } as const;

const byte = (share: number) => Math.round(Math.min(1, Math.max(0, share)) * 255);
const bits = ([along, across]: Corner) => +along | (+across << 1);

/** What a plot's two texels hold. */
export function packPlot(look: PlotLook, tone: number, own: number, to: Uint8Array, at: number) {
  const done = Math.round(Math.min(1, Math.max(0, look.done)) * 65535);
  to[at] = look.before | (look.after << 4);
  to[at + 1] = look.front | (bits(look.corner) << 2) | (look.lane << 4);
  to[at + 2] = done >> 8;
  to[at + 3] = done & 255;
  to[at + 4] = byte(tone);
  to[at + 5] = byte(own);
  to[at + 6] = 0;
  to[at + 7] = 255;
}

/** A block's texels: its two farms, two rows of plots each, and after them how they are cut. */
export function packBlock(
  farms: readonly [Farm, Farm],
  lookOf: (farm: Farm, plot: Farm['plots'][number]) => PlotLook,
  to = new Uint8Array(PATCH.cols * PATCH.rows * 4),
): Uint8Array {
  farms.forEach((farm, half) => {
    for (const plot of farm.plots) {
      const at = ((half * 2 + plot.row) * PATCH.cols + plot.col * PATCH.plot) * 4;
      packPlot(lookOf(farm, plot), farm.crop.progress, plot.own, to, at);
    }
    farm.cuts.forEach(([first, second], row) => {
      const at = ((half * 2 + row) * PATCH.cols + 3 * PATCH.plot) * 4;
      to.set([first * 2, second * 2, farm.border * 2, farm.turned ? 255 : 0, 0, 0, 0, 255], at);
    });
  });
  return to;
}

/** Where a block's texels start in the sheet. */
export const placeOf = ([i, j]: readonly [number, number]) => {
  const round = (at: number) => ((at % LAND.around) + LAND.around) % LAND.around;
  return [round(i) * PATCH.cols, round(j) * PATCH.rows] as const;
};
