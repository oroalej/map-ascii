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
  type Rand,
  resonate,
  SOUND_RATE,
  STEP,
  strike,
  tone,
} from './dsp';
import { MARCH_TEMPO } from './parade';

/** One cycle of a pipe with these harmonics, looked up instead of summed again for every sample. */
export function cycle(harmonics: readonly number[]): Float32Array {
  const table = new Float32Array(1025);
  for (let i = 0; i <= 1024; i++)
    harmonics.forEach((g, h) => (table[i]! += g * Math.sin((2 * Math.PI * (h + 1) * i) / 1024)));
  return table;
}

/** Adds an organ pipe: it speaks within 15 ms, holds, and stops as quickly. */
export function pipe(
  out: Float32Array,
  wave: Float32Array,
  time: number,
  seconds: number,
  f: number,
  gain: number,
): void {
  const n = out.length;
  const length = Math.floor(seconds * SOUND_RATE);
  const edge = 0.015 * SOUND_RATE;
  const step = (f / SOUND_RATE) * 1024;
  let p = 0;
  for (let i = 0, j = Math.floor(time * SOUND_RATE) % n; i < length; i++) {
    const k = p | 0;
    const v = wave[k]! + (wave[k + 1]! - wave[k]!) * (p - k);
    out[j]! += v * gain * Math.min(1, i / edge, (length - i) / edge);
    p += step;
    if (p >= 1024) p -= 1024;
    if (++j === n) j = 0;
  }
}

/** How one person sings. Pitches are in semitones, times in seconds. */
interface Singer {
  /** Behind the beat. */
  late: number;
  /** Lower than written. */
  down: number;
  /** How far each note may miss, either way. */
  miss: number;
  /** Depth of the vibrato that sets in on a held note. */
  shake: number;
  /** Where a phrase starts, below its note, before sliding up into it. */
  scoop: number;
  /** How likely a breath is between two notes. */
  breath: number;
}

/** Adds a sung line `[note, beats, …]` (note 0 is a rest): the bare throat, without the mouth. */
export function sing(
  out: Float32Array,
  throat: Float32Array,
  line: readonly number[],
  beat: number,
  gain: number,
  rand: Rand,
  { late, down, miss, shake, scoop, breath }: Singer,
): void {
  const n = out.length;
  const rate = SOUND_RATE / STEP;
  const wobble = (2 * Math.PI * between(rand, 5, 6.2)) / rate;
  let j = Math.floor(late * SOUND_RATE) % n;
  let p = 1024 * rand();
  let pitch = 0;
  let level = 0;
  let shaking = 0;
  let start = 0;
  for (let k = 0; k < line.length; k += 2) {
    const from = Math.round((start * beat * SOUND_RATE) / STEP);
    start += line[k + 1]!;
    const steps = Math.round((start * beat * SOUND_RATE) / STEP) - from;
    const rest = line[k] === 0;
    const goal = rest ? pitch : line[k]! - down + miss * (2 * rand() - 1);
    if (level < 0.05) pitch = goal - scoop;
    // The last note, a note before a rest and a breath end early; the others only dip.
    const stops = k + 2 >= line.length || line[k + 2] === 0 || rand() < breath;
    const end = steps - (stops ? 0.2 : 0.045) * rate;
    let depth = 0;
    for (let s = 0; s < steps; s++) {
      pitch += (goal - pitch) * 0.045;
      if (s > 0.25 * rate) depth += (shake - depth) * 0.008;
      shaking += wobble * (1 + 0.1 * (rand() - 0.5));
      const step = (hertz(pitch + depth * Math.sin(shaking)) / SOUND_RATE) * 1024;
      const target = rest || (stops && s > end) ? 0 : s > end ? 0.45 : 1;
      const slope = ((target - level) * (target > level ? 0.03 : 0.05)) / STEP;
      for (let i = STEP; i > 0; i--) {
        const q = p | 0;
        out[j]! += (throat[q]! + (throat[q + 1]! - throat[q]!) * (p - q)) * level * gain;
        level += slope;
        p += step;
        if (p >= 1024) p -= 1024;
        if (++j === n) j = 0;
      }
    }
  }
}

