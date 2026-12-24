import {
  between,
  buffer,
  type Build,
  echo,
  filter,
  hertz,
  mix,
  noise,
  nth,
  puff,
  radiate,
  SOUND_RATE,
  strike,
  tone,
  voice,
} from '../dsp';
import { cycle, pipe } from '../music';
import { MARCH_TEMPO, snare } from '../parade';
import type { FIESTA_LOOPS, FIESTA_SHOTS } from './fiesta';

const BEAT = 60 / MARCH_TEMPO;

/** The corps' two tunes, our own: a polka in F, and a broader one in B flat. `[note, beats, …]`. */
const POLKA = [
  [
    [77, 0.25, 76, 0.25, 77, 0.25, 81, 0.25, 84, 0.5, 81, 0.5],
    [82, 0.25, 81, 0.25, 79, 0.25, 77, 0.25, 76, 0.5, 79, 0.5],
    [76, 0.25, 77, 0.25, 79, 0.25, 82, 0.25, 84, 0.5, 82, 0.5],
    [81, 0.25, 79, 0.25, 77, 0.25, 76, 0.25, 77, 1],
    [74, 0.25, 76, 0.25, 77, 0.25, 79, 0.25, 81, 0.5, 77, 0.5],
    [79, 0.25, 81, 0.25, 82, 0.25, 79, 0.25, 77, 0.5, 74, 0.5],
    [72, 0.5, 81, 0.5, 79, 0.25, 82, 0.25, 79, 0.25, 76, 0.25],
    [77, 0.5, 84, 0.5, 77, 0.5, 0, 0.5],
  ].flat(),
  [
    [74, 0.75, 77, 0.25, 82, 1],
    [81, 0.25, 82, 0.25, 84, 0.25, 82, 0.25, 77, 1],
    [75, 0.75, 77, 0.25, 81, 1],
    [79, 0.25, 81, 0.25, 82, 0.25, 81, 0.25, 77, 1],
    [74, 0.75, 77, 0.25, 82, 0.5, 86, 0.5],
    [87, 0.5, 86, 0.25, 84, 0.25, 82, 0.5, 79, 0.5],
    [77, 0.25, 79, 0.25, 81, 0.25, 82, 0.25, 84, 0.5, 81, 0.5],
    [82, 1, 0, 0.5, 72, 0.5],
  ].flat(),
];
/** A bar each: the bass on both beats, and the chord after them. */
const POLKA_BARS: readonly (readonly (readonly [number, number, number, number, number])[])[] = [
  [
    [41, 48, 57, 60, 65],
    [48, 43, 58, 60, 64],
    [48, 43, 58, 60, 64],
    [41, 48, 57, 60, 65],
    [50, 45, 57, 62, 65],
    [46, 41, 58, 62, 65],
    [48, 43, 58, 60, 64],
    [41, 48, 57, 60, 65],
  ],
  [
    [46, 41, 58, 62, 65],
    [46, 41, 58, 62, 65],
    [41, 48, 57, 60, 63],
    [41, 48, 57, 60, 63],
    [46, 41, 58, 62, 65],
    [51, 46, 58, 63, 67],
    [41, 48, 57, 60, 63],
    [46, 41, 58, 62, 65],
  ],
];

/** The dancers' drums, four bars of sixteenths: the deep ones, the middle ones, and sticks on the rim. */
const DEEP = 'X...x...X.x.x...X...x...X.x.x.x.X...x...X.x.x...X.x.x.x.X...X...',
  MIDDLE = '..x.X.x...x.X.xx..x.X.x...x.X.x...x.X.x...x.X.xx..x.X.x.x.xxX.x.',
  RIM = 'x.xxx.xxx.xxx.xxx.xxx.xxx.xxx.xxx.xxx.xxx.xxx.xxx.xxx.xxx.xxx.x.';

