/**
 * Rain that starts with a few drops and stops the same way, and the streets it leaves wet behind it
 * (SPEC.md §4). `rainFor` (wind.ts) says whether it rains at all, and showers.ts what kinds there are.
 */
import { rainFall, type RainFall } from './shelter';
import { ramp } from './sky';
import type { WindNow } from './wind';

export const WETNESS = {
  /** Seconds from the first drops to as hard as it gets, and from full rain to the last ones. */
  start: 8,
  stop: 14,
  /** Seconds of full rain until every puddle is there, and until the last has dried. */
  soak: 25,
  dry: 150,
  /** The same by night, with no sun to help. */
  night: 260,
  /** And until it has come through the trees, and in under the roofs (shelter.ts). */
  under: 120,
} as const;

export type Wetness = {
  /** How hard it rains, 0–1. */
  rain: number;
  /** How wet the streets are, 0–1. */
  wet: number;
  /** How far the rain has got under the trees and the roofs, 0–1; and how it fell when it began. */
  under: number;
  fall: RainFall;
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
 * be by then: in the rain, on streets already wet. How fast they dry goes by the `daylight`, 0–1.
 * What was dry when the rain began stays as the `wind` had it then; without one, as it was.
 */
export function stepWetness(
  was: Wetness | undefined,
  target: number,
  dt: number,
  daylight = 1,
  wind?: WindNow,
): Wetness {
  if (!was) {
    const soaked = soaksTo(target);
    return { rain: target, wet: soaked, under: soaked, fall: rainFall(wind) };
  }
  const { start, stop, soak, dry, night, under } = WETNESS;
  // A light rain takes as long to get going as a hard one.
  const rain = toward(was.rain, target, target > was.rain ? (dt * target) / start : dt / stop);
  const to = soaksTo(rain);
  const dries = dt / (night + (dry - night) * daylight);
  const wet = toward(was.wet, to, to > was.wet ? (rain * dt) / soak : dries);
  return {
    rain,
    wet,
    // Under a tree it stays drier than in the open, and no rain dries it.
    under: to
      ? Math.max(was.under, toward(was.under, to, (rain * dt) / under))
      : wet > 0
        ? was.under
        : 0,
    fall: was.wet > 0 || !wind ? was.fall : rainFall(wind),
  };
}
