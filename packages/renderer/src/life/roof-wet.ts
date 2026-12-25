/**
 * Roofs in the rain (SPEC.md §4): how much water lies on a spot of one, as rain leaves the streets wet
 * (rain.ts). Drop by drop all of it gets wet. It runs off sooner than off a street, and dries in
 * patches: first by the ridge and in the sun, last at the eaves, on rust, which is porous, and where
 * one sheet laps over the next and holds the water between them.
 */
import { float } from '../shaders/float';
import { ramp, SKY } from './sky';

export const ROOF_WET = {
  /** How wet the streets still are when the roofs are dry. */
  sooner: 0.25,
  /** Rain has wet every spot when the streets are so wet: a third. */
  drops: 3,
  /** What a spot keeps its water by, 1 in all. */
  patch: 0.55,
  eave: 0.15,
  shade: 0.12,
  lap: 0.18,
  /** How much of that there is between a dry spot and a whole film. */
  rim: 0.12,
  /** From how low a sun the wet roofs have its glare in full, and none, degrees. */
  sun: [4, 20],
  /** How much farther than a lamp's light its reflection is seen, m. */
  reach: 8,
} as const;

/** What a spot of a roof is like, 0–1 each. */
export type Spot = { patch: number; eave: number; shade: number; lap: number };

/** How long a spot keeps its water, 0 for the first to dry to 1 for the last. */
export const roofKeeps = ({ patch, eave, shade, lap }: Spot): number =>
  ROOF_WET.patch * patch + ROOF_WET.eave * eave + ROOF_WET.shade * shade + ROOF_WET.lap * lap;

/** How much of a film lies there, 0–1, on streets this `wet`; `dice` is the spot's own, for the rain. */
export function roofFilm(keeps: number, wet: number, rains = 0, dice = 0): number {
  const { drops, sooner, rim } = ROOF_WET;
  if (dice < drops * wet * Math.min(1, 10 * rains)) return 1;
  const left = Math.max(0, (wet - sooner) / (1 - sooner));
  return Math.min(1, Math.max(0, (keeps - 1 + left * (1 + rim)) / rim));
}

/** How much the wet roofs have of the sun's glare, 0–1: once the sky opens, not while it rains. */
export const glareNow = (now: {
  altitude: number;
  daylight: number;
  cloudCover: number;
  rain: number;
}): number =>
  now.daylight *
  ramp(now.altitude, ...ROOF_WET.sun) *
  (1 - ramp(now.cloudCover, SKY.maxCover, 1)) *
  (1 - Math.min(1, 4 * now.rain));

export const roofFilmGlsl = /* glsl */ `
float roofFilm(float keeps, float wet, float rains, float dice) {
  if (dice < ${float(ROOF_WET.drops)} * wet * min(1.0, 10.0 * rains)) return 1.0;
  float left = max(0.0, (wet - ${float(ROOF_WET.sooner)}) / ${float(1 - ROOF_WET.sooner)});
  return clamp((keeps - 1.0 + left * ${float(1 + ROOF_WET.rim)}) / ${float(ROOF_WET.rim)}, 0.0, 1.0);
}
float roofKeeps(float patch_, float eave, float shade, float lap) {
  return ${float(ROOF_WET.patch)} * patch_ + ${float(ROOF_WET.eave)} * eave + ${float(ROOF_WET.shade)} * shade + ${float(ROOF_WET.lap)} * lap;
}
`;