/** What the stage of an evening plays, our own: four bars of a slow song, once by itself and once higher. */
const SONG = [
  [76, 1, 79, 0.5, 81, 0.5, 79, 2, 74, 1, 76, 0.5, 79, 0.5, 74, 2, 72, 1, 74, 0.5, 76, 0.5, 81, 1.5, 79, 0.5, 77, 1, 76, 1, 74, 2], // prettier-ignore
  [84, 1.5, 83, 0.5, 79, 2, 81, 1, 79, 0.5, 76, 0.5, 74, 2, 76, 0.5, 79, 0.5, 81, 1, 84, 1.5, 81, 0.5, 79, 1, 81, 0.5, 79, 0.5, 74, 2], // prettier-ignore
];
const SONG_CHORDS = [
  [48, 60, 64, 67, 71],
  [43, 59, 62, 67, 74],
  [45, 60, 64, 69, 72],
  [41, 60, 65, 69, 72],
] as const;
/** So many beats a minute. */
const SLOW = 112;

/** Reflections from the houses round a square. */
const SQUARE = [
  [0.043, 0.16],
  [0.071, 0.14],
  [0.127, 0.11],
  [0.193, 0.08],
] as const;

export const FIESTA_LOOP_BUILDS: Record<keyof typeof FIESTA_LOOPS, Build> = {
  // Eight xylophones on the tune, not quite together, low bars under them, snares and one big drum.
  corps(rand, take) {
    const tune = nth(POLKA, take);
    const bars = nth(POLKA_BARS, take);
    const out = buffer(bars.length * 2 * BEAT);
    /** A bar of wood or metal: its tone, and two others far above that are gone at once. */
    const bar = (time: number, note: number, gain: number) => {
      const f = hertz(note);
      strike(out, time, f, 0.16, gain);
      strike(out, time, f * 3.93, 0.035, 0.28 * gain);
      strike(out, time, f * 9.2, 0.008, 0.1 * gain);
    };
    for (let player = 0; player < 4; player++) {
      let time = 0.014 * rand();
      for (let i = 0; i < tune.length; i += 2) {
        const held = tune[i + 1]! * BEAT;
        // Long notes are struck again and again.
        const again = held > 0.7 * BEAT ? 0.125 * BEAT : held;
        for (let at = 0; tune[i] && at < held * 0.95; at += again)
          bar(time + at + 0.008 * rand(), tune[i]!, 0.16 * between(rand, 0.8, 1.1) * (at ? 0.6 : 1)); // prettier-ignore
        time += held;
      }
    }
    bars.forEach(([low, high, ...chord], k) => {
      const start = 2 * k * BEAT;
      bar(start, low + 12, 0.4);
      bar(start + BEAT, high + 12, 0.34);
      for (const after of [0.5, 1.5])
        for (const note of chord) bar(start + after * BEAT, note, 0.13);
    });
    const wires = filter(filter(noise(16384, rand), 'high', 1200), 'low', 4200);
    const [loud, soft] = [snare(0.8, wires, rand), snare(0.4, wires, rand)];
    const skin = filter(noise(8192, rand), 'low', 500);
    for (let half = 0; half < bars.length * 4; half++) {
      const time = (half * BEAT) / 2;
      mix(out, half & 1 ? loud : soft, 0.4 * between(rand, 0.85, 1.1), time * SOUND_RATE);
      if (half % 4 === 3) mix(out, soft, 0.34, (time + BEAT / 4) * SOUND_RATE);
      if (half & 1) continue;
      strike(out, time, 66, 0.09, 0.6);
      strike(out, time, 112, 0.05, 0.4);
      puff(out, skin, time, 0.002, 0.012, 0.9, rand);
    }
    return radiate(echo(out, SQUARE, 1700), 4600, 60);
  },

  // Drums of three sizes under many hands for those who dance in the street.
  tambol(rand) {
    const step = 60 / 126 / 4;
    const out = buffer(DEEP.length * step);
    const skin = filter(noise(8192, rand), 'low', 700);
    const wood = filter(noise(8192, rand), 'band', 1500, 1);
    const hits = (pattern: string, play: (time: number, loud: number) => void) => {
      for (let i = 0; i < pattern.length; i++)
        if (pattern[i] !== '.') play(i * step + 0.004 * rand(), pattern[i] === 'X' ? 1 : 0.62);
    };
    hits(DEEP, (time, loud) => {
      strike(out, time, 74, 0.16, 0.8 * loud);
      strike(out, time, 121, 0.09, 0.5 * loud);
      puff(out, skin, time, 0.002, 0.014, 1.2 * loud, rand);
    });
    hits(MIDDLE, (time, loud) => {
      const size = between(rand, 0.97, 1.03);
      strike(out, time, 176 * size, 0.09, 0.5 * loud);
      strike(out, time, 281 * size, 0.05, 0.34 * loud);
      puff(out, skin, time, 0.001, 0.008, 0.6 * loud, rand);
    });
    hits(RIM, (time, loud) => {
      strike(out, time, 830 * between(rand, 0.98, 1.02), 0.016, 0.12 * loud);
      puff(out, wood, time, 0.0008, 0.006, 0.2 * loud, rand);
    });
    return radiate(echo(out, SQUARE, 1300), 3800, 45);
  },

  // A band on a stage from over the heads of everybody: the air between blurs all of it.
  eveningShow(rand, take) {
    const beat = 60 / SLOW;
    const tune = nth(SONG, take);
    const out = buffer(SONG_CHORDS.length * 4 * beat);
    const lead = cycle([1, 0.34, 0.2, 0.07, 0.04]);
    const pad = cycle([1, 0.16, 0.08]);
    const bass = cycle([1, 0.45, 0.14, 0.05]);
    let time = 0;
    for (let i = 0; i < tune.length; i += 2) {
      const held = tune[i + 1]! * beat;
      for (const off of [1.002, 0.998])
        pipe(out, lead, time, held * 0.94, hertz(tune[i]!) * off, 0.2);
      time += held;
    }
    const skin = filter(noise(8192, rand), 'low', 500);
    const brush = filter(filter(noise(16384, rand), 'high', 900), 'low', 3000);
    SONG_CHORDS.forEach(([root, ...chord], bar) => {
      const start = bar * 4 * beat;
      for (const note of chord) pipe(out, pad, start, 4 * beat * 0.99, hertz(note), 0.06);
      // A guitar goes up and down the chord.
      for (let k = 0; k < 8; k++) {
        const f = hertz([chord[0], chord[1], chord[2], chord[3]][[0, 1, 2, 3, 2, 1, 2, 1][k]!]!);
        const at = start + (k * beat) / 2 + 0.006 * rand();
        for (const [ratio, gain] of [
          [1, 0.2],
          [2, 0.09],
          [3, 0.04],
        ] as const)
          strike(out, at, f * ratio, 0.34 / ratio, gain);
      }
      for (const [at, held] of [
        [0, 1.4],
        [1.5, 0.45],
        [2, 1.8],
      ] as const)
        pipe(out, bass, start + at * beat, held * beat, hertz(root), 0.3);
      for (const kick of [0, 1.5, 2]) {
        strike(out, start + kick * beat, 58, 0.09, 0.6);
        puff(out, skin, start + kick * beat, 0.002, 0.012, 0.8, rand);
      }
      for (const snap of [1, 3]) {
        puff(out, brush, start + snap * beat, 0.002, 0.05, 0.4, rand);
        strike(out, start + snap * beat, 190, 0.05, 0.3);
      }
    });
    return radiate(echo(out, SQUARE, 1500), 2800, 45);
  },
};

