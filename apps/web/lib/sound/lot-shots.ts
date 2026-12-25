/** What a parking lot sounds like: a car that backs up, and doors that shut. */
import {
  between,
  buffer,
  type Build,
  filter,
  noise,
  nth,
  puff,
  type Rand,
  strike,
  tone,
} from './dsp';

/** A car door falls shut: a padded box more than sheet metal, and its latch right after. */
function shut(out: Float32Array, air: Float32Array, time: number, level: number, rand: Rand) {
  const size = between(rand, 0.96, 1.04);
  for (const [late, f, decay, gain] of [
    [0, 92, 0.05, 1],
    [0, 187, 0.032, 0.75],
    [0.004, 305, 0.018, 0.35],
    [0.034, 236, 0.02, 0.35],
  ] as const)
    strike(out, time + late, f * size, decay, gain * level, false);
  puff(out, air, time, 0.006, 0.024, 0.7 * level, rand);
}

export const LOT_SHOTS = {
  // The small speaker under a bumper: two or three round beeps, each softer than the one before.
  backBeep(_rand, take) {
    const { note, beeps } = nth(
      [
        { note: 880, beeps: 3 },
        { note: 940, beeps: 2 },
        { note: 830, beeps: 3 },
      ] as const,
      take,
    );
    const out = buffer(0.15 + 0.4 * beeps);
    for (let k = 0; k < beeps; k++) {
      const level = 0.8 ** k;
      // It swells and lets go: a tone cut on and off would click.
      const amp = [0, 0, 0.22, level, 0.55, 0.8 * level, 1, 0];
      tone(out, 0.01 + 0.4 * k, 0.2, note, amp, [1, 0.03]);
    }
    return filter(out, 'low', 1500, 0.6, false);
  },

  // Two of them, one on either side: whoever drives, and then whoever came along.
  carDoor(rand, take) {
    const second = nth([0.31, 0.46, 0.24], take);
    const out = buffer(second + 0.45);
    const air = filter(noise(8192, rand), 'low', 240, 0.6);
    shut(out, air, 0.01, 1, rand);
    shut(out, air, second, 0.6, rand);
    return filter(out, 'low', 800, 0.6, false);
  },
} satisfies Record<string, Build>;
