/**
 * What rain sounds like, by how hard it falls (SPEC.md §4 "Sound"): single soft ticks in a drizzle, a
 * hush in steady rain, and big drops with a body under them in a downpour. Turned down, one recording
 * of dense rain is a faint hiss at every strength but its own.
 */
import { ramp } from './view';

/** How loud each loop is, 0–1, at a strength of the rain 0–1. They hand over with no dip. */
export function rainLoops(rain: number, zoom: number) {
  const dense = Math.min(rain, 0.6) * (0.5 + 0.5 * ramp(0.1, 0.45, rain));
  return {
    // From farther up no single drop is heard.
    drizzle: ramp(0, 0.2, rain) * (1 - ramp(0.3, 0.6, rain)) * ramp(14.5, 17.5, zoom),
    rain: dense - 0.22 * ramp(0.7, 1, rain),
    downpour: ramp(0.6, 1, rain) ** 0.7,
  } as const;
}