export const FIESTA_SHOT_BUILDS: Record<keyof typeof FIESTA_SHOTS, Build> = {
  // The corps answers: up all the bars at once, the top one trembles, over a roll of the drums.
  fanfare(rand) {
    const out = buffer(2.4);
    const bar = (time: number, note: number, gain: number) => {
      const f = hertz(note);
      strike(out, time, f, 0.18, gain, false);
      strike(out, time, f * 3.93, 0.035, 0.26 * gain, false);
    };
    [65, 67, 69, 70, 72, 74, 76, 77, 79, 81, 82, 84].forEach((note, i) =>
      bar(0.04 + i * 0.045, note, 0.26 + 0.012 * i),
    );
    for (let i = 0; i < 14; i++)
      for (const note of [77, 81, 84, 89])
        bar(0.62 + i * 0.075 + 0.006 * rand(), note, 0.2 * (1 - i / 18));
    const wires = filter(filter(noise(16384, rand), 'high', 1200), 'low', 4200);
    const tap = snare(0.4, wires, rand);
    for (let i = 0; i < 26; i++) mix(out, tap, 0.05 + 0.009 * i, (0.1 + i * 0.055) * SOUND_RATE);
    return closed(radiate(echo(out, SQUARE, 1700, false), 4800, 80), 0.3);
  },

  // Two or three on a ride, who cry out for joy as it drops: soft, and not at the same time.
  squeal(rand, take) {
    const out = buffer(1.7);
    const many = 2 + (take % 2);
    for (let k = 0; k < many; k++) {
      const high = between(rand, 560, 760);
      const time = 0.05 + k * between(rand, 0.09, 0.2);
      voice(out, time, between(rand, 0.8, 1.15), rand, {
        pitch: [0, high * 0.7, 0.25, high * 1.18, 0.6, high * 1.08, 1, high * 0.62],
        amp: [0, 0, 0.12, 0.7 - 0.15 * k, 0.6, 0.5 - 0.1 * k, 1, 0],
        formants: [
          [between(rand, 820, 960), 3, 1],
          [between(rand, 1500, 1900), 4, 0.5],
          [3000, 5, 0.12],
        ],
        breath: 0.03,
        rasp: 0.12,
      });
    }
    return closed(filter(echo(out, SQUARE, 1800, false), 'low', 3400, 0.7, false), 0.2);
  },

  // A booth's three bells one above the other, and the balloons that rub against each other.
  prize(rand) {
    const out = buffer(1.6);
    [79, 83, 86, 91].forEach((note, i) => {
      const f = hertz(note);
      strike(out, 0.02 + i * 0.1, f, 0.3, 0.5, false);
      strike(out, 0.02 + i * 0.1, f * 2.76, 0.07, 0.14, false);
    });
    for (let i = 0; i < 4; i++) {
      const [time, f] = [0.5 + i * between(rand, 0.1, 0.14), between(rand, 420, 620)];
      tone(out, time, 0.07, [0, f, 1, f * 1.5], [0, 0, 0.3, 0.09, 1, 0], [1, 0.4, 0.2]);
    }
    return closed(out, 0.3);
  },

  // Rows of small flags in a gust: each slaps once and again, faster and then slower.
  flutter(rand) {
    const out = buffer(2.1);
    const cloth = filter(noise(16384, rand), 'band', 620, 0.8);
    const paper = filter(noise(16384, rand), 'band', 1700, 0.9);
    for (let time = 0.04, i = 0; time < 1.7; i++) {
      const blows = Math.sin((Math.PI * Math.min(1, time + 0.1)) / 1.85);
      const loud = blows * between(rand, 0.5, 1);
      puff(out, cloth, time, 0.004, 0.022, 0.9 * loud, rand);
      if (i % 2) puff(out, paper, time + 0.008, 0.002, 0.009, 0.4 * loud, rand);
      time += between(rand, 0.034, 0.06) * (1.7 - blows);
    }
    return closed(out, 0.3);
  },
};

/** Fades its last `seconds` to nothing. */
function closed(x: Float32Array, seconds: number) {
  const n = Math.round(seconds * SOUND_RATE);
  for (let i = 0; i < n; i++) x[x.length - 1 - i]! *= (i / n) ** 1.5;
  return x;
}
