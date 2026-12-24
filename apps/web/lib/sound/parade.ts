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
  type Rand,
  SOUND_RATE,
  STEP,
  strike,
  swell,
} from './dsp';

/** Beats a minute for the band and for the boots behind it: quick time, one step a beat. */
export const MARCH_TEMPO = 120;
export const BEAT = 60 / MARCH_TEMPO;

/** One cycle of a brass instrument: played softly, and what blowing harder adds to it. */
interface Brass {
  soft: Float32Array;
  edge: Float32Array;
}

/** The levels of a horn's harmonics, soft and loud, as cycles to look up. */
export function brass(soft: readonly number[], loud: readonly number[]): Brass {
  const horn = { soft: new Float32Array(1025), edge: new Float32Array(1025) };
  loud.forEach((gain, h) => {
    const low = soft[h] ?? 0;
    for (let i = 0; i <= 1024; i++) {
      const v = Math.sin((2 * Math.PI * (h + 1) * i) / 1024);
      horn.soft[i]! += low * v;
      horn.edge[i]! += (gain - low) * v;
    }
  });
  return horn;
}

/** How one player blows. Times in seconds, pitches in semitones. */
interface Player {
  gain: number;
  /** Behind the beat. */
  late?: number;
  /** Out of tune with the rest. */
  off?: number;
  /** How long the note takes to speak. */
  rise?: number;
  /** The share of its written length for which a note sounds. */
  hold?: number;
}

/**
 * Adds a line `[note, beats, …]` (note 0 is a rest). The tongue starts each note a little flat and
 * too hard, it settles, and the louder it is at any moment the brighter it is.
 */
export function blow(
  out: Float32Array,
  { soft, edge }: Brass,
  line: readonly number[],
  rand: Rand,
  { gain, late = 0, off = 0, rise = 0.022, hold = 0.88 }: Player,
): void {
  const n = out.length;
  let beats = 0;
  for (let k = 0; k < line.length; k += 2) {
    const time = beats * BEAT + late + 0.008 * rand();
    beats += line[k + 1]!;
    if (line[k] === 0) continue;
    const steps = Math.round((line[k + 1]! * BEAT * hold * SOUND_RATE) / STEP);
    const f = hertz(line[k]! + off + 0.08 * (rand() - 0.5));
    const force = between(rand, 0.9, 1);
    let j = Math.floor(time * SOUND_RATE) % n;
    let p = 1024 * rand();
    let level = 0;
    let waver = 0;
    for (let s = 1; s <= steps; s++) {
      const t = (s * STEP) / SOUND_RATE;
      const left = ((steps - s) * STEP) / SOUND_RATE;
      waver += 0.004 * (rand() - 0.5) - 0.03 * waver;
      const step = (f / SOUND_RATE) * 1024 * (1 + waver - 0.022 * Math.exp(-t / 0.014));
      const goal =
        force *
        Math.min(1, t / rise) *
        Math.min(1, left / 0.04) *
        (0.74 + 0.26 * Math.exp(-t / 0.08) + 6 * waver);
      const slope = (goal - level) / STEP;
      for (let i = STEP; i > 0; i--) {
        const q = p | 0;
        const u = p - q;
        const dark = soft[q]! + (soft[q + 1]! - soft[q]!) * u;
        const bright = edge[q]! + (edge[q + 1]! - edge[q]!) * u;
        out[j]! += (dark + bright * level) * level * gain;
        level += slope;
        p += step;
        if (p >= 1024) p -= 1024;
        if (++j === n) j = 0;
      }
    }
  }
}

/**
 * The band's march, our own and not a tune that exists: eight bars in B flat, then a broader eight
 * in E flat that end on the way to either. `[note, beats, …]`.
 */
