/**
 * Rain that starts with a few drops and stops the same way, and the streets it leaves wet behind it
 * (SPEC.md §4). `rainFor` (wind.ts) says whether it rains at all.
 */
export const WETNESS = {
  /** Seconds from the first drops to full rain, and from there to the last ones. */
  start: 8,
  stop: 14,
  /** Seconds of full rain until every puddle is there, and until the last has dried. */
  soak: 25,
  dry: 150,
  /** The same by night, with no sun to help. */
  night: 260,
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
 * `dt` seconds later, where it rains as hard as `target`. Without a `was`, the map opens as it would
 * be by then: in the rain, on streets already wet. How fast they dry goes by the `daylight`, 0–1.
 */
export function stepWetness(
  was: Wetness | undefined,
  target: number,
  dt: number,
  daylight = 1,
): Wetness {
  if (!was) return { rain: target, wet: target > 0 ? 1 : 0 };
  const { start, stop, soak, dry, night } = WETNESS;
  const rain = toward(was.rain, target, dt / (target > was.rain ? start : stop));
  return {
    rain,
    wet:
      rain > 0.1
        ? toward(was.wet, 1, (rain * dt) / soak)
        : toward(was.wet, 0, dt / (night + (dry - night) * daylight)),
  };
}
