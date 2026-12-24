/**
 * Steam off the wet streets once the sun is out (SPEC.md §4): how much of it rises, and how it goes
 * with the wind. It is drawn by drawings/steam.ts. Pure, so it can be unit-tested.
 */
import { float } from '../shaders/float';
import { ramp, SKY } from './sky';

export const STEAM = {
  /** How high the sun has to stand to warm the ground, degrees. */
  sun: [12, 32],
  /** How wet a place is when it is thickest: less while it still streams, or is almost dry. */
  wet: 0.3,
  soaked: [0.8, 1],
  least: 0.4,
  /** From where on it would only be a speck or two, m a character. */
  far: [1.3, 2.2],
  /** How fast it goes, m/s: up the screen by itself, and with a wind of 1; its curls, of that. */
  drift: 0.35,
  carried: 1.1,
  curls: 0.6,
  boils: 0.45,
  /** How far aside of where it rises it is seen, m. */
  leans: 0.9,
} as const;

/** How much of it the sun draws from a film of water, 0–1, wherever there is one. */
export function steamNow(now: {
  altitude: number;
  daylight: number;
  cloudCover: number;
  rain: number;
  /** How much ground a character covers, m. */
  size: number;
}): number {
  return (
    now.daylight *
    ramp(now.altitude, ...STEAM.sun) *
    // The sky has to open first.
    (1 - ramp(now.cloudCover, SKY.maxCover, 1)) *
    (1 - Math.min(1, 4 * now.rain)) *
    (1 - ramp(now.size, ...STEAM.far))
  );
}

/** How much of that rises where the ground is this `wet` and it `rains`, 0–1, as in the shader. */
export const steamOff = (wet: number, rains: number): number =>
  Math.min(1, wet / STEAM.wet) *
  (1 - (1 - STEAM.least) * ramp(wet, ...STEAM.soaked)) *
  (1 - Math.min(1, 4 * rains));

export const steamGlsl = /* glsl */ `
float steamOff(float wet, float rains) {
  return min(1.0, wet / ${float(STEAM.wet)}) * (1.0 - ${float(1 - STEAM.least)} * clamp((wet - ${float(STEAM.soaked[0])}) / ${float(+(STEAM.soaked[1] - STEAM.soaked[0]).toFixed(3))}, 0.0, 1.0)) * (1.0 - min(1.0, 4.0 * rains));
}
`;
