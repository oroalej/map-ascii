import {
  between,
  buffer,
  echo,
  filter,
  mix,
  noise,
  nth,
  puff,
  radiate,
  SOUND_RATE,
  strike,
  swell,
  type Build,
  type Rand,
} from '../dsp';
import { BEAT, blow, brass } from '../parade';
import type { STREET_LOOPS, STREET_SHOTS } from './street';

/** The band walks slowly: how long a beat of its hymn is, s, and how much of a march's beat (`blow`). */
const PACE = 0.625,
  SLOW = PACE / BEAT;
const BARS = 4,
  LAP = BARS * 4 * PACE;
/** `[note, beats, …]` of a march's beats, from the hymn's own; note 0 is a rest. */
const slowly = (...bars: readonly (readonly number[])[]) =>
  bars.flat().map((value, i) => (i % 2 ? value * SLOW : value));

/**
 * The hymn, our own and not a tune that exists, in F like the one the devotees sing: two verses of
 * four bars, each with the second cornets, the tenor horn and the tuba under it.
 */
const HYMN = [
  {
    tune: slowly([69, 1.5, 67, 0.5, 65, 1, 72, 1], [74, 2, 70, 1, 72, 1], [70, 1.5, 69, 0.5, 67, 1, 64, 1], [65, 3.4, 0, 0.6]), // prettier-ignore
    second: slowly([65, 1.5, 64, 0.5, 60, 1, 69, 1], [70, 2, 65, 1, 69, 1], [67, 1.5, 65, 0.5, 64, 1, 60, 1], [60, 3.4, 0, 0.6]), // prettier-ignore
    tenor: slowly([57, 2, 60, 2], [58, 2, 62, 2], [58, 2, 55, 2], [57, 3.4, 0, 0.6]),
    tuba: slowly([41, 2, 45, 2], [46, 2, 41, 2], [48, 2, 43, 2], [41, 3, 0, 1]),
  },
  {
    tune: slowly([65, 1, 69, 1, 74, 1.5, 72, 0.5], [70, 2, 67, 1, 70, 1], [72, 1.5, 70, 0.5, 69, 0.5, 67, 0.5, 64, 1], [65, 3.4, 0, 0.6]), // prettier-ignore
    second: slowly([62, 1, 65, 1, 69, 1.5, 69, 0.5], [67, 2, 62, 1, 67, 1], [67, 1.5, 67, 0.5, 65, 0.5, 64, 0.5, 60, 1], [60, 3.4, 0, 0.6]), // prettier-ignore
    tenor: slowly([57, 2, 53, 2], [55, 2, 58, 2], [58, 2, 55, 2], [57, 3.4, 0, 0.6]),
    tuba: slowly([38, 2, 45, 2], [43, 2, 38, 2], [48, 2, 48, 2], [41, 3, 0, 1]),
  },
];

/** The partials of a bell over its prime: how high, how loud, and for how long they ring, s. */
const PARTIALS = [
  [0.5, 0.5, 2.4],
  [1, 0.8, 1.7],
  [1.19, 0.7, 1.2],
  [1.5, 0.3, 0.8],
  [2, 0.7, 0.7],
  [2.52, 0.24, 0.35],
  [3.01, 0.16, 0.22],
] as const;
/** Three bells that swing each at its own pace, tuned to the hymn: pitch, strokes a lap, loudness. */
const BELLS = [
  [349.2, 4, 1],
  [440, 5, 0.75],
  [523.3, 6, 0.6],
] as const;