const MARCH = [
  [
    [70, 0.75, 72, 0.25, 74, 0.5, 79, 0.5],
    [77, 0.5, 76, 0.25, 77, 0.25, 74, 1],
    [75, 0.5, 79, 0.25, 77, 0.25, 75, 0.5, 72, 0.5],
    [69, 0.5, 72, 0.5, 77, 1],
    [70, 0.75, 72, 0.25, 74, 0.5, 82, 0.5],
    [79, 1, 75, 0.5, 79, 0.5],
    [77, 0.25, 75, 0.25, 74, 0.25, 72, 0.25, 69, 0.5, 72, 0.5],
    [70, 1, 0, 0.5, 65, 0.25, 69, 0.25],
  ].flat(),
  [
    [70, 1.5, 75, 0.5],
    [74, 0.5, 75, 0.5, 79, 1],
    [77, 1, 75, 0.5, 72, 0.5],
    [74, 0.75, 72, 0.25, 70, 1],
    [72, 1.5, 75, 0.5],
    [79, 1, 75, 0.5, 70, 0.5],
    [77, 0.5, 75, 0.25, 77, 0.25, 72, 0.5, 69, 0.5],
    [70, 1, 0, 0.5, 65, 0.25, 69, 0.25],
  ].flat(),
];
/** The second cornets under it. */
const SECONDS = [
  [
    [65, 0.75, 69, 0.25, 70, 0.5, 74, 0.5],
    [74, 0.5, 73, 0.25, 74, 0.25, 70, 1],
    [72, 0.5, 75, 0.25, 74, 0.25, 72, 0.5, 67, 0.5],
    [63, 0.5, 69, 0.5, 72, 1],
    [65, 0.75, 69, 0.25, 70, 0.5, 74, 0.5],
    [75, 1, 70, 0.5, 75, 0.5],
    [74, 0.25, 72, 0.25, 70, 0.25, 69, 0.25, 63, 0.5, 69, 0.5],
    [62, 1, 0, 0.5, 60, 0.25, 63, 0.25],
  ].flat(),
  [
    [67, 1.5, 70, 0.5],
    [70, 0.5, 70, 0.5, 75, 1],
    [72, 1, 72, 0.5, 68, 0.5],
    [70, 0.75, 68, 0.25, 65, 1],
    [68, 1.5, 72, 0.5],
    [75, 1, 70, 0.5, 67, 0.5],
    [72, 0.5, 69, 0.25, 72, 0.25, 69, 0.5, 63, 0.5],
    [62, 1, 0, 0.5, 60, 0.25, 63, 0.25],
  ].flat(),
];
/** The euphonium's slow line in the middle. */
const TENOR = [
  [
    [58, 1, 62, 1],
    [65, 1.5, 62, 0.5],
    [63, 1, 60, 1],
    [57, 1.5, 60, 0.5],
    [62, 1.5, 65, 0.5],
    [63, 1, 58, 1],
    [57, 1, 63, 1],
    [62, 1.5, 0, 0.5],
  ].flat(),
  [
    [63, 1, 58, 1],
    [55, 1, 58, 0.5, 63, 0.5],
    [60, 1.5, 56, 0.5],
    [58, 1, 62, 0.5, 65, 0.5],
    [63, 1.5, 60, 0.5],
    [58, 1, 63, 1],
    [57, 1, 60, 1],
    [62, 1.5, 0, 0.5],
  ].flat(),
];
/** A bar each: the tuba's "oom" on the two beats, then the horns' chord for the "pah" after both. */
const CHORDS: readonly (readonly (readonly [number, number, number, number, number])[])[] = [
  [
    [46, 41, 58, 62, 65],
    [46, 43, 58, 62, 65],
    [48, 43, 60, 63, 67],
    [41, 48, 57, 60, 63],
    [46, 41, 58, 62, 65],
    [51, 46, 58, 63, 67],
    [41, 48, 57, 60, 63],
    [46, 41, 58, 62, 65],
  ],
  [
    [51, 46, 58, 63, 67],
    [51, 46, 58, 63, 67],
    [41, 48, 56, 60, 65],
    [46, 41, 56, 62, 65],
    [44, 51, 56, 60, 63],
    [51, 46, 58, 63, 67],
    [41, 48, 57, 60, 63],
    [46, 41, 58, 62, 65],
  ],
];

/** Eight bars of street beat, in sixteenths: X accent, x tap, r roll. */
const SNARES = [
  'x.X.x.Xxx.X.xxXxx.X.x.Xxx.X.rrrrX.X.x.Xxx.X.xxXxx.X.x.XxX...rrrr',
  'X..xX.x.X..xX.x.X.xxX.x.X.X.rrrrX..xX.x.X..xX.x.X.xXxxX.X...rrrr',
];
const BASS_DRUM = 'X...x...X...x...X...x...X...x...X...x...X...x...X...x...X...X...';
const CYMBALS = [
  'X.......x...x...x...x...x.......X.......x...x...x...x...X.......',
  'X...............x.......x...x...X...............x...x...X.......',
];

