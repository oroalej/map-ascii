/** The generator beside a building in a storm's power cut (SPEC.md §4 "Storms"). */
import { type Build, nth } from './dsp';
import { engine } from './engines';

export const GENERATOR_LOOPS = {
  // A small engine in a box, round the corner of the house: it runs on at the one speed that makes the
  // mains' hum, low and soft, with every other beat a little weaker. No fan, no clatter.
  generator: (rand, take) =>
    engine(
      rand,
      nth(
        [
          { seconds: 5, hum: 60, harmonics: [0.5, 1, 0.7, 0.4, 0.2, 0.1], putter: 0.3, air: 0.15 },
          { seconds: 5.4, hum: 50, harmonics: [0.4, 1, 0.8, 0.5, 0.25, 0.1], putter: 0.38, air: 0.15 }, // prettier-ignore
        ],
        take,
      ),
    ),
} satisfies Record<string, Build>;
