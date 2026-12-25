/**
 * Rain that starts with a few drops and stops the same way, and the streets it leaves wet behind it
 * (SPEC.md §4). `rainFor` (wind.ts) says whether it rains at all.
 */
import { rainFall, type RainFall } from './shelter';
import type { WindNow } from './wind';

export const WETNESS = {
  /** Seconds from the first drops to full rain, and from there to the last ones. */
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
  const soaked = target > 0 ? 1 : 0;
  if (!was) return { rain: target, wet: soaked, under: soaked, fall: rainFall(wind) };
  const { start, stop, soak, dry, night, under } = WETNESS;
  const rain = toward(was.rain, target, dt / (target > was.rain ? start : stop));
  const falls = rain > 0.1;
  const wet = falls
    ? toward(was.wet, 1, (rain * dt) / soak)
    : toward(was.wet, 0, dt / (night + (dry - night) * daylight));
  return {
    rain,
    wet,
    under: falls ? toward(was.under, 1, (rain * dt) / under) : wet > 0 ? was.under : 0,
    fall: was.wet > 0 || !wind ? was.fall : rainFall(wind),
  };
}
