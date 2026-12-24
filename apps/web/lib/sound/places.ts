import {
  at,
  between,
  bubble,
  buffer,
  type Build,
  type Curve,
  echo,
  filter,
  hertz,
  mix,
  noise,
  nth,
  puff,
  type Rand,
  SOUND_RATE,
  strike,
  swell,
  tone,
  voice,
} from './dsp';
import { BREATHS } from './takes';

const TAU = 2 * Math.PI;

/** The two resonances that make each vowel, in Hz, in a grown man's mouth. */
export const VOWELS = {
  a: [740, 1200],
  e: [530, 1840],
  i: [320, 2250],
  o: [500, 900],
  u: [340, 820],
} as const;
type Vowel = keyof typeof VOWELS;

/** A vowel, its pitch as a ratio of the speaker's own, and its share of the phrase's time. */
type Syllable = readonly [vowel: Vowel, note: number, beats: number];

interface Speaker {
  pitch: number;
  /** How much higher the mouth resonates than a grown man's: about 1.17 for a woman. */
  mouth: number;
  breath?: number;
  rasp?: number;
  /** From 0 (talking) to 1 (shouting): the mouth opens wider and the voice turns bright. */
  effort?: number;
  /** How much syllables run together, from 0 (spoken) to 1 (one long call). */
  legato?: number;
}

/** A mouth that suits a voice of this pitch: a child's, a woman's or a man's. */
const mouthOf = (pitch: number) => (pitch > 300 ? 1.32 : pitch > 165 ? 1.17 : 1);

/** No throat holds a note still: it trembles about five times a second and drifts. */
export function tremble(rand: Rand, seconds: number, melody: Curve): number[] {
  const steps = Math.ceil(seconds * 28);
  const phase = TAU * rand();
  const live: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const waver = 0.012 * Math.sin((TAU * 5.3 * seconds * k) / steps + phase);
    live.push(k / steps, at(melody, k / steps) * (1 + waver + 0.02 * (rand() - 0.5)));
  }
  return live;
}

/** One phrase as a clip of its own: wordless syllables, closed off by lips and tongue. */
export function say(
  rand: Rand,
  seconds: number,
  who: Speaker,
  words: readonly Syllable[],
): Float32Array {
  const { pitch, mouth, breath = 0.12, rasp = 0.1, effort = 0, legato = 0 } = who;
  const out = buffer(seconds);
  const beats = words.reduce((sum, [, , length]) => sum + length, 0);
  const melody: number[] = [];
  const amp: number[] = [0, 0];
  const f1: number[] = [];
  const f2: number[] = [];
  const hiss = filter(noise(4096, rand), 'band', between(rand, 2400, 5200), 1.2, false);
  let t = 0;
  for (const [vowel, note, length] of words) {
    const d = length / beats;
    const low = VOWELS[vowel][0] * mouth * (1 + 0.15 * effort);
    const high = VOWELS[vowel][1] * mouth;
    // A wide-open "a" carries further than an "i" or "u".
    const loud = between(rand, 0.65, 1) * (VOWELS[vowel][0] / 740) ** 0.7;
    // The mouth nearly shuts between syllables, which quiets the voice and lowers its resonance.
    const shut = legato + (1 - legato) * between(rand, 0.02, 0.35);
    melody.push(t + 0.2 * d, pitch * note, t + 0.75 * d, pitch * note * between(rand, 0.94, 1.03));
    amp.push(t + 0.28 * d, loud, t + 0.65 * d, 0.8 * loud);
    if (t + d < 0.999) amp.push(t + 0.97 * d, 0.8 * loud * shut);
    f1.push(t, low * (0.6 + 0.4 * legato), t + 0.28 * d, low, t + 0.75 * d, low);
    f2.push(t + 0.3 * d, high, t + 0.7 * d, high);
    if (rand() < 0.45 * (1 - legato))
      puff(out, hiss, t * seconds, 0.012, 0.014, between(rand, 0.1, 0.5), rand);
    t += d;
  }
  amp.push(1, 0);
  const live = tremble(rand, seconds, melody);
  voice(out, 0, seconds, rand, {
    pitch: live,
    amp,
    formants: [
      [f1, 5, 1],
      [f2, 7, 0.7 + 0.8 * effort],
      [2750 * mouth, 5, 0.3 + 0.7 * effort],
    ],
    breath,
    rasp,
  });
  return out;
}

/** A tune in short: each syllable's vowel, its note, and after a colon its beats unless that is 1. */
export const tune = (text: string): Syllable[] =>
  [...text.matchAll(/([aeiou])([\d.]+)(?::([\d.]+))?/g)].map(([, vowel, note, beats = 1]) => [
    vowel as Vowel,
    Number(note),
    Number(beats),
  ]);

const SPOKEN: readonly Vowel[] = ['a', 'a', 'a', 'i', 'i', 'o', 'e', 'u'];

/** Talk: random syllables, about `pace` a second, that sink towards a drawn-out last one. */
function chat(rand: Rand, who: Speaker, syllables: number, pace: number): Float32Array {
  const words: Syllable[] = [];
  const question = rand() < 0.3;
  for (let s = 0; s < syllables; s++) {
    const last = s === syllables - 1;
    const vowel = SPOKEN[Math.floor(rand() * SPOKEN.length)]!;
    const note = between(rand, 0.9, 1.2) * (1.08 - (0.22 * s) / syllables);
    words.push([vowel, last && question ? 1.3 : note, last ? 1.6 : between(rand, 0.75, 1.25)]);
  }
  return say(rand, (syllables + 0.6) / pace, who, words);
}

/** Adds a clip played `rate` times as fast, which makes the speaker higher and smaller. */
export function replay(
  out: Float32Array,
  clip: Float32Array,
  time: number,
  gain: number,
  rate = 1,
): void {
  const n = out.length;
  const length = Math.floor((clip.length - 1) / rate);
  for (let i = 0, p = 0, j = Math.floor(time * SOUND_RATE) % n; i < length; i++) {
    const k = p | 0;
    const v = clip[k]!;
    out[j]! += gain * (v + (clip[k + 1]! - v) * (p - k));
    p += rate;
    if (++j === n) j = 0;
  }
}

