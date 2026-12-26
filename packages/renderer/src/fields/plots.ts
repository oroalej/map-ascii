/**
 * The plots as the ground's shader reads them (shader.ts): a texture with a patch of texels for each
 * block there is (lay.ts `slotOf`), so a block has the same place in it wherever the camera is. Two
 * texels say what a plot is covered with and how far its work has got, and two more how its farm is
 * cut, and the block's hedges. A strip's cuts are in whole meters, as it is longer than a byte of halves. Only what changed goes up, which in most frames is a plot or two.
 */
import type { Corner } from './fronts';
import { toneOf, type Farm, type PlotLook } from './farms';

/** Texels to a block, across and down, and to a plot. */
export const PATCH = { cols: 8, rows: 4, plot: 2 } as const;
/** So many patches side by side. */
export const ACROSS = 128;
export const sheetOf = (slots: number) => ({
  cols: PATCH.cols * ACROSS,
  rows: PATCH.rows * Math.ceil(slots / ACROSS),
});

const byte = (share: number) => Math.round(Math.min(1, Math.max(0, share)) * 255);
const bits = ([along, across]: Corner) => +along | (+across << 1);

/** What the shader is told of a farm of strips where of others it hears whether they are turned: less than 128. */
export const STRIP_BITS = { two: 1, one: 2 } as const;

/** What a plot's two texels hold. */
export function packPlot(look: PlotLook, tone: number, own: number, to: Uint8Array, at: number) {
  const done = Math.round(Math.min(1, Math.max(0, look.done)) * 65535);
  to[at] = look.before;
  to[at + 1] = look.front | (bits(look.corner) << 2) | (look.lane << 4);
  to[at + 2] = done >> 8;
  to[at + 3] = done & 255;
  to[at + 4] = byte(tone);
  to[at + 5] = byte(own);
  to[at + 6] = look.after;
  to[at + 7] = 255;
}

/** The dice, 1-255, of the hedges along a block's near and far edge, or 0 without one (hedges.ts). */
export type Hedges = readonly [near: number, far: number];

/** A block's texels: its two farms, two rows of plots each, and after them how they are cut. */
export function packBlock(
  farms: readonly [Farm, Farm],
  lookOf: (farm: Farm, plot: Farm['plots'][number]) => PlotLook,
  hedges: Hedges = [0, 0],
  to = new Uint8Array(PATCH.cols * PATCH.rows * 4),
): Uint8Array {
  farms.forEach((farm, half) => {
    for (const plot of farm.plots) {
      const at = ((half * 2 + plot.row) * PATCH.cols + plot.col * PATCH.plot) * 4;
      packPlot(lookOf(farm, plot), toneOf(farm, plot), plot.own, to, at);
    }
    farm.cuts.forEach(([first, second], row) => {
      const at = ((half * 2 + row) * PATCH.cols + 3 * PATCH.plot) * 4;
      const fine = farm.strips ? 1 : 2;
      const lies = farm.strips ? STRIP_BITS[farm.strips] : farm.turned ? 255 : 0;
      to.set([first * fine, second * fine, farm.border * 2, lies, 0, 0, 0, 255], at);
    });
  });
  to.set(hedges, (3 * PATCH.plot + 1) * 4);
  return to;
}

/** Where a block's texels start in the sheet. */
export const placeOf = (slot: number) =>
  [(slot % ACROSS) * PATCH.cols, Math.floor(slot / ACROSS) * PATCH.rows] as const;
