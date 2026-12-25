/**
 * How full the streams run that rain makes in the streets (SPEC.md §4 "Rainwater"). They gather in
 * hard rain only, the small ones first and the large ones once the small ones reach them, and run off
 * in the same order after it. The streams themselves, and what they look like: runoff/.
 */
export const RUNOFF = {
  /** How hard it has to rain for the first water to run, and for all of it, 0–1 (life/rain.ts). */
  rain: [0.55, 0.85],
  /** Seconds of it until the small ones run full, and until they have run off after it. */
  rise: 40,
  fall: 45,
  /** How many seconds the large ones are behind them. */
  lag: 25,
} as const;

/** 0–1 each: how full the small streams run, and the large ones after them. */
export type Flow = { small: number; large: number };

/** How much of it is left to be told from none. */
const DRY = 0.004;

/**
 * `dt` seconds later, where it rains as hard as `rain`. Without a `was`, the map opens as it would be
 * by then: in hard rain, with all of them full.
 */
export function stepFlow(was: Flow | undefined, rain: number, dt: number): Flow {
  const [from, to] = RUNOFF.rain;
  const target = Math.min(1, Math.max(0, (rain - from) / (to - from)));
  if (!was) return { small: target, large: target };
  const small =
    target > was.small
      ? Math.min(target, was.small + dt / RUNOFF.rise)
      : Math.max(target, was.small - dt / RUNOFF.fall);
  // Three times its lag is as good as there.
  const large = was.large + (small - was.large) * (1 - Math.exp((-2 * dt) / RUNOFF.lag));
  return { small, large: target === 0 && large < DRY ? 0 : large };
}