/** Scatters `count` replays of the clips over the whole loop, each a little higher or lower. */
function babble(
  out: Float32Array,
  clips: readonly Float32Array[],
  count: number,
  gain: number,
  rand: Rand,
): Float32Array {
  const seconds = out.length / SOUND_RATE;
  const offset = rand();
  for (let k = 0; k < count; k++) {
    const time = ((k + offset + 0.9 * rand()) / count) * seconds;
    replay(
      out,
      clips[k % clips.length]!,
      time,
      gain * between(rand, 0.35, 1),
      0.88 + 0.26 * rand(),
    );
  }
  return out;
}

/** Repeats `x` every `delay` seconds, fading, without favouring any note (an allpass filter). */
function smear(x: Float32Array, delay: number, loop: boolean): void {
  const n = x.length;
  const past = new Float32Array(Math.floor(delay * SOUND_RATE));
  // A loop first hears the end of its previous lap.
  const start = loop ? -Math.min(n, past.length * 12) : 0;
  for (let i = start, k = 0; i < n; i++) {
    const old = past[k]!;
    const v = x[i < 0 ? i + n : i]! + 0.6 * old;
    past[k] = v;
    if (++k === past.length) k = 0;
    if (i >= 0) x[i] = old - 0.6 * v;
  }
}

/** Adds the sound of a room to `x`: reflections of reflections, dulled above `dull` Hz. */
function room(x: Float32Array, size: number, dull: number, wet: number, loop = true): Float32Array {
  const walls = filter(x.slice(), 'low', dull, 0.6, loop);
  for (const delay of [0.0131, 0.0297, 0.0673, 0.1519]) smear(walls, delay * size, loop);
  return mix(x, walls, wet);
}

/** Adds dry crackling: `count` tiny ticks between `lo` and `hi` Hz, thickest in the middle. */
export function crackle(
  out: Float32Array,
  time: number,
  seconds: number,
  count: number,
  [lo, hi]: readonly [number, number],
  gain: number,
  rand: Rand,
): void {
  for (let k = 0; k < count; k++) {
    const t = time + (seconds * (rand() + rand())) / 2;
    const g = gain * (0.12 + rand() ** 4) * (rand() < 0.5 ? -1 : 1);
    strike(out, t, between(rand, lo, hi), between(rand, 0.0004, 0.0016), g);
  }
}

/** Adds something hard being hit: `modes` are its ringing notes, in Hz, with decay and level. */
export function knock(
  out: Float32Array,
  time: number,
  gain: number,
  modes: readonly (readonly [f: number, decay: number, level: number])[],
  rand: Rand,
  loop = true,
): void {
  for (const [f, decay, level] of modes)
    strike(out, time, f * between(rand, 0.985, 1.015), decay, gain * level, loop);
}

const PLATE = [
  [2350, 0.035, 1],
  [3820, 0.045, 0.8],
  [5900, 0.02, 0.5],
] as const;
const BOARD = [
  [165, 0.03, 0.9],
  [410, 0.018, 1],
  [930, 0.009, 0.8],
  [1900, 0.004, 0.6],
] as const;
const PAN = [
  [410, 0.05, 0.5],
  [935, 0.09, 0.9],
  [1720, 0.07, 1],
  [2890, 0.05, 0.7],
  [4350, 0.03, 0.45],
] as const;
const LID = [
  [610, 0.04, 0.4],
  [1340, 0.08, 0.9],
  [2230, 0.09, 1],
  [3560, 0.05, 0.6],
  [5150, 0.03, 0.4],
] as const;
const RIM = [
  [1180, 0.09, 0.6],
  [2640, 0.13, 1],
  [4480, 0.07, 0.6],
  [6700, 0.03, 0.3],
] as const;

/** Adds running feet: for each run its start, paces, the time between them and its level. */
function run(
  out: Float32Array,
  runs: readonly (readonly [start: number, paces: number, gap: number, level: number])[],
  rand: Rand,
): void {
  const sole = filter(noise(8192, rand), 'band', 420, 0.7);
  const grit = filter(noise(8192, rand), 'band', 2400, 0.6);
  for (const [start, paces, gap, level] of runs)
    for (let k = 0; k < paces; k++) {
      const g = level * Math.sin((Math.PI * (k + 0.7)) / (paces + 0.4)) * between(rand, 0.7, 1);
      const time = start + (k + 0.1 * rand()) * gap;
      strike(out, time, 120, 0.014, 0.5 * g);
      puff(out, sole, time, 0.002, 0.012, 1.3 * g, rand);
      puff(out, grit, time + 0.012, 0.006, 0.018, 0.5 * g, rand);
    }
}

/** Adds dippers of water, each poured out at one of `times`. */
function pour(out: Float32Array, times: readonly number[], gain: number, rand: Rand): void {
  const water = filter(noise(8192, rand), 'band', 1200, 0.5);
  for (const time of times) {
    puff(out, water, time, 0.02, 0.09, 0.9 * gain, rand);
    puff(out, water, time + 0.15, 0.05, 0.12, 0.45 * gain, rand);
    for (let k = 0; k < 22; k++)
      bubble(out, time + 0.05 + 0.7 * rand(), between(rand, 500, 2200), 0.3 * gain * rand());
  }
}

/** When something is hit, and how hard. */
export type Hit = readonly [time: number, gain: number];
/** Hits in a row: when they start, how many, the time between them, how hard. */
type Row = readonly [start: number, count: number, gap: number, level: number];
/** Somebody's call: how long it lasts, their pitch, how much it runs together, and its tune. */
type Call = readonly [seconds: number, pitch: number, legato: number, words: readonly Syllable[]];
/** Somebody's talk: their pitch, how many syllables, and how many a second. */
type Talk = readonly [pitch: number, syllables: number, pace: number];
/** One line of a scene: when, how long, how loud, who says it, and its tune. */
export type Line = readonly [
  time: number,
  seconds: number,
  gain: number,
  who: Speaker,
  words: readonly Syllable[],
];

interface Household {
  /** Who speaks on the radio or the TV, and how long nobody does after that. */
  air: readonly (readonly [...Talk, pause: number])[];
  /** The tune under them: when, which note, how long. */
  score?: readonly (readonly [time: number, note: number, seconds: number])[];
  /** Who talks in the house, from when and how loud. */
  talk: readonly (readonly [time: number, gain: number, ...Talk])[];
  /** When the baby frets, and how long. */
  frets?: readonly (readonly [time: number, seconds: number])[];
  plates: readonly Hit[];
  door?: number;
  /** When a dipper of water is poured over the dishes. */
  rinses?: readonly number[];
}

