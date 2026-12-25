/**
 * Where the sun hardly gets (SPEC.md §4): behind walls and round crowns. After
 * rain a street stays dark there the longest (`shadedWet`), and through the rainy months its edge
 * grows green (`mossiness`). Which spots do is by the ground, so they hold still.
 */
import { FITS } from '../characters';
import { clamp } from '../math';
import { float } from '../shaders/float';
import type { RainFall } from './shelter';
import type { YearNow } from './year';

/**
 * How shade falls in the middle of the morning and of the afternoon, as drawings/shelter.ts casts it:
 * to the west and to the east, and always a little to the north, since the noon sun over the
 * Philippines stands south of overhead for most of the year. What lies in either is seldom dry.
 */
export const LASTING: readonly RainFall[] = [
  [-0.8, -0.6, 0.8],
  [0.8, -0.6, 0.8],
];

export const SHADE = {
  /** How much longer the film stays in full shade: streets this wet are as wet as to this power there. */
  keeps: 0.25,
  /** Below so wet it goes there too, to be gone when all else is. */
  last: 0.06,
  /** From how hard a rain on all is as wet as it gets. */
  rain: 0.2,
} as const;
export const MOSS = {
  /** From how much of the season on there is any, and from when on it is all there (`YearNow.overgrown`). */
  season: [0.12, 0.85],
  /** How deep in the shade it starts to grow, and how deep it is thickest. */
  shade: [0.04, 0.5],
  /** How far it creeps out from a kerb, m. */
  creeps: 1.5,
  /** How rare it is: the most luck a patch needs, 0–1, and how much less in full shade and season. */
  luck: [0.72, 0.5],
  /** What of a walk or a yard is green: only what is deepest in the shade. */
  deep: 0.72,
  /** Patches of about 9 m and 2.5 m: lattice cells to the meter wrap (sky.ts). */
  cells: [911, 3277],
} as const;

/** How much moss there is anywhere at this time of the year, seen in characters `size` m wide, 0–1. */
export const mossiness = (year: Pick<YearNow, 'overgrown'> | undefined, size: number): number =>
  size > FITS.kerbs
    ? 0
    : clamp(((year?.overgrown ?? 0) - MOSS.season[0]) / (MOSS.season[1] - MOSS.season[0]));

/** How wet it is so deep in the `shade`, 0–1, on streets this `wet`. */
export const shadedWet = (wet: number, shade: number): number => {
  const t = clamp(wet / SHADE.last);
  return wet <= 0
    ? 0
    : Math.max(wet, wet ** (1 - (1 - SHADE.keeps) * clamp(shade)) * t * t * (3 - 2 * t));
};
/** Its twin. */
export const shadedWetGlsl = /* glsl */ `
float shadedWet(float wet, float shade) {
  return shade <= 0.0 || wet <= 0.0 ? wet : max(wet, pow(wet, 1.0 - ${float(1 - SHADE.keeps)} * min(shade, 1.0)) * smoothstep(0.0, ${float(SHADE.last)}, wet));
}
`;
