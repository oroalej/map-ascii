/**
 * What the sun makes of the morning's fog (SPEC.md §4 "Golden fog"): rose before it is up, deep orange as
 * it comes over the land, then gold, and the cool gray of any fog once it stands high. It shines through
 * from one side, so the side of a bank that looks its way glows and the other stays dim (life/mist.ts
 * `sunned`); what the mountain keeps in its shadow has none of it (mountain/valley-shader.ts).
 */
import { lerp } from '../math';
import { closedSky, ramp, type Meters } from './sky';
import type { Sun } from './sun';

type Color = readonly [number, number, number];
export type FogLight = {
  /** On the side of a bank that looks to the sun, and on the one that looks away. */
  color: Color;
  dim: Color;
  /** How much of the fog's color it is where the sun reaches, 0–1, and over the view as a whole, which may lie in a mountain's shadow. */
  lit: number;
  share: number;
  /** The same for what the sun itself cannot reach yet: all the sky glows before it is up. */
  sky: number;
  /** The way to it over the ground, east and south. */
  way: Meters;
};

/** By the sun's altitude, degrees, as the light on the drawings goes (drawings/gold.ts `HOUR`), only redder: it goes through all the fog. */
const HOURS: readonly (readonly [at: number, share: number, color: Color, dim: Color])[] = [
  [-9, 0, [0.62, 0.45, 0.68], [0.42, 0.4, 0.6]],
  [-4, 0.6, [0.88, 0.48, 0.6], [0.48, 0.36, 0.58]],
  [-0.8, 0.95, [1, 0.47, 0.3], [0.56, 0.32, 0.46]],
  [2, 1, [1, 0.55, 0.2], [0.62, 0.34, 0.32]],
  [7, 1, [1, 0.73, 0.32], [0.64, 0.46, 0.34]],
  [13, 0.75, [1, 0.87, 0.58], [0.66, 0.6, 0.52]],
  [24, 0, [1, 0.96, 0.86], [0.7, 0.7, 0.7]],
];
/** While it comes over the land, degrees: the sky's share gives way to its own. */
const RISES = [-1, 1.5] as const;
/** What a shower leaves of it, and the mountain's shadow. */
const WET = 0.15,
  SHADED = 0.2;

const mix = (a: Color, b: Color, t: number) =>
  a.map((part, i) => lerp(part, b[i]!, t)) as unknown as Color;

export const NO_FOG_LIGHT: FogLight = {
  color: [1, 1, 1],
  dim: [1, 1, 1],
  lit: 0,
  share: 0,
  sky: 0,
  way: [0, 0],
};
export function fogLight({
  sunAt,
  weather,
}: {
  sunAt?: Sun | undefined;
  weather: { cloudCover?: number; gloom?: number; rain?: number; shaded?: number };
}): FogLight {
  const next = sunAt ? HOURS.findIndex(([at]) => sunAt.altitude < at) : 0;
  if (!sunAt || next <= 0) return NO_FOG_LIGHT;
  const [[from, a, low, under], [to, b, high, over]] = [HOURS[next - 1]!, HOURS[next]!];
  const t = ramp(sunAt.altitude, from, to);
  const dry = 1 - (1 - WET) * Math.min(1, 2 * (weather.gloom ?? weather.rain ?? 0));
  const open = (1 - closedSky(weather.cloudCover ?? 0)) * dry * lerp(a, b, t);
  const turned = (sunAt.azimuth * Math.PI) / 180;
  return {
    color: mix(low, high, t),
    dim: mix(under, over, t),
    lit: open,
    share: open * lerp(1, SHADED, weather.shaded ?? 0),
    sky: open * (1 - ramp(sunAt.altitude, ...RISES)),
    way: [Math.sin(turned), -Math.cos(turned)],
  };
}

const pure = (color: readonly number[]) => color.map((part) => part / Math.max(...color));
/**
 * The two colors that any character of it is between, each as bright as can be: so whatever lights the
 * ground anew (drawings/gold.ts) knows what is fog and leaves it be. `ink` is what it has without the sun.
 */
export const fogHues = ({ color, dim, share }: FogLight, ink: readonly number[]) =>
  [dim, color].map((glow) => pure(ink.map((part, i) => lerp(part, glow[i]!, share))));

/** Whether that is plain enough for people to talk about, once the sun is up. */
export const goldenFog = (sunAt: Sun | undefined, cloudCover: number): boolean =>
  !!sunAt &&
  sunAt.altitude > 0 &&
  sunAt.altitude < 12 &&
  fogLight({ sunAt, weather: { cloudCover } }).share > 0.6;