const HOUSEHOLDS: readonly Household[] = [
  // The news on the radio, two people talking low, a spoon on a plate, a door pulled shut.
  {
    air: [
      [128, 9, 5.9, 0],
      [128, 6, 5.9, 0],
      [128, 10, 5.9, 0],
      [128, 4, 5.9, 0],
    ],
    talk: [
      [0.5, 1, 205, 5, 4.6],
      [1.95, 1, 112, 4, 4.3],
      [3.7, 0.8, 198, 6, 4.8],
    ],
    plates: [
      [3.05, 0.07],
      [3.27, 0.045],
      [3.4, 0.06],
      [5.5, 0.035],
    ],
    door: 5.02,
  },
  // A drama on TV: a woman and a man with long silences, and strings that sink step by step under
  // them. In the next room a baby frets, and is talked to softly.
  {
    air: [
      [226, 5, 4.2, 0.5],
      [106, 4, 3.5, 0.35],
      [234, 6, 4.8, 0.4],
    ],
    score: [
      [0, 57, 3.3],
      [0, 64, 1.8],
      [1.5, 62, 1.8],
      [3, 52, 3.3],
      [3, 60, 1.8],
      [4.5, 59, 1.8],
    ],
    talk: [[4.1, 0.6, 186, 4, 3.4]],
    frets: [
      [1, 0.75],
      [2, 0.6],
      [2.85, 0.95],
    ],
    plates: [[5.3, 0.03]],
  },
  // Washing-up at the back of the house: two women talk across each other over the plates, and
  // rinse them with a dipper.
  {
    air: [],
    talk: [
      [0.1, 1, 236, 6, 5.6],
      [1.2, 0.9, 192, 4, 5],
      [2.2, 1, 244, 8, 6.1],
      [3.5, 0.8, 188, 3, 4.4],
      [4.4, 1, 230, 7, 5.7],
    ],
    plates: [
      [0.3, 0.06],
      [0.52, 0.035],
      [0.95, 0.07],
      [2.35, 0.05],
      [2.47, 0.07],
      [2.8, 0.035],
      [3.3, 0.08],
      [4.75, 0.05],
      [5.2, 0.07],
      [5.31, 0.03],
    ],
    rinses: [1.35, 3.75, 5.4],
  },
];
const BABY = { pitch: 430, mouth: 1.55, breath: 0.2, rasp: 0.3, effort: 0.4, legato: 0.7 };

interface Yard {
  calls: readonly Call[];
  chats: readonly Talk[];
  /** Laughs: pitch, and how many "ha"s. */
  laughs: readonly (readonly [pitch: number, count: number])[];
  /** How many of all these are close by. */
  near: number;
  runs: readonly Row[];
  /** The lines of a clapping game, a bar of four beats each. */
  rhyme?: readonly (readonly Syllable[])[];
}

const YARDS: readonly Yard[] = [
  // Everybody at once, and some run past.
  {
    calls: [
      [0.62, 400, 0.6, tune('e1.15 i0.95:1.6')],
      [0.75, 370, 0.5, tune('a0.95 o1.22:1.8')],
      [0.5, 430, 0.8, tune('a1.1 a0.85')],
    ],
    chats: [
      [330, 6, 5.8],
      [300, 5, 5.2],
      [350, 7, 6.2],
      [285, 4, 5],
    ],
    laughs: [
      [390, 6],
      [340, 5],
    ],
    near: 13,
    runs: [
      [0.4, 10, 0.235, 0.8],
      [3.7, 12, 0.22, 0.55],
    ],
  },
  // Two girls play a clapping game close by, chanting to it, and the rest are further off.
  {
    calls: [
      [0.8, 415, 0.7, tune('u0.9 i1.3:2')],
      [0.6, 345, 0.3, tune('a1.2:0.6 e1.2:0.6 o0.9:1.2')],
    ],
    chats: [
      [310, 5, 5.5],
      [365, 8, 6.4],
      [290, 6, 5.4],
    ],
    laughs: [[410, 7]],
    near: 6,
    runs: [[2.1, 9, 0.21, 0.45]],
    rhyme: [
      tune('a1 i1:0.5 a1:0.5 o1.19 a1:0.95'),
      tune('e1.19:0.5 a1.19:0.5 i1:0.5 a1:0.5 u0.89 a0.89:0.95'),
    ],
  },
];

interface Lesson {
  teacher: Speaker;
  /** Who speaks from when, for how long, and the tune of it; the class may say it more than once. */
  turns: readonly (readonly [
    who: 'teacher' | 'pupil' | 'class',
    times: readonly number[],
    seconds: number,
    words: readonly Syllable[],
  ])[];
  /** Someone shifts a chair. */
  chair: number;
  /** The teacher's ruler on the board. */
  taps?: readonly Hit[];
}

const PHRASES: readonly (readonly Syllable[])[] = [
  tune('a1 i1.2 a1.2 o0.94:1.7'),
  tune('o1:0.9 a1.2 e1:0.9 i1.2 a0.94:1.8'),
];
const ANSWER: readonly Syllable[] = tune('a1.05 u1.05:0.8 i1.25:1.1 a0.9:1.6');

const LESSONS: readonly Lesson[] = [
  // The teacher says a phrase, and the class sings it back.
  {
    teacher: { pitch: 212, mouth: 1.17 },
    turns: [
      ['teacher', [0.05], 1.02, PHRASES[0]!],
      ['class', [1.25], 1.42, PHRASES[0]!],
      ['teacher', [3], 1.02, PHRASES[1]!],
      ['class', [4.2], 1.42, PHRASES[1]!],
    ],
    chair: 2.8,
  },
  // The times table: the class drones line after line of it to the same tune, and every second line
  // ends low. The teacher's ruler keeps them going.
  {
    teacher: { pitch: 212, mouth: 1.17 },
    turns: [
      ['class', [0.1, 3.1], 1.3, tune('a1:0.8 a1:0.8 i1:0.8 o1.19 a1.19:1.4')],
      ['class', [1.6, 4.6], 1.3, tune('a1:0.8 a1:0.8 u1:0.8 e1.12 o0.84:1.4')],
    ],
    chair: 5.95,
    taps: [
      [0.08, 0.5],
      [1.58, 0.35],
      [3.08, 0.45],
      [4.58, 0.35],
    ],
  },
  // A man asks something, one child answers in a small voice, he turns to the others, and they all
  // say it.
  {
    teacher: { pitch: 124, mouth: 1 },
    turns: [
      ['teacher', [0.05], 1.5, tune('a1.05:0.8 o0.95:0.7 a1:0.8 i0.95:0.7 a1.1:0.9 o1.5:1.5')],
      ['pupil', [2], 0.95, ANSWER],
      ['teacher', [3.25], 0.62, tune('a0.95 a1.45:1.5')],
      ['class', [4.1], 1.6, ANSWER],
    ],
    chair: 1.72,
  },
];

