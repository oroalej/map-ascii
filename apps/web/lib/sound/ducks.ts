/** The voices of ducks: one that has something to say, a flock that feeds, and one that is run at. */
import { between, buffer, type Build, filter, nth, type Rand, seeded, voice } from './dsp';

/** When, how long, its note in Hz and how loud. */
type Quack = readonly [time: number, seconds: number, f: number, level: number];

/**
 * Adds the quacks of one duck: a reedy buzz squeezed through a nasal bill, that falls. `size` is how
 * much higher its bill resonates than a drake's.
 */
function duck(out: Float32Array, quacks: readonly Quack[], size: number, rand: Rand) {
  for (const [time, seconds, f, level] of quacks)
    voice(out, time, seconds, rand, {
      pitch: [0, f * 0.92, 0.3, f * 1.08, 1, f * 0.8],
      amp: [0, 0, 0.15, level, 0.6, level * 0.8, 1, 0],
      formants: [
        [[0, 900 * size, 0.3, 1350 * size, 1, 1050 * size], 6, 1],
        [[0, 2100 * size, 0.3, 2600 * size, 1, 2300 * size], 7, 0.8],
        [600 * size, 3, 0.15],
      ],
      breath: 0.2,
      rasp: 0.45,
    });
}

/** A flock that is run at: who cries out, each with a bill of its own, the loudest first. */
const ALARMS: readonly (readonly (readonly [size: number, ...Quack[]])[])[] = [
  [
    [0.92, [0.01, 0.2, 292, 1], [0.31, 0.15, 270, 0.6]],
    [1.1, [0.1, 0.16, 338, 0.75], [0.52, 0.13, 306, 0.34]],
    [0.84, [0.21, 0.19, 236, 0.6]],
    [1.02, [0.66, 0.13, 284, 0.2]],
  ],
  // One calls it out, and then all of them at once.
  [
    [1.04, [0.01, 0.24, 322, 1]],
    [0.88, [0.2, 0.17, 252, 0.72], [0.55, 0.14, 234, 0.36]],
    [1.16, [0.27, 0.14, 352, 0.6], [0.44, 0.13, 330, 0.42]],
    [0.8, [0.38, 0.2, 218, 0.5]],
    [0.96, [0.76, 0.14, 262, 0.22], [0.95, 0.12, 246, 0.13]],
  ],
  // Two that keep on about it as they go.
  [
    [0.96, [0.01, 0.15, 278, 0.9], [0.23, 0.14, 270, 0.7], [0.46, 0.13, 256, 0.42]],
    [1.12, [0.09, 0.14, 344, 0.8], [0.34, 0.13, 326, 0.5], [0.61, 0.12, 304, 0.26]],
  ],
];

/** Feeding, how many mutter within a lap, one after another and over each other. */
const MUTTERS = 13;

export const DUCK_SHOTS = {
  // One duck: three falling quacks.
  quack(rand, take) {
    const { seconds, size, quacks } = nth<{
      seconds: number;
      size: number;
      quacks: readonly Quack[];
    }>(
      [
        {
          seconds: 0.95,
          size: 1,
          quacks: [
            [0.01, 0.2, 265, 1],
            [0.3, 0.17, 250, 0.8],
            [0.56, 0.16, 236, 0.6],
          ],
        },
        // A hen laughs at something: one long quack, then a string that runs down.
        {
          seconds: 1.3,
          size: 0.87,
          quacks: [
            [0.01, 0.36, 318, 1],
            [0.43, 0.13, 292, 0.9],
            [0.59, 0.12, 276, 0.75],
            [0.74, 0.115, 258, 0.6],
            [0.885, 0.11, 240, 0.45],
            [1.03, 0.11, 222, 0.32],
          ],
        },
      ],
      take,
    );
    const out = buffer(seconds);
    duck(out, quacks, size, rand);
    return out;
  },

  // A flock bursts apart: a handful of them quack over one another, each at its own pitch, and it
  // thins out as they get away.
  quacks(rand, take) {
    const out = buffer(1.3);
    for (const [size, ...quacks] of nth(ALARMS, take)) duck(out, quacks, size, rand);
    // From over their backs, not from the bill.
    return filter(out, 'low', [0, 2600, 0.4, 2000, 1, 1400], 0.6, false);
  },
} satisfies Record<string, Build>;

export const DUCK_LOOPS = {
  // Many ducks that feed: a low chuckle here and there, "wek-wek-wek", with the bill hardly open.
  gabble(rand, take) {
    const seconds = nth([5.6, 5.1], take);
    const out = buffer(seconds);
    for (let k = 0; k < MUTTERS; k++) {
      // Each has a throat of its own, and some are farther off.
      const own = seeded(Math.floor(1e6 * rand()));
      const size = between(own, 0.82, 1.14);
      const f = 205 * size * between(own, 0.9, 1.1);
      const far = between(own, 0.35, 1);
      let time = ((k + between(own, 0, 0.8)) / MUTTERS) * seconds;
      for (let q = 2 + Math.floor(3.4 * own()); q > 0; q--) {
        const length = between(own, 0.075, 0.12);
        const g = far * between(own, 0.6, 1);
        voice(out, time % seconds, length, own, {
          pitch: [0, f * 0.95, 0.3, f * 1.06, 1, f * 0.84],
          amp: [0, 0, 0.3, g, 0.6, 0.7 * g, 1, 0],
          formants: [
            [[0, 520 * size, 0.35, 760 * size, 1, 560 * size], 4, 1],
            [1350 * size, 6, 0.3],
          ],
          breath: 0.12,
          rasp: 0.35,
        });
        time += length + between(own, 0.035, 0.075);
      }
    }
    return filter(out, 'low', 1500, 0.6);
  },
} satisfies Record<string, Build>;