/** `x` in a stone hall: echoes that keep crossing it for `seconds`, losing their top on the way. */
function hall(x: Float32Array, seconds: number, dull: number): Float32Array {
  const n = x.length;
  const out = new Float32Array(n);
  const keep = 1 - Math.exp((-2 * Math.PI * dull) / SOUND_RATE);
  // Prime lengths, picked so that no note of the hymn rings much louder than the rest.
  for (const delay of [1061, 1361, 1453, 1583, 1693, 1789]) {
    const line = new Float32Array(delay);
    const back = 10 ** ((-3 * delay) / (seconds * SOUND_RATE));
    let far = 0;
    let p = 0;
    // The last lap's echoes first, so that they carry over the wrap.
    for (let i = -Math.min(n, Math.round(seconds * SOUND_RATE)); i < n; i++) {
      const v = line[p]!;
      far += (v - far) * keep;
      line[p] = x[i < 0 ? i + n : i]! + far * back;
      if (i >= 0) out[i]! += v;
      if (++p === delay) p = 0;
    }
  }
  return out;
}

/** A bar of accompaniment: the bass note, then the chord. */
type Bar = readonly [bass: number, number, number, number];

/** The carousel's waltz, our own: eight bars in C, then eight in F that end on the way to either. */
const WALTZ = [
  [
    [76, 0.5, 75, 0.5, 76, 1, 79, 1],
    [84, 1.5, 83, 0.5, 81, 1],
    [77, 0.5, 76, 0.5, 77, 1, 81, 1],
    [86, 1.5, 84, 0.5, 83, 1],
    [84, 0.5, 83, 0.5, 84, 1, 79, 1],
    [81, 0.5, 80, 0.5, 81, 1, 84, 1],
    [83, 0.5, 81, 0.5, 79, 0.5, 77, 0.5, 74, 0.5, 71, 0.5],
    [72, 1, 76, 0.5, 79, 0.5, 84, 1],
  ].flat(),
  [
    [77, 0.5, 79, 0.5, 80, 0.5, 81, 0.5, 84, 1],
    [82, 0.5, 81, 0.5, 77, 1, 74, 1],
    [79, 0.5, 77, 0.5, 78, 0.5, 79, 0.5, 82, 1],
    [81, 0.5, 79, 0.5, 76, 1, 72, 1],
    [77, 0.5, 79, 0.5, 80, 0.5, 81, 0.5, 84, 1],
    [82, 0.5, 84, 0.5, 86, 1, 82, 1],
    [79, 1, 83, 1, 81, 0.5, 83, 0.5],
    [84, 1, 79, 0.5, 76, 0.5, 72, 1],
  ].flat(),
];
/** Its accompaniment: the chord is for beats two and three. */
const WALTZ_CHORDS: readonly (readonly Bar[])[] = [
  [
    [48, 60, 64, 67],
    [45, 60, 64, 69],
    [50, 62, 65, 69],
    [43, 59, 62, 65],
    [48, 60, 64, 67],
    [41, 60, 65, 69],
    [43, 59, 62, 65],
    [48, 60, 64, 67],
  ],
  [
    [41, 60, 65, 69],
    [50, 62, 65, 69],
    [43, 58, 62, 67],
    [48, 58, 64, 67],
    [41, 60, 65, 69],
    [46, 58, 62, 65],
    [43, 59, 62, 65],
    [48, 60, 64, 67],
  ],
];