interface Market {
  calls: readonly Call[];
  chats: readonly Talk[];
  near: number;
  /** Cleavers on wooden boards; with a fifth number, a mallet on a sack of ice. */
  chops: readonly (readonly [...Row, ice?: number])[];
  /** Plastic bags. */
  bags: readonly (readonly [time: number, seconds: number, level: number])[];
  /** The pan of a hanging scale, dropped and swinging against its hook. */
  scale: readonly Hit[];
  /** A dipper of water over the fish. */
  water: number;
  /** A fishmonger's hand bell. */
  bell?: readonly Row[];
}

const MARKETS: readonly Market[] = [
  // Two cleavers, each in its own bursts.
  {
    calls: [
      [0.85, 265, 0.6, tune('a1 i1.2:0.7 o0.95:1.5')],
      [0.7, 190, 0.4, tune('e1.1:0.6 a1.1:0.6 a0.9:1.4')],
    ],
    chats: [
      [225, 7, 6],
      [118, 8, 5.8],
      [210, 5, 5.4],
      [140, 6, 6],
      [245, 9, 6.4],
      [128, 5, 5],
    ],
    near: 17,
    chops: [
      [0.4, 5, 0.19, 0.7],
      [2.1, 3, 0.27, 0.55],
      [3.9, 7, 0.165, 0.75],
      [1.35, 6, 0.2, 0.25],
      [5.2, 4, 0.23, 0.3],
    ],
    bags: [
      [1.2, 0.55, 0.6],
      [3.2, 0.8, 0.4],
      [5, 0.45, 0.7],
    ],
    scale: [
      [2.86, 0.4],
      [2.99, 0.2],
      [3.17, 0.12],
    ],
    water: 4.65,
  },
  // The fish end: a bell is rung for the new catch, and ice is crushed for it.
  {
    calls: [
      [1.05, 158, 0.6, tune('o1:0.6 i1.34:0.8 a1.34:1.2 a1:1.6')],
      [0.6, 300, 0.2, tune('e1.2:0.6 e1.2:0.6 a0.95:1.1')],
    ],
    chats: [
      [205, 6, 5.6],
      [135, 9, 6.2],
      [235, 4, 5],
      [108, 6, 5.4],
      [218, 8, 6.3],
      [150, 5, 5.2],
    ],
    near: 13,
    chops: [
      [1.9, 4, 0.41, 0.8, 1],
      [4.75, 3, 0.45, 0.65, 1],
      [3.7, 4, 0.24, 0.3],
    ],
    bags: [[2.4, 0.6, 0.3]],
    scale: [
      [4.3, 0.3],
      [4.42, 0.14],
    ],
    water: 1.1,
    bell: [
      [0.2, 6, 0.135, 0.26],
      [3.1, 4, 0.14, 0.18],
    ],
  },
];