export const STREET_LOOP_BUILDS: Record<keyof typeof STREET_LOOPS, Build> = {
  // A town's brass band that walks behind an image: cornets not quite together, a tenor horn and a
  // tuba under them, and a bass drum at each second step.
  bandHymn(rand, take) {
    const { tune, second, tenor, tuba } = nth(HYMN, take);
    const out = buffer(LAP);
    const cornet = brass([1, 0.45, 0.18, 0.07, 0.03], [1, 0.9, 0.6, 0.34, 0.2, 0.11, 0.06, 0.03]);
    const horn = brass([1, 0.36, 0.12, 0.04], [1, 0.75, 0.45, 0.26, 0.15, 0.08, 0.04]);
    const deep = brass([1, 0.5, 0.2, 0.08], [1, 0.9, 0.5, 0.3, 0.16, 0.08]);
    const softly = { rise: 0.05, hold: 0.95 };
    for (const [gain, off] of [
      [0.34, 0],
      [0.24, 0.09],
      [0.2, -0.11],
    ] as const)
      // prettier-ignore
      blow(out, cornet, tune, rand, { gain, off, late: 0.03 * rand(), ...softly });
    for (const off of [0.05, -0.07])
      blow(out, cornet, second, rand, { gain: 0.15, off, late: 0.03 * rand(), ...softly });
    blow(out, horn, tenor, rand, { gain: 0.24, off: -0.04, late: 0.015, rise: 0.06, hold: 0.96 });
    blow(out, deep, tuba, rand, { gain: 0.36, rise: 0.05, hold: 0.86 });
    const skin = filter(noise(8192, rand), 'low', 500);
    for (let beat = 0; beat < BARS * 4; beat += 2) {
      const time = beat * PACE + 0.01 * rand();
      const hard = beat % 4 ? 0.6 : 1;
      strike(out, time, 55, 0.16, 0.8 * hard);
      strike(out, time, 88, 0.09, 0.5 * hard);
      strike(out, time, 150, 0.04, 0.3 * hard);
      puff(out, skin, time, 0.002, 0.016, 1.1 * hard, rand);
    }
    const wind = swell(out.length, 2, rand);
    for (let i = 0; i < out.length; i++) out[i]! *= 0.88 + 0.12 * wind[i]!;
    echo(out, [[0.041, 0.16], [0.083, 0.13], [0.137, 0.1], [0.211, 0.08], [0.307, 0.05]], 1500); // prettier-ignore
    return radiate(out, 3800, 45);
  },

  // The bells of a church rung for those who are about to come in.
  peal(rand) {
    const out = buffer(6);
    const clapper = filter(noise(8192, rand), 'band', 900, 0.8);
    for (const [pitch, strokes, loud] of BELLS)
      for (let k = 0; k < strokes; k++) {
        const time = ((k + 0.12 * (rand() - 0.5) + pitch / 900) / strokes) * 6;
        const hard = loud * between(rand, 0.75, 1);
        for (const [ratio, gain, rings] of PARTIALS)
          strike(out, time, pitch * ratio, Math.min(0.72, rings * 0.3), 0.3 * gain * hard);
        puff(out, clapper, time, 0.002, 0.008, 0.5 * hard, rand);
      }
    echo(out, [[0.067, 0.2], [0.139, 0.16], [0.263, 0.12], [0.41, 0.08]], 1600); // prettier-ignore
    return filter(out, 'low', 3200);
  },
};

/** One cloth waved over a head: a soft clap of air at each turn of the wrist. */
function wave(out: Float32Array, cloth: Float32Array, from: number, to: number, rand: Rand) {
  const every = between(rand, 0.13, 0.19);
  const gain = between(rand, 0.3, 1);
  for (let time = from; time < to; time += every * between(rand, 0.9, 1.1))
    puff(out, cloth, time, 0.018, 0.024, gain * between(rand, 0.5, 1), rand);
}

export const STREET_SHOT_BUILDS: Record<keyof typeof STREET_SHOTS, Build> = {
  // Hundreds of handkerchiefs go up and down again, no two of them together.
  kerchiefs(rand) {
    const out = buffer(2.2);
    const cloths = [430, 560, 720].map((pitch) => filter(noise(16384, rand), 'band', pitch, 0.9));
    for (let k = 0; k < 26; k++) {
      const from = 0.02 + 0.5 * rand();
      wave(out, nth(cloths, k), from, Math.min(1.75, from + between(rand, 0.7, 1.3)), rand);
    }
    for (let i = 0; i < out.length; i++) {
      const t = i / out.length;
      out[i]! *= Math.min(1, t * 6) * Math.min(1, (1 - t) * 4) ** 1.5;
    }
    return filter(out, 'low', 1500, 0.7, false);
  },

  // A handful of petals let go, and the patter as they come down.
  petals(rand) {
    const out = buffer(1.9);
    const breath = filter(noise(8192, rand), 'band', 520, 0.7);
    const leaf = filter(noise(8192, rand), 'band', 1350, 1.1);
    puff(out, breath, 0.02, 0.09, 0.09, 0.8, rand);
    const fall = buffer(1.9);
    for (let k = 0; k < 34; k++)
      puff(fall, leaf, 0.3 + 1.2 * rand() ** 0.8, 0.004, between(rand, 0.006, 0.014), between(rand, 0.15, 0.6), rand); // prettier-ignore
    mix(out, fall, 0.8);
    const last = out.length - Math.round(0.15 * SOUND_RATE);
    for (let i = last; i < out.length; i++) out[i]! *= (out.length - i) / (out.length - last);
    return out;
  },
};