/** What the music box plays: old Christmas tunes, each cut to a phrase that leads back round. */
interface Carol {
  beat: number;
  tune: readonly number[];
  /** Broken chords under it, a note on every beat, the first of every `group` louder. */
  chords: readonly number[];
  group: number;
}
const CAROLS: readonly Carol[] = [
  // "Jingle Bells", the chorus (J. Pierpont, 1857), up to the half close.
  {
    beat: 0.28,
    tune: [
      [76, 1, 76, 1, 76, 2],
      [76, 1, 76, 1, 76, 2],
      [76, 1, 79, 1, 72, 1.5, 74, 0.5],
      [76, 4],
      [77, 1, 77, 1, 77, 1.5, 77, 0.5],
      [77, 1, 76, 1, 76, 1, 76, 0.5, 76, 0.5],
      [76, 1, 74, 1, 74, 1, 76, 1],
      [74, 2, 79, 2],
    ].flat(),
    chords: [
      [48, 55, 55, 48, 48, 55, 55, 48],
      [48, 55, 55, 48, 48, 52, 52, 48],
      [53, 57, 57, 53, 48, 55, 55, 48],
      [50, 54, 54, 50, 55, 59, 59, 55],
    ].flat(),
    group: 2,
  },
  // "Silent Night" (F. X. Gruber, 1818): the first two lines and the last, in G.
  {
    beat: 0.275,
    tune: [
      [74, 1.5, 76, 0.5, 74, 1, 71, 3],
      [74, 1.5, 76, 0.5, 74, 1, 71, 3],
      [81, 2, 81, 1, 78, 3],
      [79, 2, 79, 1, 74, 3],
      [79, 1, 74, 1, 71, 1, 74, 1.5, 72, 0.5, 69, 1],
      [67, 6],
    ].flat(),
    chords: [
      [43, 50, 55, 47, 50, 55],
      [43, 50, 55, 47, 50, 55],
      [45, 50, 54, 48, 50, 54],
      [43, 50, 55, 47, 50, 55],
      [43, 50, 55, 42, 48, 50],
      [43, 50, 55, 47, 50, 55],
    ].flat(),
    group: 3,
  },
  // "Deck the Halls" (Welsh, "Nos Galan", 16th century): the first line and the third, which stops
  // on the half close.
  {
    beat: 0.28,
    tune: [
      [79, 1.5, 77, 0.5, 76, 1, 74, 1],
      [72, 1, 74, 1, 76, 1, 72, 1],
      [74, 0.5, 76, 0.5, 77, 0.5, 74, 0.5, 76, 1.5, 74, 0.5],
      [72, 1, 71, 1, 72, 2],
      [74, 1.5, 76, 0.5, 77, 1, 74, 1],
      [76, 1.5, 77, 0.5, 79, 1, 74, 1],
      [76, 0.5, 78, 0.5, 79, 1, 81, 0.5, 83, 0.5, 84, 1],
      [83, 1, 81, 1, 79, 2],
    ].flat(),
    chords: [
      [48, 55, 52, 55, 48, 55, 52, 48],
      [50, 55, 48, 55, 55, 50, 48, 52],
      [55, 50, 50, 55, 48, 55, 55, 59],
      [48, 55, 50, 52, 50, 54, 55, 59],
    ].flat(),
    group: 2,
  },
];

/** A hymn of our own in F, three verses of four bars, by part from the top: `[note, beats, …]`. */
const HYMN: readonly (readonly [number[], number[], number[], number[]])[] = [
  [
    [72, 1.5, 70, 0.5, 69, 1, 70, 2, 74, 1, 72, 1, 69, 1, 67, 1, 65, 2, 67, 1],
    [65, 3, 62, 2, 65, 2, 65, 1, 64, 1, 60, 2, 64, 1],
    [57, 3, 55, 2, 58, 1, 60, 2, 58, 1, 57, 2, 58, 1],
    [41, 2, 50, 1, 43, 2, 50, 1, 45, 1, 48, 2, 41, 2, 48, 1],
  ],
  [
    [69, 1.5, 70, 0.5, 72, 1, 74, 2, 72, 1, 70, 1, 69, 1, 67, 1, 69, 2, 67, 1],
    [65, 3, 65, 3, 65, 2, 64, 1, 65, 2, 64, 1],
    [60, 3, 58, 2, 60, 1, 62, 1, 60, 2, 60, 2, 58, 1],
    [41, 2, 45, 1, 46, 2, 45, 1, 46, 1, 48, 2, 41, 2, 48, 1],
  ],
  [
    [74, 2, 72, 1, 70, 1.5, 72, 0.5, 74, 1, 72, 1, 70, 1, 67, 1, 65, 1, 69, 1, 67, 1],
    [65, 3, 65, 3, 64, 3, 60, 1, 65, 1, 64, 1],
    [57, 2, 60, 1, 62, 2, 58, 1, 55, 1, 60, 1, 58, 1, 57, 1, 60, 1, 58, 1],
    [50, 2, 45, 1, 46, 2, 43, 1, 48, 3, 41, 1, 48, 2],
  ],
];