/** What is heard around homes, schools and shops. */
export const PLACE_LOOPS = {
  // A house from the street, through its walls: what is on, who is in, and what they are doing.
  homes(rand, take) {
    const { air, score = [], talk, frets = [], plates, door, rinses = [] } = nth(HOUSEHOLDS, take);
    const out = buffer(6);
    const n = out.length;
    const radio = buffer(6);
    let time = 0;
    for (const [pitch, syllables, pace, pause] of air) {
      const clip = chat(rand, { pitch, mouth: mouthOf(pitch), rasp: 0.05 }, syllables, pace);
      replay(radio, clip, time, 1);
      time += clip.length / SOUND_RATE + between(rand, 0.1, 0.22) + pause;
    }
    for (const [start, note, seconds] of score) {
      // Strings slide into each note and lean on it.
      const pitch = [0, 0.97, 0.1, 1.004, 0.5, 0.997, 1, 1.003].map((v, k) =>
        k % 2 ? v * hertz(note) : v,
      );
      tone(radio, start, seconds, pitch, [0, 0, 0.2, 0.035, 0.75, 0.03, 1, 0], [1, 0.6, 0.3]);
    }
    // A small loudspeaker has no bass, and the wall then takes off the top.
    filter(filter(radio, 'high', 260), 'low', 560, 0.6);
    const inside = buffer(6);
    for (const [start, gain, pitch, syllables, pace] of talk) {
      const who = { pitch, mouth: mouthOf(pitch), breath: 0.3 };
      replay(inside, chat(rand, who, syllables, pace), start, gain);
    }
    for (const [start, seconds] of frets) {
      const whimper = say(rand, seconds, BABY, tune('e0.95:0.7 a1.12:1.2 a0.88:1.3'));
      replay(inside, whimper, start, 0.8);
    }
    mix(out, radio, 1.1);
    mix(out, filter(room(inside, 0.3, 1000, 0.8), 'low', 1100, 0.6), 0.55);
    for (const [t, g] of plates) knock(out, t, g, PLATE, rand);
    if (door) {
      // The latch, then the door in its frame.
      strike(out, door, 1350, 0.004, 0.08);
      knock(
        out,
        door + 0.04,
        0.12,
        [
          [92, 0.045, 1],
          [205, 0.03, 0.7],
          [480, 0.012, 0.4],
        ],
        rand,
      );
    }
    mix(out, filter(noise(n, rand), 'band', 320, 0.5), 0.02);
    pour(out, rinses, 0.16, rand);
    return out;
  },

  // A school yard at recess: children call, chatter and laugh near and far, and some run past or
  // play a game.
  schoolyard(rand, take) {
    const { calls, chats, laughs, near: close, runs, rhyme = [] } = nth(YARDS, take);
    const near = buffer(6);
    const kid = (pitch: number, legato = 0): Speaker => ({
      pitch,
      mouth: between(rand, 1.28, 1.42),
      breath: 0.22,
      rasp: 0.2,
      effort: 0.9,
      legato,
    });
    const laugh = (pitch: number, count: number) =>
      say(
        rand,
        count / 5.6,
        { ...kid(pitch), effort: 0.5, breath: 0.45 },
        Array.from({ length: count }, (_, k): Syllable => ['a', 1.18 - (0.35 * k) / count, 1]),
      );
    const clips = [
      ...calls.map(([seconds, pitch, legato, words]) =>
        say(rand, seconds, kid(pitch, legato), words),
      ),
      ...chats.map(([pitch, syllables, pace]) => chat(rand, kid(pitch), syllables, pace)),
      ...laughs.map(([pitch, count]) => laugh(pitch, count)),
    ];
    const far = babble(buffer(6), clips, 44, 0.5, rand);
    babble(near, clips, close, 1, rand);
    rhyme.forEach((words, line) => {
      const clip = say(rand, 1.46, kid(335, 0.1), words);
      for (const bar of [line, line + 2]) {
        replay(near, clip, 1.5 * bar, 0.65);
        replay(near, clip, 1.5 * bar + 0.02, 0.5, 1.05);
      }
    });
    // The far side of the yard comes back off the classroom walls.
    room(filter(far, 'low', 2600, 0.6), 0.7, 2000, 0.9);
    // Shouting puts little into the lowest note.
    const out = filter(mix(near, far, 0.42), 'high', 420);
    run(out, runs, rand);
    if (rhyme.length > 0) {
      const palms = filter(noise(8192, rand), 'band', 1300, 1.1);
      for (let bar = 0; bar < 4; bar++)
        // Own hands, each other's, own, and a quick double.
        for (const [beat, g] of [
          [0, 1],
          [1, 0.7],
          [2, 1],
          [2.5, 0.75],
          [3, 0.9],
        ] as const) {
          const time = 0.375 * (4 * bar + beat) + 0.012 * rand();
          puff(out, palms, time, 0.0006, 0.009, 2.4 * g * between(rand, 0.8, 1), rand);
        }
    }
    return out;
  },

  // A lesson through open windows: a teacher, a child, or the whole class.
  lesson(rand, take) {
    const { teacher, turns, chair, taps = [] } = nth(LESSONS, take);
    const out = buffer(6);
    const child = (pitch: number): Speaker => ({
      pitch,
      mouth: between(rand, 1.28, 1.4),
      breath: 0.2,
      legato: 0.15,
    });
    for (const [who, times, seconds, words] of turns) {
      if (who === 'class') {
        // Children drag what they recite, and never start quite together.
        for (const pitch of [272, 290, 305, 318]) {
          const clip = say(rand, seconds, child(pitch), words);
          for (const time of times)
            for (let k = 0; k < 4; k++)
              replay(out, clip, time + 0.07 * rand(), 0.3, between(rand, 0.95, 1.06));
        }
      } else {
        const clip = say(rand, seconds, who === 'pupil' ? child(300) : teacher, words);
        for (const time of times) replay(out, clip, time, 0.75);
      }
    }
    const scrape = filter(noise(8192, rand), 'band', 620, 3);
    puff(out, scrape, chair, 0.05, 0.05, 0.25, rand);
    mix(out, filter(noise(out.length, rand), 'band', 400, 0.5), 0.02);
    for (const [time, g] of taps) knock(out, time, g, BOARD, rand);
    return filter(filter(room(out, 0.35, 1400, 0.9), 'low', 1700, 0.6), 'high', 170);
  },

  // A wet market: vendors call over the haggling, blades and mallets come down, bags rustle, a scale
  // clanks.
  market(rand, take) {
    const { calls, chats, near: close, chops, bags, scale, water, bell = [] } = nth(MARKETS, take);
    const near = buffer(6);
    const who = (pitch: number, legato = 0): Speaker => ({
      pitch,
      mouth: mouthOf(pitch),
      rasp: 0.18,
      effort: 0.6,
      legato,
    });
    const clips = [
      ...calls.map(([seconds, pitch, legato, words]) =>
        say(rand, seconds, who(pitch, legato), words),
      ),
      ...chats.map(([pitch, syllables, pace]) => chat(rand, who(pitch), syllables, pace)),
    ];
    const far = babble(buffer(6), clips, 46, 0.5, rand);
    babble(near, clips, close, 0.9, rand);
    const chop = filter(noise(8192, rand), 'band', 1700, 0.6);
    for (const [start, count, gap, level, ice = 0] of chops) {
      let time = start;
      for (let k = 0; k < count; k++) {
        const g = level * between(rand, 0.55, 1);
        knock(near, time, g, BOARD, rand);
        puff(near, chop, time, 0.0005, 0.005, 1.1 * g, rand);
        // The lumps split and slide.
        if (ice) crackle(near, time, 0.16, 130, [2300, 7600], 1.1 * g, rand);
        time += gap * between(rand, 0.75, 1.3);
      }
    }
    for (const [time, seconds, level] of bags)
      crackle(near, time, seconds, 260 * seconds, [2600, 8200], level, rand);
    for (const [time, g] of scale) knock(near, time, g, PAN, rand);
    pour(near, [water], 1, rand);
    for (const [start, count, gap, level] of bell)
      for (let k = 0; k < count; k++) {
        // The clapper lands harder on the way out than on the way back.
        const g = level * (k % 2 ? 0.6 : 1) * between(rand, 0.8, 1);
        const time = start + gap * (k + 0.1 * rand());
        for (const [f, decay, share] of [
          [1720, 0.2, 1],
          [1731, 0.18, 0.6],
          [4480, 0.07, 0.5],
        ] as const)
          strike(near, time, f, decay, g * share);
      }
    room(filter(far, 'low', 1500, 0.6), 0.5, 1300, 0.8);
    return filter(mix(near, far, 0.45), 'high', 130);
  },

  // A mall: hundreds of voices blurred by a big hall, tills beeping, a trolley, the cold air.
  mall(rand) {
    const hall = buffer(6);
    const n = hall.length;
    const clips = [118, 215, 132, 240, 200, 320].map((pitch, k) =>
      chat(rand, { pitch, mouth: mouthOf(pitch) }, 5 + (k % 4), 5.4),
    );
    babble(hall, clips, 48, 0.5, rand);
    filter(hall, 'low', 1500, 0.6);
    for (const [time, f, level] of [
      [0.5, 2090, 0.07],
      [1.32, 2090, 0.065],
      [3.1, 2090, 0.07],
      [2.2, 2350, 0.035],
      [4.05, 2350, 0.04],
      [4.62, 2350, 0.035],
    ] as const)
      tone(hall, time, 0.085, f, [0, 0, 0.08, level, 0.9, level, 1, 0], [1, 0, 0.12]);
    room(hall, 1, 2200, 2.5);
    // Small hard wheels over tile joints, passing by.
    const wheels = filter(noise(n, rand), 'band', 1050, 0.7);
    const joints = swell(n, 80, rand);
    const pass = swell(n, 2, rand);
    // The air conditioner: a fan's rush over the mains hum.
    const air = filter(noise(n, rand), 'low', 260, 0.6);
    for (let i = 0; i < n; i++) {
      const rattle = joints[i]! * pass[i]!;
      hall[i]! += wheels[i]! * rattle * rattle * joints[i]! * 1.1 + air[i]! * 0.35;
    }
    tone(hall, 0, 6, 120, [0, 0.05, 1, 0.05]);
    return filter(hall, 'high', 70);
  },
} satisfies Record<string, Build>;