/** Calls `play` with each hit of a pattern: its time in seconds, its mark and its sixteenth. */
export function each(pattern: string, play: (time: number, mark: string, i: number) => void): void {
  for (let i = 0; i < pattern.length; i++)
    if (pattern[i] !== '.') play((i * BEAT) / 4, pattern[i]!, i);
}

/** Three snare drums struck together, never quite at once. */
export function snare(accent: number, wires: Float32Array, rand: Rand): Float32Array {
  const hit = buffer(0.3);
  for (let player = 0; player < 3; player++) {
    const late = player * 0.004 * between(rand, 0.4, 1.4);
    const tune = between(rand, 0.94, 1.06);
    strike(hit, late, 195 * tune, 0.028, 0.6 * accent, false);
    strike(hit, late, 330 * tune, 0.018, 0.45 * accent, false);
    strike(hit, late, 870 * tune, 0.005, 0.4 * accent, false);
    puff(hit, wires, late, 0.0008, 0.016 + 0.02 * accent, 0.7, rand);
  }
  return hit;
}

/** The sounds of a parade in the street. */
export const PARADE_LOOPS = {
  // A brass band on the march: three cornets on the tune that do not quite agree on its pitch, two
  // more under them, a euphonium through the middle, tuba and horns going oom-pah, and behind them
  // bass drum, snares and cymbals. House fronts send a blurred copy back; the air takes the top.
  march(rand, take) {
    const tune = nth(MARCH, take);
    const chords = nth(CHORDS, take);
    const out = buffer(chords.length * 2 * BEAT);
    const n = out.length;
    const cornet = brass(
      [1, 0.5, 0.22, 0.1, 0.04],
      [1, 1, 0.8, 0.52, 0.32, 0.2, 0.12, 0.07, 0.04, 0.02],
    );
    const horn = brass([1, 0.4, 0.15, 0.05], [1, 0.85, 0.6, 0.4, 0.26, 0.17, 0.1, 0.06, 0.03]);
    const tuba = brass([1, 0.5, 0.2, 0.08], [1, 0.95, 0.62, 0.4, 0.24, 0.14, 0.08, 0.04]);

    for (const [gain, off] of [
      [0.4, 0],
      [0.22, 0.1],
      [0.19, -0.12],
    ] as const)
      blow(out, cornet, tune, rand, { gain, off, late: 0.014 * rand() });
    for (const off of [0.05, -0.08])
      blow(out, cornet, nth(SECONDS, take), rand, { gain: 0.1, off, late: 0.018 * rand() });
    blow(out, horn, nth(TENOR, take), rand, {
      gain: 0.17,
      off: -0.04,
      late: 0.01,
      rise: 0.035,
      hold: 0.94,
    });

    const oom = chords.flatMap(([first, second]) => [first, 1, second, 1]);
    blow(out, tuba, oom, rand, { gain: 0.34, rise: 0.03, hold: 0.62 });
    // A second tuba an octave down, for those with speakers that reach it.
    const deep = oom.map((v, i) => (i % 2 === 0 ? v - 12 : v));
    blow(out, tuba, deep, rand, { gain: 0.16, off: 0.05, late: 0.006, rise: 0.035, hold: 0.6 });
    for (const k of [2, 3, 4] as const) {
      const pah = chords.flatMap((bar) => [0, 0.5, bar[k], 0.5, 0, 0.5, bar[k], 0.5]);
      blow(out, horn, pah, rand, { gain: 0.13, off: 0.1 * (rand() - 0.5), rise: 0.016, hold: 0.6 });
    }

    const wires = filter(filter(noise(16384, rand), 'high', 1400), 'low', 5200);
    const accents = [snare(1, wires, rand), snare(1, wires, rand)];
    const taps = [0.42, 0.5, 0.38, 0.46, 0.44].map((accent) => snare(accent, wires, rand));
    const tap = (time: number, gain: number) =>
      mix(
        out,
        taps[Math.floor(rand() * taps.length)]!,
        gain * between(rand, 0.85, 1.1),
        (time + 0.005 * rand()) * SOUND_RATE,
      );
    each(nth(SNARES, take), (time, mark, i) => {
      if (mark === 'X') mix(out, accents[(i >> 2) % 2]!, 1.1, (time + 0.004 * rand()) * SOUND_RATE);
      else if (mark === 'x') tap(time, 0.6);
      // A roll: each stick bounces, and the strokes swell toward the beat.
      else for (let k = 0; k < 3; k++) tap(time + (k * BEAT) / 12, 0.3 + 0.12 * (i % 4));
    });
    const skin = filter(noise(8192, rand), 'low', 600);
    each(BASS_DRUM, (time, mark) => {
      const g = mark === 'X' ? 1.05 : 0.8;
      strike(out, time, 58, 0.1, 0.7 * g);
      strike(out, time, 97, 0.07, 0.6 * g);
      strike(out, time, 168, 0.035, 0.45 * g);
      puff(out, skin, time, 0.0015, 0.012, 1.5 * g, rand);
    });
    const plates = filter(filter(noise(32768, rand), 'high', 2600, 0.6), 'low', 6500);
    each(nth(CYMBALS, take), (time, mark) => {
      const crash = mark === 'X';
      puff(out, plates, time, 0.003, crash ? 0.32 : 0.07, crash ? 0.55 : 0.36, rand);
      for (let k = 0; k < 7; k++)
        strike(
          out,
          time,
          between(rand, 700, 5200),
          crash ? between(rand, 0.1, 0.3) : 0.04,
          crash ? 0.035 : 0.02,
        );
    });

    // The wind takes some of it away and brings it back.
    const wind = swell(n, 3, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.86 + 0.14 * wind[i]!;
    echo(
      out,
      [
        [0.031, 0.16],
        [0.047, 0.14],
        [0.079, 0.13],
        [0.113, 0.11],
        [0.167, 0.09],
        [0.241, 0.06],
      ],
      1700,
    );
    return radiate(out, 5500, 50);
  },

  // A block of men in uniform marching in step on asphalt: every beat some forty heels land within
  // a few hundredths of a second, the soles roll down after them, and buckles and slings jingle.
  // The left foot, on the drum, comes down harder.
  marching(rand) {
    const paces = 12;
    const out = buffer(paces * BEAT);
    const n = out.length;
    const heel = filter(noise(8192, rand), 'band', 420, 0.8);
    const sole = filter(noise(8192, rand), 'band', 1050, 0.6);
    const grit = filter(filter(noise(16384, rand), 'high', 1700), 'low', 5000);
    const cloth = filter(noise(16384, rand), 'band', 1500, 0.5);
    for (let pace = 0; pace < paces; pace++) {
      const beat = pace * BEAT;
      const left = pace % 2 === 0;
      const weight = left ? 1 : 0.66;
      for (let man = 0; man < 40; man++) {
        // The ranks nearest the street are the loudest; the far ones are heard a little later.
        const rank = (man % 10) / 10;
        const near = weight * (1 - 0.72 * rank) * between(rand, 0.6, 1);
        const time = beat + 0.022 * (rand() + rand()) + 0.03 * rank;
        const size = between(rand, 0.88, 1.12) * (left ? 0.94 : 1.05);
        strike(out, time, 135 * size, 0.014, 0.16 * near);
        puff(out, heel, time, 0.003, 0.014, 0.9 * near, rand);
        puff(out, sole, time, 0.001, 0.008, 0.6 * near, rand);
        const roll = time + between(rand, 0.05, 0.09);
        puff(out, sole, roll, 0.005, 0.014, 0.22 * near, rand);
        if (man % 2) puff(out, grit, roll, 0.006, 0.02, 0.12 * near, rand);
      }
      // Sleeves and trouser legs swing past each other between the steps.
      puff(out, cloth, beat + 0.17, 0.11, 0.06, 0.09, rand);
      for (let k = 0; k < 9; k++) {
        const time = beat + 0.02 + 0.2 * rand() ** 1.5;
        const f = between(rand, 2700, 5600);
        const g = 0.045 * weight * between(rand, 0.3, 1);
        strike(out, time, f, between(rand, 0.015, 0.05), g);
        strike(out, time, f * 1.43, 0.012, 0.5 * g);
      }
    }
    const pass = swell(n, 2, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.85 + 0.15 * pass[i]!;
    echo(
      out,
      [
        [0.041, 0.16],
        [0.089, 0.12],
        [0.139, 0.08],
        [0.223, 0.05],
        [0.317, 0.03],
      ],
      1300,
    );
    return radiate(out, 5000, 100);
  },
} satisfies Record<string, Build>;
