/** What golf sounds like: a ball that is hit, and one that drops into the cup. */
import { between, buffer, type Build, filter, noise, puff, strike } from './dsp';

/** A putt that drops: it falls on the bottom of the cup and rattles there, s, and how loud. */
const RATTLE = [
  [0.01, 1],
  [0.085, 0.55],
  [0.135, 0.34],
  [0.168, 0.2],
] as const;

export const GOLF_SHOTS = {
  // A hard small ball on a hollow head: a crisp "tock", and the air behind it.
  golfHit(rand) {
    const out = buffer(0.28);
    const size = between(rand, 0.95, 1.06);
    for (const [f, decay, level] of [
      [980, 0.011, 0.8],
      [1720, 0.009, 1],
      [2900, 0.005, 0.5],
      [340, 0.012, 0.45],
    ] as const)
      strike(out, 0.012, f * size, decay, level, false);
    puff(out, filter(noise(8192, rand), 'band', 1500, 0.8), 0.012, 0.001, 0.045, 0.35, rand);
    return filter(out, 'low', 4500, 0.7, false);
  },

  // Plastic on plastic, a hand's breadth down in the ground.
  golfCup(rand) {
    const out = buffer(0.4);
    for (const [at, level] of RATTLE) {
      const size = between(rand, 0.95, 1.07);
      strike(out, at, 620 * size, 0.014, 0.8 * level, false);
      strike(out, at, 1310 * size, 0.008, 0.6 * level, false);
    }
    return filter(out, 'low', 2600, 0.7, false);
  },
} satisfies Record<string, Build>;