interface Broom {
  /** How coarse it is, in Hz: the lower, the coarser. */
  ribs: number;
  tips: number;
  /** For each stroke how long and how strong it is, and the pause after it, against the usual. */
  strokes: readonly (readonly [length: number, force: number, pause: number])[];
}
const BROOMS: readonly Broom[] = [
  // Palm ribs on a dirt yard, to and fro.
  {
    ribs: 2100,
    tips: 3600,
    strokes: [
      [1, 1, 1],
      [1, 0.8, 1],
      [1, 1, 1],
      [1, 0.8, 1],
      [1, 1, 1],
    ],
  },
  // A finer one on concrete: two short strokes and a long one, twice.
  {
    ribs: 3300,
    tips: 5200,
    strokes: [
      [0.5, 0.65, 0.45],
      [0.5, 0.7, 0.45],
      [1.04, 1, 2.9],
      [0.5, 0.65, 0.45],
      [0.5, 0.75, 0.45],
      [1.04, 0.9, 1],
    ],
  },
];

interface Kitchen {
  /** Something iron on the stove. */
  pan: readonly Hit[];
  /** A spoon, a spatula or a blade drawn along: when, how long it takes, how hard. */
  scrapes: readonly (readonly [time: number, rise: number, gain: number])[];
  rim: readonly Hit[];
  /** A knife on a board. */
  board?: readonly Hit[];
  /** When a lid is put on. */
  lid?: number;
  /** Hot oil: when something goes in, how long it spits, how loud. */
  oil?: readonly [time: number, seconds: number, gain: number];
}
const KITCHENS: readonly Kitchen[] = [
  // A pan set on the stove, a ladle going round and tapping the rim, then the lid.
  {
    pan: [
      [0.01, 1],
      [0.085, 0.4],
    ],
    scrapes: [
      [0.42, 0.12, 0.5],
      [0.72, 0.12, 0.5],
      [1, 0.12, 0.5],
    ],
    rim: [
      [1.27, 0.8],
      [1.42, 1],
    ],
    lid: 1.78,
  },
  // Frying: the oil spits, a spatula pushes twice and turns something over, then again, and is
  // knocked clean.
  {
    pan: [
      [0.62, 0.4],
      [1.56, 0.5],
    ],
    scrapes: [
      [0.12, 0.07, 0.9],
      [0.36, 0.09, 1],
      [1.02, 0.06, 0.8],
      [1.2, 0.06, 0.8],
      [1.38, 0.1, 1],
    ],
    rim: [
      [1.86, 0.9],
      [2, 1],
      [2.13, 0.7],
    ],
    oil: [0.01, 2.35, 0.32],
  },
  // Chopping: a quick run on the board, three last cuts, and the blade sweeps it all into the pan.
  {
    pan: [],
    scrapes: [[1.66, 0.13, 0.9]],
    rim: [],
    board: [
      [0.01, 0.8],
      [0.14, 0.9],
      [0.265, 0.85],
      [0.39, 1],
      [0.51, 0.8],
      [0.64, 0.95],
      [0.765, 0.9],
      [0.89, 0.7],
      [1.13, 0.9],
      [1.29, 0.8],
      [1.45, 1],
    ],
    oil: [1.86, 0.54, 0.5],
  },
];

const GIGGLE = [1.02, 1.2, 1.14, 1.06, 0.97, 0.86].map((note, k): Syllable => [
  k % 3 ? 'a' : 'e',
  note,
  1 + 0.06 * k,
]);
const NAME: readonly Syllable[] = tune('a1.19 i1.19:0.5 a1:2');
const LOUD_GIRL = { pitch: 410, mouth: 1.36, breath: 0.15, rasp: 0.15, effort: 0.9, legato: 0.6 };
const SQUEAL = { pitch: 640, mouth: 1.42, breath: 0.3, rasp: 0.25, effort: 0.8, legato: 0.95 };
const TEASE = { pitch: 385, mouth: 1.45, breath: 0.12, rasp: 0.1, effort: 0.9, legato: 0.45 };