/** The two lowest resonances of a man's mouth on each vowel. */
const VOWELS: Record<string, readonly [number, number]> = {
  a: [740, 1180],
  e: [560, 1750],
  i: [380, 2050],
  o: [520, 900],
  '-': [600, 1200],
};
/** A song of our own at the videoke, and the neighbor who sings it. */
interface Song {
  beat: number;
  /** Beats in a bar. */
  meter: number;
  /** `[note, beats, …]`, 0 rests. */
  tune: readonly number[];
  /** The vowel on each of its notes. */
  vowels: string;
  chords: readonly Bar[];
  /** What the machine plays in every bar, in beats: the bass, by semitones over its note… */
  bass: readonly (readonly [at: number, held: number, up: number])[];
  /** …the drums, and a cymbal on the beat and off it… */
  kick: readonly number[];
  snare: readonly number[];
  hat: readonly [on: number, off: number];
  /** …and the keyboard: which note of the chord on each half beat, over and over. */
  keys: readonly number[];
  singer: Singer;
  /** The size of the singer's mouth: 1 is a man's. */
  mouth: number;
}
const SONGS: readonly Song[] = [
  // A ballad in D, by a man who reaches for its top notes.
  {
    beat: 0.6,
    meter: 4,
    tune: [
      [0, 0.5, 57, 0.5, 61, 0.5, 62, 0.5, 66, 1.5, 62, 0.5],
      [64, 0.5, 62, 0.5, 61, 0.5, 59, 2, 0, 0.5],
      [0, 0.5, 59, 0.5, 62, 0.5, 64, 0.5, 67, 1.5, 66, 0.5],
      [62, 0.5, 64, 3, 0, 0.5],
    ].flat(),
    vowels: ['-oeaao', 'aeoa-', '-aioae', 'ia-'].join(''),
    chords: [
      [38, 62, 66, 69],
      [35, 62, 66, 71],
      [43, 62, 67, 71],
      [45, 61, 64, 69],
    ],
    bass: [
      [0, 1.4, 0],
      [1.5, 0.45, 0],
      [2, 1.4, 7],
      [3.5, 0.45, 0],
    ],
    kick: [0, 1.5, 2],
    snare: [1, 3],
    hat: [0.2, 0.12],
    keys: [0, 1, 2, 1],
    singer: { late: 0.05, down: 0, miss: 0.7, shake: 0.6, scoop: 2.2, breath: 0.05 },
    mouth: 1,
  },
  // A slower one in E flat, all long notes, by a woman who nearly has it.
  {
    beat: 0.62,
    meter: 4,
    tune: [
      [70, 1.5, 72, 0.5, 67, 2],
      [65, 1, 67, 0.5, 68, 0.5, 70, 1.5, 0, 0.5],
      [75, 1.5, 74, 0.5, 72, 0.5, 70, 0.5, 67, 1],
      [68, 0.5, 70, 0.5, 72, 2, 0, 1],
    ].flat(),
    vowels: ['oaa', 'ioaa-', 'aeoia', 'oea-'].join(''),
    chords: [
      [39, 63, 67, 70],
      [46, 62, 65, 70],
      [36, 60, 63, 67],
      [44, 60, 63, 68],
    ],
    bass: [
      [0, 1.9, 0],
      [2, 1.4, 0],
      [3.5, 0.45, 7],
    ],
    kick: [0, 2.5],
    snare: [2],
    hat: [0.16, 0.1],
    keys: [0, 1, 2, 1, 2, 1, 2, 1],
    singer: { late: 0.04, down: 0, miss: 0.4, shake: 0.45, scoop: 1.4, breath: 0.1 },
    mouth: 1.16,
  },
  // Disco in C: four on the floor, the bass in octaves, and a youngster who is sure of the words.
  {
    beat: 0.5,
    meter: 4,
    tune: [
      [72, 0.5, 72, 0.5, 0, 0.5, 69, 0.5, 72, 0.5, 74, 0.5, 72, 1],
      [71, 1.5, 67, 0.5, 69, 0.5, 71, 1, 0, 0.5],
      [71, 0.5, 71, 0.5, 0, 0.5, 67, 0.5, 71, 0.5, 72, 0.5, 71, 1],
      [69, 1.5, 64, 0.5, 67, 0.5, 69, 1, 0, 0.5],
    ].flat(),
    vowels: ['aa-oeia', 'oaea-', 'ii-aoea', 'aoia-'].join(''),
    chords: [
      [41, 60, 65, 69],
      [43, 59, 62, 67],
      [40, 59, 64, 67],
      [45, 60, 64, 69],
    ],
    bass: [0, 1, 2, 3].flatMap((at) => [[at, 0.4, 0] as const, [at + 0.5, 0.4, 12] as const]),
    kick: [0, 1, 2, 3],
    snare: [1, 3],
    hat: [0.1, 0.36],
    keys: [2, 1, 0],
    singer: { late: 0.03, down: 0, miss: 0.7, shake: 0.9, scoop: 1.2, breath: 0.15 },
    mouth: 1.08,
  },
  // A waltz in G minor in the manner of the old love songs, by a grandfather with a wide tremble.
  {
    beat: 0.41,
    meter: 3,
    tune: [
      [67, 1.5, 66, 0.5, 67, 1, 62, 2, 58, 1],
      [60, 1.5, 62, 0.5, 63, 1, 57, 2, 0, 1],
      [58, 1.5, 60, 0.5, 62, 1, 67, 2, 63, 1],
      [62, 1, 60, 1, 57, 1, 55, 2, 0, 1],
    ].flat(),
    vowels: ['oiaao', 'aeia-', 'oeiao', 'aiao-'].join(''),
    chords: [
      [43, 58, 62, 67],
      [43, 58, 62, 67],
      [36, 60, 63, 67],
      [38, 57, 60, 66],
      [43, 58, 62, 67],
      [36, 60, 63, 67],
      [38, 57, 60, 66],
      [43, 58, 62, 67],
    ],
    bass: [
      [0, 1.8, 0],
      [2, 0.9, 7],
    ],
    kick: [0],
    snare: [1, 2],
    hat: [0.12, 0],
    keys: [0, 1, 2],
    singer: { late: 0.1, down: 0, miss: 0.4, shake: 0.95, scoop: 1.8, breath: 0.05 },
    mouth: 1,
  },
];

