/**
 * The light on the clouds of a mountain, from where the sun stands: white by day, gold and rose while
 * it is low, and a dim blue at night, brighter under the moon and never darker than the forest.
 */
import { ramp } from '../life/sky';
import type { Sun } from '../life/sun';

type Color = readonly [number, number, number];
export type CloudLight = {
  /** The way to it: east, south, up. */
  sunward: Color;
  /** How far from its shadow a cloud is, m, and how much of the ground's color that takes, 0–1. */
  cast: readonly [number, number];
  dark: number;
  /** Their color in the light, and in the shade. */
  lit: Color;
  dim: Color;
};

/** By how high the sun stands, in degrees, highest first. */
const SKIES: readonly { at: number; lit: Color; dim: Color }[] = [
  { at: 18, lit: [0.96, 0.975, 1], dim: [0.4, 0.47, 0.62] },
  { at: 5, lit: [1, 0.83, 0.6], dim: [0.42, 0.36, 0.52] },
  { at: -2, lit: [0.98, 0.6, 0.48], dim: [0.36, 0.27, 0.45] },
  { at: -8, lit: [0.68, 0.59, 0.77], dim: [0.4, 0.37, 0.55] },
  { at: -14, lit: [0.55, 0.62, 0.8], dim: [0.42, 0.47, 0.63] },
];
/** What a full moon makes of the last. */
const MOONLIT = 1.25;
/** They are lit from a side however high the sun stands, and never quite from under. */
const HIGH = [16, 50] as const;
/** How high over the slope a cloud floats, m, and the lowest sun its shadow goes by, degrees. */
const FLOATS = 110,
  LOWEST = 35;
const DARK = 0.62;
/** Their colors while they are heavy with rain, by day: slate, with next to no light underneath. */
const HEAVY = { lit: [0.5, 0.57, 0.72], dim: [0.17, 0.2, 0.31] } as const;

const mix = (a: Color, b: Color, t: number) =>
  a.map((part, i) => part + (b[i]! - part) * t) as unknown as Color;

/**
 * `closed`: how far the sky has closed over all of it, 0–1; then nothing casts a shadow. `dark`: how
 * heavy with rain they are.
 */
export function cloudLight(
  { azimuth, altitude }: Sun,
  {
    daylight,
    moon,
    closed,
    dark = 0,
  }: Record<'daylight' | 'moon' | 'closed', number> & {
    dark?: number;
  },
): CloudLight {
  const next = SKIES.findIndex(({ at }) => altitude >= at);
  const low = SKIES[next] ?? SKIES.at(-1)!,
    high = next < 0 ? low : SKIES[Math.max(0, next - 1)]!;
  const between = high === low ? 0 : ramp(altitude, high.at, low.at);
  const night = ramp(altitude, -8, -14);
  const shine = 1 + (MOONLIT - 1) * moon * night;
  const grey = 1 - 0.38 * closed;
  const color = (of: 'lit' | 'dim', by: number) =>
    mix(high[of], low[of], between).map((part, i) =>
      Math.min(1, part * by * shine * (1 - dark + (dark * HEAVY[of][i]!) / SKIES[0]![of][i]!)),
    ) as unknown as Color;
  const turned = (azimuth * Math.PI) / 180;
  const way = [Math.sin(turned), -Math.cos(turned)] as const;
  const up = (Math.min(HIGH[1], Math.max(HIGH[0], altitude)) * Math.PI) / 180;
  const far = FLOATS / Math.tan((Math.max(LOWEST, altitude) * Math.PI) / 180);
  return {
    sunward: [way[0] * Math.cos(up), way[1] * Math.cos(up), Math.sin(up)],
    cast: [way[0] * far, way[1] * far],
    dark: DARK * daylight * (1 - closed),
    lit: color('lit', grey),
    dim: color('dim', 0.5 + 0.5 * grey),
  };
}