/** Children: how long the scene takes, their lines, and who runs. */
const CHILDREN: readonly (readonly [
  seconds: number,
  lines: readonly Line[],
  runs: readonly Row[],
])[] = [
  // One calls out, "hey-yoo", and the other breaks into a giggle.
  [
    1.9,
    [
      [
        0.01,
        0.72,
        1,
        { pitch: 370, mouth: 1.33, breath: 0.2, rasp: 0.12, effort: 0.7, legato: 0.7 },
        tune('e1 i1.24:0.6 u1.02:1.6'),
      ],
      [0.72, 1.02, 0.8, { pitch: 345, mouth: 1.42, breath: 0.45, rasp: 0.15, effort: 0.5 }, GIGGLE],
    ],
    [],
  ],
  // A girl calls a friend's name, high then low, and again, longer. "Oh-oh?" comes from far off.
  [
    2.4,
    [
      [0.01, 0.62, 0.9, LOUD_GIRL, NAME],
      [0.8, 0.85, 1, LOUD_GIRL, NAME],
      [
        1.78,
        0.5,
        0.3,
        { pitch: 300, mouth: 1.3, breath: 0.3, effort: 0.5, legato: 0.5 },
        tune('o0.95 o1.3:1.4'),
      ],
    ],
    [],
  ],
  // A chase: running feet, a squeal, a higher one when she is caught, and laughter.
  [
    2.2,
    [
      [0.12, 0.5, 0.8, SQUEAL, tune('i0.9 i1.2:1.4 a1:0.8')],
      [0.82, 0.6, 1, SQUEAL, tune('i1.05 i1.42:1.6 a0.95')],
      [
        1.36,
        0.78,
        0.85,
        { pitch: 330, mouth: 1.36, breath: 0.5, rasp: 0.2, effort: 0.5 },
        tune('a1.25 a1.15 a1.08 a1 a0.9:1.2'),
      ],
    ],
    [[0.02, 7, 0.17, 0.9]],
  ],
  // "Nya, nya, nya-nya, nya-nya": the tune every child teases with, and an indignant "ehh!".
  [
    2.35,
    [
      [0.01, 1.55, 1, TEASE, tune('a1 a1 a0.84 a1.122 a1 a0.84:1.7')],
      [
        1.68,
        0.55,
        0.85,
        { pitch: 290, mouth: 1.3, breath: 0.2, rasp: 0.3, effort: 1, legato: 0.9 },
        tune('e1.2 e1.35 e0.9'),
      ],
    ],
    [],
  ],
];

const HAWKER = { pitch: 236, mouth: 1.04, breath: 0.1, rasp: 0.16, effort: 0.8, legato: 0.8 };
const FISHWIFE = { pitch: 318, mouth: 1.18, breath: 0.12, rasp: 0.2, effort: 1, legato: 0.25 };
const OLD_MAN = { pitch: 138, mouth: 0.97, breath: 0.35, rasp: 0.5, effort: 0.35, legato: 0.85 };
const BAKER_BOY = { pitch: 282, mouth: 1.14, breath: 0.15, rasp: 0.1, effort: 0.7, legato: 0.6 };
const QUICK_CALL: readonly Syllable[] = tune('a1:0.7 i1.12:0.7 a1.34:1.9');
const MORNING_CALL: readonly Syllable[] = tune('o1:0.7 e1.33:1.5');

const VENDORS: readonly (readonly Line[])[] = [
  // "Aaay-ohh", held high, then again, falling away.
  [
    [0.01, 1.05, 0.9, HAWKER, tune('a1:2.2 i1.2:0.6 o1.26:2')],
    [1.18, 1.15, 1, HAWKER, tune('a1.26:2 i1.2:0.6 o0.95:2.4')],
  ],
  // A woman, brisk: three notes up, and the same again with a tail.
  [
    [0.01, 0.62, 0.9, FISHWIFE, QUICK_CALL],
    [0.9, 0.62, 0.9, FISHWIFE, QUICK_CALL],
    [1.62, 0.6, 1, FISHWIFE, tune('a1.34:0.7 e1.12:0.6 o0.9:1.4')],
  ],
  // An old man, tired and hoarse: one long call that only sinks.
  [[0.01, 2.1, 1, OLD_MAN, tune('a1.32:2.6 u1.24:0.8 a1.1:1.6 o0.82:3')]],
  // Bread in the morning: a boy's two short notes, twice, the second time higher.
  [
    [0.01, 0.4, 0.9, BAKER_BOY, MORNING_CALL],
    [0.52, 0.42, 1, { ...BAKER_BOY, pitch: 300 }, MORNING_CALL],
  ],
];

interface Whistle {
  note: number;
  /** Turns of the pea a second. */
  pea: number;
  blasts: readonly (readonly [time: number, seconds: number])[];
}
const WHISTLES: readonly Whistle[] = [
  // A coach: one short blast and one long.
  {
    note: 2450,
    pea: 36,
    blasts: [
      [0.01, 0.24],
      [0.42, 0.85],
    ],
  },
  // A referee, shriller: "stop, stop, stop!".
  {
    note: 3050,
    pea: 47,
    blasts: [
      [0.01, 0.13],
      [0.23, 0.13],
      [0.45, 0.3],
    ],
  },
  // Someone waving traffic on: two short and one long, on a big slow whistle.
  {
    note: 1980,
    pea: 27,
    blasts: [
      [0.01, 0.17],
      [0.29, 0.17],
      [0.6, 0.72],
    ],
  },
];
/** A flagger's, at a sign that turns to stop: one short blast. */
const FLAGGER: Whistle = { note: 2050, pea: 30, blasts: [[0.01, 0.36]] };
/** Those of whoever directs a junction by hand, each blown a little differently every time. */
const ENFORCERS = [
  { note: 2020, pea: 31 },
  { note: 2140, pea: 37 },
  { note: 2230, pea: 28 },
  { note: 1950, pea: 34 },
] as const;
/** One long blast to stop, and two short ones to go. */
const HALTS = [[[0.01, 1.02]], [[0.01, 0.9]]] as const;
const GOES = [
  [
    [0.01, 0.17],
    [0.29, 0.2],
  ],
  [
    [0.01, 0.2],
    [0.33, 0.17],
  ],
] as const;
const byHand = (blasts: readonly Whistle['blasts'][], take: number): Whistle => ({
  ...nth(ENFORCERS, Math.floor(take / BREATHS)),
  blasts: nth(blasts, take % BREATHS),
});

