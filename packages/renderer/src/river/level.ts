/**
 * How far the rivers' water lies under the streets on a map that leans (tilt.ts), m: the one level that
 * the banks and bridges show, and that all which floats goes by (`DrawingFrame.sunk`). Lower in the dry
 * months and higher in the wet ones, up and down with the tide, and up the banks with the rain on the
 * city and from the mountain, until the river stands over them and nothing of that is left.
 *
 * Illustrative: no survey says how high the banks of a city's rivers are.
 */
import { ramp } from '../characters';
import { DECK } from '../raster/deck-records';
import { clamp } from '../math';

export const LEVEL = {
  /** At its mapped banks: as far under them as its bridges are over it, m (raster/deck-records.ts). */
  banks: DECK.high,
  /** How much lower than that it is at its lowest of the year, and higher at its fullest, m. */
  low: 0.8,
  full: 1.2,
  /** How much the rain on the city adds, m. */
  swell: 1.6,
  /** From which level on it stands over its banks, to where they are gone (life/year.ts `YearNow.river`). */
  drowns: [1, 1.5],
  /** It moves by steps of so much, m: less than a character even at the edge of the screen. */
  step: 1 / 16,
  /** How fast it gets to another level that is there all at once, as when a procession begins, m/s. */
  pace: 0.8,
} as const;

/** `river` is the year's own level with what the mountain adds, `tide` how high that stands, m, less than 0 at low water. */
export function sunkOf({ river = 0, swell = 0, tide = 0 }): number {
  const by = river < 0 ? -LEVEL.low * river : -LEVEL.full * clamp(river);
  const under = (LEVEL.banks + by - LEVEL.swell * swell - tide) * (1 - ramp(river, LEVEL.drowns));
  return Math.max(0, under);
}
/** In whole steps. */
export const stepped = (sunk: number) => Math.round(sunk / LEVEL.step) * LEVEL.step;
/** How low it lies so many s later, on its way to another level; there at once if it was nowhere yet. */
export const sinks = (from: number | undefined, to: number, passed: number) =>
  from === undefined
    ? to
    : from + Math.min(LEVEL.pace * passed, Math.max(-LEVEL.pace * passed, to - from));
