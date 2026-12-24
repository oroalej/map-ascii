/** What clicks: the relays of a traffic light's controller, and the visitor's flashlight. */
import { between, buffer, type Build, filter, nth, type Rand, strike, tone } from './dsp';
import { HUM } from './power';

/** A relay in the cabinet by the road pulls in: its arm lands, and the box gives a little with it. */
function relay(out: Float32Array, time: number, level: number, size: number, rand: Rand) {
  for (const [f, decay, gain] of [
    [148, 0.02, 1],
    [395, 0.011, 0.7],
    [930, 0.004, 0.25],
  ] as const)
    strike(out, time, f * size * between(rand, 0.98, 1.02), decay, gain * level, false);
}

export const SWITCH_SHOTS = {
  // The light is about to change: one dry clunk. Another takes over from the first.
  relay(rand, take) {
    const out = buffer(0.24);
    const [size, late] = nth(
      [
        [1, 0.03],
        [0.92, 0.045],
      ] as const,
      take,
    );
    relay(out, 0.01, 1, size, rand);
    relay(out, 0.01 + late, 0.35, 1.25 * size, rand);
    return filter(out, 'low', 1300, 0.6, false);
  },

  // It pulls in, lets go and tries again, weaker each time, and what hummed in the cabinet runs down.
  falter(rand, take) {
    const tries = nth(
      [
        [
          [0.01, 1],
          [0.15, 0.7],
          [0.26, 0.5],
        ],
        [
          [0.01, 1],
          [0.21, 0.6],
        ],
      ] as const,
      take,
    );
    const out = buffer(1.25);
    for (const [time, level] of tries) relay(out, time, level, 1 - 0.1 * (1 - level), rand);
    const down = [0, 118, 0.2, 114, 1, 52];
    tone(out, tries.at(-1)![0] + 0.03, 0.88, down, [0, 0, 0.1, 0.26, 0.45, 0.2, 1, 0], HUM);
    return filter(out, 'low', 900, 0.6, false);
  },

  // The flasher of a light that is broken, small and wooden like a clock: on, then off a little lower.
  flasher(_rand, take) {
    const out = buffer(0.2);
    const note = nth([1, 0.8], take);
    for (const [f, decay, gain] of [
      [320, 0.016, 1],
      [760, 0.008, 0.4],
    ] as const) {
      strike(out, 0.01, f * note, decay, gain, false);
      // Taken off its first instant, so that it lands softly.
      strike(out, 0.01, f * note, 0.0025, -0.8 * gain, false);
    }
    return filter(out, 'low', 1200, 0.6, false);
  },

  // The flashlight's plastic button: let out again, or pressed in until it latches.
  torch(rand, take) {
    const out = buffer(0.17);
    const parts = nth(
      [
        [
          [0.01, 700, 1],
          [0.04, 480, 0.45],
        ],
        [
          [0.01, 620, 0.5],
          [0.052, 880, 1],
        ],
      ] as const,
      take,
    );
    for (const [time, f, level] of parts) {
      strike(out, time, f * between(rand, 0.98, 1.02), 0.006, level, false);
      strike(out, time, 2.3 * f, 0.002, 0.4 * level, false);
    }
    return filter(out, 'low', 2400, 0.6, false);
  },
} satisfies Record<string, Build>;
