/**
 * Rain that starts with a few drops and stops the same way, and the streets it leaves wet behind it
 * (SPEC.md §4). `rainFor` (wind.ts) says whether it rains at all, and showers.ts what kinds there are.
 */
import { ramp } from './sky';

export const WETNESS = {
  /** Seconds from the first drops to as hard as it gets, and from full rain to the last ones. */
  start: 8,
  stop: 14,
  /** Seconds of full rain until every puddle is there, and until the last has dried. */
  soak: 25,
  dry: 150,
} as const;

export type Wetness = {
  /** How hard it rains, 0–1. */
  rain: number;
  /** How wet the streets are, 0–1. */
  wet: number;
};

const toward = (from: number, to: number, step: number) =>
  from < to ? Math.min(to, from + step) : Math.max(to, from - step);

/**
 * How wet rain this hard makes the streets in the end, 0–1: a drizzle only darkens them, before the
 * first puddle; rain in sunshine leaves the deepest, and a downpour fills them all.
 */
export const soaksTo = (rain: number): number =>
  0.3 * ramp(rain, 0.1, 0.18) + 0.45 * ramp(rain, 0.22, 0.45) + 0.25 * ramp(rain, 0.52, 0.8);

/**
 * How hard it rains to whoever is out in it, in steps, for their thresholds to be sure of: not worth
 * a thought, a drizzle or a sunshower (0.3), steady rain (0.6) and a downpour (1).
 */
export const feltRain = (rain: number): number =>
  rain <= 0.1 ? 0 : rain <= 0.38 ? 0.3 : rain <= 0.7 ? 0.6 : 1;

/**
 * `dt` seconds later, where it rains as hard as `target`. Without a `was`, the map opens as it would
 * be by then: in the rain, on streets already wet.
 */
export function stepWetness(was: Wetness | undefined, target: number, dt: number): Wetness {
  if (!was) return { rain: target, wet: soaksTo(target) };
  const { start, stop, soak, dry } = WETNESS;
  // A light rain takes as long to get going as a hard one.
  const rain = toward(was.rain, target, target > was.rain ? (dt * target) / start : dt / stop);
  const wet = soaksTo(rain);
  return {
    rain,
    wet: toward(was.wet, wet, wet > was.wet ? (rain * dt) / soak : dt / dry),
  };
}
