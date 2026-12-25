/**
 * How much daylight the street's lamps go by: the sun's, and less of it under a dark sky, so that
 * they come on earlier under a storm, and by day in one. Everything that asks whether a lamp or a
 * headlight shines asks this; what the sun itself does, the map's colors, shadows and windows, keeps
 * to `daylight` (life/sun.ts).
 */

/** How dark it is by that, 0-1, when the first streetlights come on (power/wave.ts). */
export const DUSK = 0.3;

/** What a sky takes from the lamps' daylight: a storm's, and a shower's when all of it has closed. */
export const GLOOM = { storm: 0.7, shower: 0.2 } as const;

/** `closed`: whether a storm has closed the sky; `gathered`: how far a shower's clouds have, 0-1. */
export const lampDayOf = (daylight: number, closed: boolean, gathered = 0): number =>
  daylight * (1 - Math.max(closed ? GLOOM.storm : 0, GLOOM.shower * gathered));
