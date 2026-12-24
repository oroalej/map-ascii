/** What is heard of a sheet of iron that a storm takes off a roof (storm/roofs.ts in the renderer): dull and far, as all of it is. */
import { between, buffer, type Build, filter, noise, nth, puff, strike } from './dsp';
import { type Hit, knock } from './places';

/** Thin iron, held down in places: it booms low, and rings a little and not for long. */
const IRON = [
  [132, 0.07, 1],
  [217, 0.09, 0.8],
  [391, 0.06, 0.55],
  [640, 0.045, 0.32],
  [1030, 0.022, 0.16],
] as const;

export const ROOFING_SHOTS = {
  // It lifts and is slapped back on its battens, and shivers there.
  sheetRattle(rand, take) {
    const out = buffer(0.95);
    const beats = nth([11, 14, 9], take);
    knock(out, 0.01, 0.8, IRON, rand, false);
    for (let k = 0; k < 7; k++) {
      const time = 0.07 + (k + between(rand, -0.15, 0.15)) / beats;
      knock(out, time, 0.5 * 0.72 ** k * between(rand, 0.7, 1), IRON.slice(1), rand, false);
    }
    return filter(out, 'low', 1300, 0.6, false);
  },

  // It comes down flat: a clang, a bounce or two, and it scrapes to a rest.
  sheetClang(rand, take) {
    const out = buffer(1.8);
    const hits = nth<readonly Hit[]>(
      [
        [
          [0.01, 1],
          [0.24, 0.5],
          [0.37, 0.28],
        ],
        [
          [0.01, 0.7],
          [0.11, 1],
          [0.42, 0.35],
        ],
      ],
      take,
    );
    const low = filter(noise(16384, rand), 'low', 420, 0.7);
    const grit = filter(noise(16384, rand), 'band', 620, 1.1);
    for (const [time, level] of hits) {
      knock(out, time, level, IRON, rand, false);
      strike(out, time, 74, 0.06, 0.6 * level, false);
      puff(out, low, time, 0.002, 0.035, 1.1 * level, rand);
    }
    const slides = hits.at(-1)![0];
    puff(out, grit, slides, 0.12, 0.13, 0.5, rand);
    for (let k = 0; k < 9; k++)
      knock(out, slides + 0.06 + 0.055 * k, 0.14 * 0.86 ** k * between(rand, 0.5, 1), IRON.slice(1), rand, false); // prettier-ignore
    return filter(out, 'low', 1500, 0.6, false);
  },
} satisfies Record<string, Build>;
