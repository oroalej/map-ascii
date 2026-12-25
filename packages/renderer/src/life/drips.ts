/**
 * Trees that drip once the rain is over (SPEC.md §4): the crowns still hold water, which comes down
 * drop by drop round their rims, and a gust shakes a short shower off them. As with the leaves that a
 * gust takes (shaders/drawings/trees.ts), all of it follows from the place, the time and the gusts.
 */
import { float } from '../shaders/float';
import { ramp } from './sky';

export const DRIPS = {
  /** How wet the streets are when a crown has nothing left, and from where on it drips the most. */
  wet: [0.15, 0.75],
  /** How hard it rains when the rain hides all of it. */
  rain: 0.35,
  /**
   * Its drops come in sets, one round the rim and `gust` of them that only a gust shakes off: one set
   * more for every so many m of its radius, but no closer than so many characters, up to a crown of
   * `widest` m.
   */
  sets: 18,
  gust: 3,
  apart: [0.35, 0.4],
  widest: 6.3,
  /** S from a drop to the next in its place, round the rim and in a gust. */
  every: [1.8, 1.3],
  /** A gust that shakes any off, and one that shakes off every drop: gust times wind. */
  shakes: [0.15, 0.5],
  /** How long a drop falls, and how long its splash is seen, s; and how far a gust carries it, m. */
  falls: 0.35,
  splash: 0.55,
  blown: 3,
} as const;

/** How much the trees drip, 0–1, where the streets are this `wet` and it `rains`. */
export const dripping = (wet: number, rains: number): number =>
  ramp(wet, ...DRIPS.wet) * (1 - Math.min(1, rains / DRIPS.rain));

/** How many drops a crown has at most where a character is so many m wide. */
export const dropsOf = (character: number): number => {
  const apart = Math.max(DRIPS.apart[0], DRIPS.apart[1] * character);
  return (1 + DRIPS.gust) * Math.min(DRIPS.sets, 1 + Math.floor(DRIPS.widest / apart));
};

export const drippingGlsl = /* glsl */ `
float dripping(float wet, float rains) {
  return clamp((wet - ${float(DRIPS.wet[0])}) / ${float(+(DRIPS.wet[1] - DRIPS.wet[0]).toFixed(3))}, 0.0, 1.0) * (1.0 - min(1.0, rains / ${float(DRIPS.rain)}));
}
`;
