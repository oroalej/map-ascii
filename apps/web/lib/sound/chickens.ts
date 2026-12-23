/** What is heard of the chickens beside the houses (the renderer's touch/chickens.ts). */
import type { Interaction } from '@atlas/renderer';
import { between, buffer, type Build, nth, tone } from './dsp';
import type { Answer } from './taps';

/** The throat of a hen, and how her note swells and falls. */
const THROAT = [1, 0.4, 0.16, 0.05] as const;
const NOTE = [0, 0, 0.18, 1, 0.45, 0.6, 1, 0] as const;

export const CHICKEN_SHOTS = {
  // A hen looks up: "buk", or "buk-buk", or "buk-baaw" with the last one drawn out. Notes, no rattle.
  cluck(rand, take) {
    const notes = nth(
      [
        [[0.01, 0.11, 430, 350, 1]],
        [
          [0.01, 0.09, 400, 340, 0.8],
          [0.17, 0.11, 440, 350, 1],
        ],
        [
          [0.01, 0.08, 390, 340, 0.7],
          [0.15, 0.24, 500, 390, 1],
        ],
      ] as const,
      take,
    );
    const out = buffer(0.42);
    for (const [time, seconds, from, to, level] of notes) {
      const f = between(rand, 0.98, 1.02);
      const amp = NOTE.map((v, i) => (i % 2 ? v * level : v));
      tone(out, time, seconds, [0, 0.9 * f * from, 0.25, f * from, 1, f * to], amp, THROAT);
    }
    return out;
  },

  // A chick: two or three small round notes, each falling a little.
  peep(rand) {
    const out = buffer(0.4);
    for (const [time, level] of [
      [0.01, 0.7],
      [0.13, 1],
      [0.26, 0.6],
    ] as const) {
      const f = between(rand, 0.97, 1.03) * 2300;
      const amp = NOTE.map((v, i) => (i % 2 ? v * level : v));
      tone(out, time, 0.09, [0, f, 1, 0.86 * f], amp, [1, 0.06]);
    }
    return out;
  },
} satisfies Record<string, Build>;

/** Those that answer are heard as from where they are, and beside the one at hand they are soft. */
const ANSWER = 0.6;

/** The hen that was clicked, her rooster, and those that answer him: each always in its own voice. */
export function crowed({ who, seed, after, answers }: Extract<Interaction, { kind: 'crow' }>) {
  const heard: Answer[] = [];
  if (who === 'chick') heard.push({ name: 'peep' });
  // A rooster that needs a rest has no more than that to say.
  else if (who === 'hen' || after === undefined)
    heard.push({ name: 'cluck', ...(who === 'rooster' && { rate: 0.8 }) });
  if (after !== undefined) heard.push({ name: 'rooster', after, who: seed });
  for (const { seed, after, lng, lat } of answers)
    heard.push({ name: 'rooster', after, who: seed, gain: ANSWER, from: { lng, lat } });
  return heard;
}
