/** How shadows fall, for what draws them on the ground (shadows.ts) and in characters (drawings/shade.ts). */
import type { Sun } from './life/sun';
import { sunVector } from './passes';

export const FALL = {
  /** The most of a shadow to a m of height: a low sun's would hide the ground. */
  ratio: 1.3,
  /** The sun gives none below the first of these altitudes, and all of it from the second. */
  low: [2, 12],
  /** The sun moves this far, in degrees, before they are drawn again. */
  step: 0.5,
} as const;

/**
 * The way shadows fall over the ground (x east, y south), and how far to a meter of height; none
 * without a sun. In steps, so that they are drawn again every couple of minutes, not every second.
 */
export function shadowFall(sun: Sun | null): [number, number, number] {
  if (!sun || sun.altitude <= 0) return [0, 1, 0];
  const [azimuth, altitude] = [sun.azimuth, sun.altitude].map(
    (degrees) => Math.round(degrees / FALL.step) * FALL.step,
  ) as [number, number];
  const [x, y, tan] = sunVector({ azimuth, altitude });
  return [-x, -y, Math.min(FALL.ratio, 1 / tan)];
}