/** A whistle: the pea circling inside shakes the note. */
function blown({ note, pea, blasts }: Whistle, length: number, rand: () => number) {
  const out = buffer(length);
  const air = filter(noise(16384, rand), 'band', 3000, 1.2);
  for (const [time, seconds] of blasts) {
    const turns = Math.round(seconds * pea);
    const blow: Curve = [0, 0, 0.03 / seconds, 1, 1 - 0.06 / seconds, 0.85, 1, 0];
    const pitch: number[] = [];
    const amp: number[] = [];
    for (let k = 0; k <= 2 * turns; k++) {
      const t = k / (2 * turns);
      const breath = at(blow, t);
      const open = k % 2;
      pitch.push(t, (note + 330 * breath + 130 * open) * between(rand, 0.99, 1.01));
      amp.push(t, breath * (open ? 1 : 0.3) * between(rand, 0.85, 1));
    }
    tone(out, time, seconds, pitch, amp, [1, 0.1, 0.05]);
    const hiss = air.subarray(0, Math.floor(seconds * SOUND_RATE));
    mix(
      out,
      hiss.map((v, i) => v * at(blow, i / hiss.length)),
      0.12,
      time * SOUND_RATE,
    );
  }
  return echo(out, [[0.11, 0.12]], 2500, false);
}

export const PLACE_SHOTS = {
  // Sweeping: each stroke scratches faster and ends in a flick.
  broom(rand, take) {
    const broom = nth(BROOMS, take);
    const out = buffer(2.45);
    const ribs = filter(noise(16384, rand), 'band', broom.ribs, 0.6);
    const flick = filter(noise(8192, rand), 'band', broom.tips, 0.8);
    let time = 0.01;
    broom.strokes.forEach(([share, force, pause], k) => {
      const seconds = between(rand, 0.28, 0.36) * share;
      const g = between(rand, 0.75, 1) * force;
      const reach = k % 2 ? 1.15 : 1;
      const stroke: Curve = [0, 0, 0.15, 0.2, 0.75, 0.65, 0.86, 1, 1, 0];
      const length = Math.floor(seconds * SOUND_RATE);
      const grain = swell(length, 45, rand);
      const from = Math.floor(rand() * 8000);
      const scratch = new Float32Array(length);
      for (let i = 0; i < length; i++)
        scratch[i] = ribs[from + i]! * at(stroke, i / length) * (0.15 + grain[i]! ** 2);
      filter(scratch, 'high', [0, 700 * reach, 1, 1700 * reach], 0.7, false);
      mix(out, scratch, 1.6 * g, time * SOUND_RATE);
      crackle(out, time + 0.3 * seconds, 0.7 * seconds, 70, [1800, 7000], 0.5 * g, rand);
      puff(out, flick, time + 0.84 * seconds, 0.008, 0.016, 0.9 * g, rand);
      time += seconds + between(rand, 0.09, 0.15) * pause;
    });
    return out;
  },

  // Cooking.
  pots(rand, take) {
    const { pan, scrapes, rim, board = [], lid, oil } = nth(KITCHENS, take);
    const out = buffer(2.4);
    const clank = filter(noise(8192, rand), 'band', 2200, 0.7);
    for (const [time, g] of pan) {
      knock(out, time, 0.7 * g, PAN, rand, false);
      strike(out, time, 175, 0.03, 0.6 * g, false);
      puff(out, clank, time, 0.0005, 0.004, g, rand);
    }
    const scrape = filter(noise(16384, rand), 'band', 1900, 1.6);
    for (const [time, rise, gain] of scrapes) puff(out, scrape, time, rise, 0.045, gain, rand);
    for (const [time, g] of rim) {
      knock(out, time, 0.45 * g, RIM, rand, false);
      puff(out, clank, time, 0.0004, 0.002, 0.5 * g, rand);
    }
    for (const [time, g] of board) {
      knock(out, time, g, BOARD, rand, false);
      puff(out, clank, time, 0.0004, 0.003, 0.5 * g, rand);
    }
    if (lid)
      // It rocks on the rim, faster and faster until it sits.
      for (let k = 0, time = lid, gap = 0.1; k < 7; k++, time += gap, gap *= 0.72) {
        const g = 0.62 ** k;
        knock(out, time, 0.65 * g, LID, rand, false);
        puff(out, clank, time, 0.0005, 0.004, 0.8 * g, rand);
      }
    if (oil) {
      const [time, seconds, gain] = oil;
      const hiss = filter(noise(Math.floor(seconds * SOUND_RATE), rand), 'band', 4200, 0.5);
      const spit = swell(hiss.length, Math.round(18 * seconds), rand);
      const fry: Curve = [0, 0, 0.06, 1, 0.3, 0.7, 0.8, 0.6, 1, 0];
      mix(
        out,
        hiss.map((v, i) => v * at(fry, i / hiss.length) * (0.4 + 0.6 * spit[i]!)),
        gain,
        time * SOUND_RATE,
      );
      crackle(out, time, 0.95 * seconds, 130 * seconds, [2400, 7800], 1.3 * gain, rand);
    }
    return out;
  },

  // Children playing in the street.
  kids(rand, take) {
    const [length, lines, runs] = nth(CHILDREN, take);
    const out = buffer(length);
    for (const [time, seconds, gain, who, words] of lines)
      replay(out, say(rand, seconds, who, words), time, gain);
    run(out, runs, rand);
    return echo(out, [[0.07, 0.14]], 1700, false);
  },

  // A vendor hawking down the street.
  vendorCall(rand, take) {
    const out = buffer(nth([2.5, 2.4, 2.35, 1.2], take));
    for (const [time, seconds, gain, who, words] of nth(VENDORS, take))
      replay(out, say(rand, seconds, who, words), time, gain);
    return echo(
      out,
      [
        [0.08, 0.16],
        [0.19, 0.1],
      ],
      1500,
      false,
    );
  },

  // A public address chime: three struck bars, each a fourth or so below the last, in a big hall.
  chime() {
    const out = buffer(2.5);
    [880, 659.3, 493.9].forEach((f, k) => {
      for (const [ratio, decay, level] of [
        [1, 0.34, 1],
        [2, 0.2, 0.12],
        [4, 0.07, 0.25],
      ] as const)
        strike(out, 0.01 + 0.42 * k, f * ratio, decay, level, false);
    });
    return room(out, 0.9, 2500, 0.4, false);
  },

  whistle: (rand, take) => blown(nth(WHISTLES, take), nth([1.6, 0.95, 1.6], take), rand),
  flagWhistle: (rand) => blown(FLAGGER, 0.7, rand),
  haltWhistle: (rand, take) => blown(byHand(HALTS, take), 1.3, rand),
  goWhistle: (rand, take) => blown(byHand(GOES, take), 0.8, rand),
} satisfies Record<string, Build>;