/** Four bars for the drum line, twice, in sixteenths: X accent, x tap, r roll. */
const SNARES = [
  'X.xxX.xxX.xxXxxxX.xxX.xxXxXxX.X.X.xxXxxxX.xxXxxxrrrrrrrrX.X.X...',
  'X..xX.X...xxX.X.X..xX.X.rrrrX...X.xXx.X.X.xXx.X.XxxXxxXxX...X...',
];
const BASS_DRUM = [
  'X.......X...x...X.......X...x...X.......X...x...X...x...X.X.X...',
  'X.......X.....x.X.......X...X...X.......X.....x.X.....X.X...X...',
];
const CYMBALS = [
  'X...............x.......x.......X...............x...........X...',
  'X.......x.......X...........X...X.......x...............X...X...',
];

/** Calls `play` with each hit of a pattern: its time as a share of the loop, and its mark. */
function each(pattern: string, play: (at: number, mark: string) => void): void {
  for (let i = 0; i < pattern.length; i++)
    if (pattern[i] !== '.') play(i / pattern.length, pattern[i]!);
}

export const MUSIC: Record<'carnival' | 'musicBox' | 'drums' | 'hymn' | 'videoke', Build> = {
  // A carousel's organ: two ranks of pipes a hair apart in tune so that they shimmer, a stopped
  // bass going oom-pah-pah, small bells on the tune, and a tremulant shaking the wind.
  carnival(rand, take) {
    const beat = 1 / 3;
    const tune = nth(WALTZ, take);
    const chords = nth(WALTZ_CHORDS, take);
    const out = buffer(chords.length * 3 * beat);
    const flute = cycle([1, 0.32, 0.22, 0.09, 0.06]);
    const reed = cycle([0.7, 0.6, 0.55, 0.4, 0.3, 0.18, 0.1]);
    const stopped = cycle([1, 0.12, 0.4, 0.05, 0.16, 0, 0.06]);
    const chiff = filter(noise(8192, rand), 'band', 2600, 1.2);
    let time = 0;
    for (let i = 0; i < tune.length; i += 2) {
      const f = hertz(tune[i]!);
      const held = tune[i + 1]! * beat;
      pipe(out, flute, time, held * 0.86, f * 1.003, 0.5);
      pipe(out, reed, time, held * 0.86, f * 0.997, 0.26);
      puff(out, chiff, time, 0.004, 0.012, 0.35, rand);
      strike(out, time, f * 2, 0.12, 0.16);
      time += held;
    }
    chords.forEach(([bass, ...chord], bar) => {
      const start = bar * 3 * beat;
      pipe(out, stopped, start, beat * 0.8, hertz(bass), 0.5);
      pipe(out, flute, start, beat * 0.8, hertz(bass + 12), 0.28);
      for (const pah of [1, 2]) {
        for (const note of chord)
          pipe(out, flute, start + pah * beat, beat * 0.45, hertz(note) * 1.001, 0.2);
        puff(out, chiff, start + pah * beat, 0.003, 0.018, 0.3, rand);
      }
    });
    const shakes = (2 * Math.PI * 50) / out.length;
    for (let i = 0; i < out.length; i++) out[i]! *= 1 + 0.12 * Math.sin(shakes * i);
    return echo(
      out,
      [
        [0.047, 0.2],
        [0.113, 0.14],
      ],
      2500,
    );
  },

  // A music box: a pinned drum plucks a steel comb. A tooth rings almost pure, with one high
  // overtone (6.27 times up, as any bar held at one end) that is gone at once.
  musicBox(rand, take) {
    const { beat, tune, chords, group } = nth(CAROLS, take);
    const out = buffer(chords.length * beat);
    const tick = filter(noise(8192, rand), 'band', 3400, 1);
    const pluck = (time: number, note: number, gain: number) => {
      const f = hertz(note);
      const g = gain * between(rand, 0.85, 1);
      const decay = 0.33 * (1000 / f) ** 0.5;
      // On a whole cycle of the tooth, so that plucking it again never cancels what still rings.
      const start = Math.round((time + 0.012 * rand()) * f) / f;
      strike(out, start, f, decay, g);
      strike(out, start, f * 2.003, decay * 0.35, g * 0.14);
      if (f * 6.27 < 10000) strike(out, start, f * 6.27, 0.03, g * 0.2);
      puff(out, tick, start, 0.0005, 0.003, g * 0.3, rand);
    };
    let time = 0;
    for (let i = 0; i < tune.length; i += 2) {
      pluck(time, tune[i]! + 12, 1);
      time += tune[i + 1]! * beat;
    }
    chords.forEach((note, i) => pluck(i * beat, note + 24, i % group ? 0.28 : 0.5));
    return out;
  },

  // A marching band's drum line: several snares never quite together, a bass drum, crash cymbals.
  drums(rand, take) {
    const beat = 60 / MARCH_TEMPO;
    const out = buffer(16 * beat);
    const seconds = 16 * beat;
    const wires = filter(filter(noise(16384, rand), 'high', 1500), 'low', 6500);
    const stroke = (accent: number) => {
      const hit = buffer(0.4);
      for (let player = 0; player < 4; player++) {
        const late = player * 0.004 * between(rand, 0.4, 1.4);
        const tune = between(rand, 0.94, 1.06);
        strike(hit, late, 205 * tune, 0.028, 0.5 * accent);
        strike(hit, late, 345 * tune, 0.018, 0.4 * accent);
        strike(hit, late, 910 * tune, 0.005, 0.5 * accent);
        puff(hit, wires, late, 0.0006, 0.018 + 0.022 * accent, 0.8, rand);
      }
      return hit;
    };
    const accents = [stroke(1), stroke(1)];
    const taps = [0.42, 0.5, 0.38, 0.46, 0.44].map(stroke);
    let turn = 0;
    const snare = (time: number, loud: boolean, gain: number) =>
      mix(
        out,
        loud ? accents[turn++ % 2]! : taps[turn++ % 5]!,
        gain * between(rand, 0.85, 1.1),
        (time + 0.006 * rand()) * SOUND_RATE,
      );
    each(nth(SNARES, take), (at, mark) => {
      const time = at * seconds;
      if (mark === 'X') snare(time, true, 0.8);
      else if (mark === 'x') snare(time, false, 0.42);
      // A roll: each stick bounces, and the strokes swell toward the accent.
      else
        for (let k = 0; k < 3; k++) snare(time + (k * beat) / 12, false, 0.12 + 0.5 * (at % 0.25));
    });
    const skin = filter(noise(8192, rand), 'low', 700);
    each(nth(BASS_DRUM, take), (at, mark) => {
      const g = mark === 'X' ? 1 : 0.65;
      const time = at * seconds;
      strike(out, time, 62, 0.09, 0.55 * g);
      strike(out, time, 104, 0.06, 0.6 * g);
      strike(out, time, 178, 0.035, 0.5 * g);
      puff(out, skin, time, 0.001, 0.012, 1.8 * g, rand);
    });
    const plates = filter(noise(32768, rand), 'high', 3200, 0.6);
    each(nth(CYMBALS, take), (at, mark) => {
      const g = mark === 'X' ? 0.4 : 0.2;
      const time = at * seconds;
      puff(out, plates, time, 0.002, mark === 'X' ? 0.4 : 0.12, g, rand);
      for (let k = 0; k < 9; k++)
        strike(out, time, between(rand, 500, 5200), between(rand, 0.1, 0.35), 0.05 * g);
    });
    return echo(out, [[0.085, 0.12]], 1800);
  },

  // Mass from the street: the organ holds four slow parts, the pews sing along on "ah" a little
  // behind it, men an octave under the women, and the stone nave rolls it all together.
  hymn(rand, take) {
    const beat = 0.82;
    const parts = nth(HYMN, take);
    const out = buffer(12 * beat);
    const principal = cycle([1, 0.75, 0.38, 0.45, 0.14, 0.18, 0.06, 0.18, 0.03, 0.03, 0, 0.05]);
    const flute = cycle([1, 0.1, 0.12, 0.02, 0.03]);
    parts.forEach((part, k) => {
      let time = 0;
      for (let i = 0; i < part.length; i += 2) {
        const f = hertz(part[i]!);
        const held = part[i + 1]! * beat - 0.05;
        pipe(out, principal, time, held, f * 1.0004, [0.24, 0.15, 0.15, 0.12][k]!);
        pipe(out, flute, time, held, f * 0.9995, k === 3 ? 0.08 : 0.14);
        // The pedal, an octave under the bass.
        if (k === 3) pipe(out, flute, time, held, f / 2, 0.1);
        time += part[i + 1]! * beat;
      }
    });
    const throat = cycle(Array.from({ length: 18 }, (_, h) => (h + 1) ** -1.1));
    const pews = new Float32Array(out.length);
    for (const [part, down, gain] of [
      [0, 0, 1],
      [0, 0, 0.8],
      [0, 0, 0.6],
      [0, 12, 1],
      [0, 12, 0.8],
      [1, 0, 0.7],
      [2, 0, 0.7],
      [3, 0, 0.7],
    ] as const)
      sing(pews, throat, parts[part], beat, gain, rand, {
        late: between(rand, 0.04, 0.16),
        down,
        miss: 0.14,
        shake: between(rand, 0.1, 0.3),
        scoop: between(rand, 0.3, 1.2),
        breath: 0.2,
      });
    const ah = resonate(pews, [
      [710, 4, 1],
      [1130, 5, 0.6],
      [2700, 5, 0.16],
    ]);
    mix(out, ah, 0.22);
    const nave = hall(out, 2.4, 3800);
    return mix(nave, out, 2);
  },

  // A neighbor at the videoke, a few houses off: a toy keyboard's band, a big voice sliding up to
  // notes it only nearly reaches, the machine's echo on the microphone, and walls over it all.
  videoke(rand, take) {
    const song = nth(SONGS, take);
    const { beat, meter, tune, chords } = song;
    const seconds = chords.length * meter * beat;
    const out = buffer(seconds);
    const skin = filter(noise(8192, rand), 'band', 1700, 0.6);
    const bass = cycle([1, 0.5, 0.3, 0.12, 0.08]);
    const strings = cycle([1, 0.5, 0.33, 0.25, 0.2, 0.16]);
    chords.forEach(([root, ...chord], bar) => {
      const start = bar * meter * beat;
      for (const [at, held, up] of song.bass)
        pipe(out, bass, start + at * beat, held * beat, hertz(root + up), 0.26);
      for (const at of song.kick)
        tone(out, start + at * beat, 0.16, [0, 120, 0.3, 58, 1, 48], [0, 0, 0.03, 0.6, 1, 0]);
      for (const at of song.snare) {
        strike(out, start + at * beat, 190, 0.03, 0.35);
        puff(out, skin, start + at * beat, 0.001, 0.05, 0.9, rand);
      }
      for (let k = 0; k < 2 * meter; k++) {
        const f = hertz(chord[song.keys[k % song.keys.length]!]!);
        strike(out, start + (k / 2) * beat, f, 0.2, 0.2);
        strike(out, start + (k / 2) * beat, f * 2, 0.1, 0.12);
        puff(out, skin, start + (k / 2) * beat, 0.001, 0.008, song.hat[k % 2]!, rand);
      }
      for (const note of chord) pipe(out, strings, start, meter * beat - 0.03, hertz(note), 0.045);
    });
    const throat = cycle(Array.from({ length: 20 }, (_, h) => (h + 1) ** -0.9));
    const singer = new Float32Array(out.length);
    sing(singer, throat, tune, beat, 1, rand, song.singer);
    const mouth = [0, 1].map((k) => {
      const curve: number[] = [];
      let time = 0;
      for (let i = 0; i < tune.length; i += 2) {
        const f = VOWELS[song.vowels[i / 2]!]![k]! * song.mouth;
        const next = time + tune[i + 1]! * beat;
        curve.push((time + 0.1) / seconds, f, (next + 0.02) / seconds, f);
        time = next;
      }
      return curve;
    });
    const sung = resonate(singer, [
      [mouth[0]!, 4, 1],
      [mouth[1]!, 6, 0.7],
      [2700 * song.mouth, 5, 0.3],
    ]);
    echo(
      sung,
      [
        [0.21, 0.42],
        [0.42, 0.24],
        [0.63, 0.13],
        [0.84, 0.07],
      ],
      2600,
    );
    mix(out, sung, 0.65);
    filter(filter(out, 'low', 1900, 0.6), 'high', 70, 0.6);
    return echo(
      out,
      [
        [0.029, 0.3],
        [0.071, 0.2],
        [0.127, 0.12],
      ],
      1200,
    );
  },
};
