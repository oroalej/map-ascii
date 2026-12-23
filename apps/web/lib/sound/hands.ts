/** What is heard of whoever the visitor holds: the purr of a cat, and someone picked up and set down. */
import { between, buffer, type Build, filter, noise, puff, SOUND_RATE, strike, tone } from './dsp';

/** A cat purrs without a pause, in and out: breaths in the loop, and strokes of its throat a second. */
const PURR = { seconds: 4.8, breaths: 3, strokes: 25 } as const;

export const HAND_LOOPS = {
  // A cat purrs: soft low air that its throat opens and shuts, fuller and darker as it breathes out.
  purr(rand) {
    const out = buffer(PURR.seconds);
    const n = out.length;
    const air = noise(n, rand);
    const [chest, throat] = [
      filter(filter(air.slice(), 'band', 150, 0.8), 'low', 260),
      filter(filter(air, 'band', 330, 0.9), 'low', 420),
    ];
    for (let i = 0; i < n; i++) {
      const seconds = i / SOUND_RATE;
      const stroke = (seconds * PURR.strokes) % 1;
      // Quick to open and slow to shut, without a corner that would click.
      const opens = Math.sin(Math.PI * Math.sqrt(stroke)) ** 2;
      const breath = Math.sin((2 * Math.PI * seconds * PURR.breaths) / PURR.seconds);
      const loud = 0.7 + 0.3 * breath;
      out[i] = loud * (0.12 + opens) * (chest[i]! + (0.5 - 0.25 * breath) * throat[i]!);
    }
    return out;
  },
} satisfies Record<string, Build>;

export const HAND_SHOTS = {
  // Up into the hand: a soft slide, as of a finger along a string.
  lift() {
    const out = buffer(0.26);
    const amp = [0, 0, 0.25, 1, 0.6, 0.6, 1, 0];
    tone(out, 0.005, 0.2, [0, 260, 1, 520], amp, [1, 0.18, 0.05]);
    return out;
  },

  // Down on their feet: both of them at once, almost, on packed earth.
  thump(rand) {
    const out = buffer(0.4);
    const earth = filter(noise(8192, rand), 'low', 260, 0.6);
    for (const [time, level] of [
      [0.01, 1],
      [0.055, 0.55],
    ] as const) {
      const f = between(rand, 0.97, 1.03);
      strike(out, time, 92 * f, 0.045, level, false);
      strike(out, time, 158 * f, 0.025, 0.4 * level, false);
      puff(out, earth, time, 0.004, 0.022, 0.8 * level, rand);
    }
    return out;
  },
} satisfies Record<string, Build>;
