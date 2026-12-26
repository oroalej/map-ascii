/**
 * Who an agent is, as its drawing goes, and the colors that all of them share.
 */
import type { Livery } from '@atlas/shared';
import type { VisibleAgent } from '../../life/simulate';

/** Whether an agent is a kite or its string. */
export const isKite = ({ kite, line }: VisibleAgent) => !!(kite || line?.layer?.string);

/** Whether it is parked like the others, which make room for each other: not where it was hit, nor a tow truck at work. */
export const isPut = ({ parked, tow, wreck }: VisibleAgent) => !!parked && !tow && !wreck;

/** The color `at` 0-1 of the way between two. */
export const mixed = (from: number, to: number, at: number) => {
  const part = (by: number) =>
    Math.round(((from >> by) & 255) * (1 - at) + ((to >> by) & 255) * at) << by;
  return part(16) + part(8) + part(0);
};

/** A paint as one number: fuller than it is, and bright enough to stand out of the ground. */
export const vivid = (paints: ArrayLike<number>, at: number) => {
  const color = [paints[at]!, paints[at + 1]!, paints[at + 2]!];
  const [most, least] = [Math.max(...color, 0.01), Math.min(...color)];
  // Grays only as far as they stay apart from white.
  const gain =
    1 + (Math.min(1.8, Math.max(1, 1 / most)) - 1) * Math.min(1, 0.4 + 1.2 * (1 - least / most));
  return color.reduce((all, c) => {
    const full = (most - (most - c) * 1.2) * gain;
    return all * 256 + Math.round(Math.min(1, Math.max(0, 0.05 + 0.95 * full)) * 255);
  }, 0);
};

const strengths = new Map<number, number>();
/** The same of a color as one number, 0xRRGGBB. */
export const strong = (rgb: number) => {
  let own = strengths.get(rgb);
  if (own === undefined)
    strengths.set(rgb, (own = vivid([rgb >> 16, (rgb >> 8) & 255, rgb & 255].map((c) => c / 255), 0))); // prettier-ignore
  return own;
};
/** What goes with the color of a ride: its second one, or bare metal. */
export const secondOf = ([, second]: Livery) => strong(second ?? 0xc4ccd8);

export const CREAM = 0xe9dcb8;

export const HAIR = 0x9a7a62;
