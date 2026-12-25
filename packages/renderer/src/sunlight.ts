/** How shadows fall, for what draws them on the ground (shadows.ts) and in characters (drawings/shade.ts). */
import { DEFAULT_SUN } from './glyphs/select';
import type { DrawingFrame } from './drawings/frame';
import { closedSky } from './life/sky';
import type { Sun } from './life/sun';
import { sunVector } from './passes';

export const FALL = {
  /** The most of a shadow to a m of height: a low sun's would hide the ground. */
  ratio: 1.3,
  /** The sun gives none below the first of these altitudes, and all of it from the second. */
  low: [2, 12],
  /** On a map that leans they are seen to climb walls, and get longer: the most of one, and the altitudes. */
  leaning: { ratio: 3.4, low: [1.5, 8] },
  /** The sun moves this far, in degrees, before they are drawn again. */
  step: 0.5,
} as const;

/** From how far below the horizon, degrees, the light comes from where it does without a sun. */
const DUSK = 6;
/**
 * The way to the sun over the ground, or to where the light comes from without one. As it sets it goes
 * round from the one to the other, or all roofs and crowns would have it on their other side at once.
 */
export function sunward(sun: Sun | null): [number, number] {
  if (!sun || sun.altitude <= -DUSK) return [...DEFAULT_SUN];
  const at = sunVector(sun);
  const day = Math.min(1, 1 + sun.altitude / DUSK);
  const [x, y] = DEFAULT_SUN.map((night, i) => night + (at[i]! - night) * day) as [number, number];
  const flat = Math.hypot(x, y) || 1;
  return [x / flat, y / flat];
}

/** How much of its direction the light loses once the sky has closed by day: it comes from all over then. */
const SOFT = 0.85;
/**
 * The same way for what draws a lit side and a shaded one, by the light there is: near full it is the
 * moon's at night, and the shorter it is, the less the two sides differ. So nothing has its light on
 * its other side at once as the moon takes over: in between it comes from both, and the way is short.
 */
export function lightWay({
  sun,
  moonCast,
  daylight,
  weather,
}: Pick<DrawingFrame, 'sun' | 'moonCast' | 'daylight' | 'weather'>): [number, number] {
  let [x, y] = sunward(sun);
  if (moonCast) {
    const [east, south] = sunVector(moonCast);
    x += (east - x) * moonCast.shade;
    y += (south - y) * moonCast.shade;
  }
  const direct = 1 - SOFT * daylight * closedSky(weather.cloudCover ?? 0);
  return [x * direct, y * direct];
}

/**
 * The way shadows fall over the ground (x east, y south), and how far to a meter of height; none
 * without a sun or a moon. In steps, so that they are drawn again every couple of minutes, not every second.
 * On a map that is `leaning`, those of whoever moves and of poles get longer.
 */
export function shadowFall(sun: Sun | null | undefined, leaning = false): [number, number, number] {
  if (!sun || sun.altitude <= 0) return [0, 1, 0];
  const [azimuth, altitude] = [sun.azimuth, sun.altitude].map(
    (degrees) => Math.round(degrees / FALL.step) * FALL.step,
  ) as [number, number];
  const [x, y, tan] = sunVector({ azimuth, altitude });
  return [-x, -y, Math.min((leaning ? FALL.leaning : FALL).ratio, 1 / tan)];
}
