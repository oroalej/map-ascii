/**
 * What is heard of a car that dies in a flooded street (SPEC.md §4 "Storms"), how its driver tries to
 * start it, and of those who push it, or drag a branch off the road.
 */
import { at, between, buffer, type Build, filter, noise, nth, puff, type Rand, tone } from './dsp';
import { replay, say, tune } from './places';

/** Levels of the harmonics of a small engine that labors, and of the motor that starts it. */
const LABORS = [0.6, 1, 0.6, 0.35, 0.15] as const;
const STARTER = [0.5, 1, 0.45, 0.2, 0.08] as const;

/** One misfire: the engine jerks, falls back, and a wet cough leaves its pipe. */
function misfire(out: Float32Array, time: number, seconds: number, level: number, rand: Rand) {
  const f = between(rand, 74, 86);
  const fall = [0, 0, 0.12, level, 0.45, 0.45 * level, 1, 0];
  tone(out, time, seconds, [0, f, 0.2, 1.25 * f, 1, 0.55 * f], fall, LABORS);
  const cough = filter(noise(8192, rand), 'low', 330, 0.7);
  puff(out, cough, time + 0.02, 0.012, 0.045, 1.6 * level, rand);
}

/** The starter turns the engine over, `strokes` a second: at each it has to push one up. */
function turnOver(out: Float32Array, times: readonly number[], pitch: number, rand: Rand) {
  const gears = filter(noise(8192, rand), 'band', 420, 0.8);
  times.slice(0, -1).forEach((time, k) => {
    const long = times[k + 1]! - time;
    const f = pitch * between(rand, 0.97, 1.03);
    // It sinks as it pushes, and is quicker once that is over.
    tone(out, time, long, [0, f, 0.45, 0.8 * f, 1, 1.05 * f], [0, 0.12, 0.4, 1, 1, 0.12], STARTER);
    puff(out, gears, time + 0.4 * long, 0.03, 0.03, 0.5, rand);
  });
}
/** When each of so many strokes begins, s, one after the other `gap` apart, and ever slower by `tires`. */
const strokes = (count: number, gap: number, tires: number) =>
  Array.from({ length: count + 1 }, (_, k) => 0.02 + k * gap * (1 + tires * k));

export const PUSHING_SHOTS = {
  // It coughs as it dies: hard twice, then weaker, and a last one that never gets round.
  sputter(rand, take) {
    const out = buffer(2.2);
    const jerks = nth(
      [
        [
          [0.02, 0.42, 0.75],
          [0.5, 0.5, 1],
          [1.08, 0.3, 0.5],
          [1.5, 0.5, 0.42],
        ],
        [
          [0.02, 0.3, 0.9],
          [0.36, 0.26, 0.6],
          [0.72, 0.5, 1],
          [1.42, 0.62, 0.4],
        ],
      ] as const,
      take,
    );
    for (const [time, seconds, level] of jerks) misfire(out, time, seconds, level, rand);
    return filter(out, 'low', 750, 0.6, false);
  },

  // The starter turns it over, "rr-rr-rr-rr", ever more tired, and it doesn't catch.
  crank(rand, take) {
    const [count, gap, pitch] = nth(
      [
        [7, 0.16, 118],
        [9, 0.145, 128],
      ] as const,
      take,
    );
    const times = strokes(count, gap, 0.022);
    const out = buffer(times.at(-1)! + 0.12);
    turnOver(out, times, pitch, rand);
    return filter(out, 'low', 850, 0.6, false);
  },

  // It turns over, stumbles, catches and is revved once or twice, and hums on until its own loop
  // has taken over (mix.ts).
  restart(rand, take) {
    const [count, revs] = nth(
      [
        [3, [0, 52, 0.12, 78, 0.3, 168, 0.5, 112, 0.62, 104, 1, 92]],
        [4, [0, 50, 0.1, 74, 0.22, 146, 0.36, 98, 0.52, 172, 0.72, 104, 1, 92]],
      ] as const,
      take,
    );
    const times = strokes(count, 0.14, 0);
    const caught = times.at(-1)!;
    const out = buffer(caught + 1.9);
    turnOver(out, times, 124, rand);
    const amp = [0, 0, 0.1, 0.7, 0.28, 1, 0.5, 0.7, 0.75, 0.5, 1, 0];
    tone(out, caught - 0.03, 1.87, revs, amp, LABORS);
    const smoke = filter(noise(16384, rand), 'low', 300, 0.7);
    for (let k = 0; k < 5; k++)
      puff(out, smoke, caught + 0.12 * k, 0.02, 0.05, at([0, 1.2, 1, 0.3], k / 4), rand);
    return filter(out, 'low', 800, 0.6, false);
  },

  // "Hup!": two or three put their backs into it, nearly at once, and their breath goes with it.
  hup(rand, take) {
    const out = buffer(0.72);
    const crew = nth<readonly (readonly [pitch: number, mouth: number, late: number])[]>(
      [
        [
          [122, 1, 0.03],
          [148, 1.03, 0.07],
        ],
        [
          [116, 1, 0.03],
          [212, 1.16, 0.06],
          [138, 1.02, 0.11],
        ],
        [
          [156, 1.04, 0.03],
          [104, 0.98, 0.1],
        ],
      ],
      take,
    );
    const breath = filter(noise(8192, rand), 'band', 620, 0.8);
    for (const [pitch, mouth, late] of crew) {
      const who = { pitch, mouth, breath: 0.1, rasp: 0.22, legato: 1 };
      const long = between(rand, 0.3, 0.38);
      puff(out, breath, late - 0.025, 0.02, 0.025, 0.3, rand);
      replay(out, say(rand, long, who, tune('o1.12:0.7 u0.86')), late, between(rand, 0.7, 1));
      // And out again.
      puff(out, breath, late + long, 0.03, 0.045, 0.12, rand);
    }
    return filter(out, 'low', 1700, 0.6, false);
  },
} satisfies Record<string, Build>;
