import {
  at,
  between,
  bubble,
  buffer,
  type Build,
  type Curve,
  echo,
  filter,
  mix,
  noise,
  nth,
  puff,
  type Rand,
  resonate,
  SOUND_RATE,
  STEP,
  strike,
  swell,
} from './dsp';
import { cycle, sing } from './music';

/** The two resonances of each vowel, in Hz, in a grown man's mouth. "m" hums through the nose. */
const VOWELS = {
  a: [740, 1180],
  e: [530, 1750],
  i: [340, 2150],
  o: [500, 920],
  u: [360, 830],
  m: [270, 1050],
} as const;
type Vowel = keyof typeof VOWELS;

/** A vowel ("-" is a rest), semitones from the speaker's own pitch, seconds, and how loud. */
export type Syllable = readonly [vowel: Vowel | '-', note: number, seconds: number, loud?: number];

/** The bare throat of a man and of a woman, a cycle each: the higher voice needs fewer harmonics. */
export const throats = () =>
  [44, 24].map((top) => cycle(Array.from({ length: top }, (_, h) => (h + 1) ** -1.05))) as [
    Float32Array,
    Float32Array,
  ];

interface Speaker {
  /** Behind the others, in seconds. */
  late?: number;
  /** How far each syllable may stray from its time, in seconds. */
  loose?: number;
  /** Air in the voice. */
  breath?: number;
  /** How much syllables run together, 0 to 1. */
  legato?: number;
}

/** Adds one person saying `words`: the bare throat, without the mouth. */
export function recite(
  out: Float32Array,
  throat: Float32Array,
  words: readonly Syllable[],
  pitch: number,
  gain: number,
  rand: Rand,
  { late = 0, loose = 0, breath = 0.3, legato = 0.15 }: Speaker = {},
): void {
  const n = out.length;
  const rate = SOUND_RATE / STEP;
  let j = Math.floor(late * SOUND_RATE) % n;
  let p = 1024 * rand();
  let note = 0;
  let level = 0;
  let drift = 0;
  // The breath: a plain random sequence of its own, which is good enough for air.
  let air = Math.floor(rand() * 2 ** 31);
  let end = 0;
  let s = 0;
  words.forEach(([vowel, goal, seconds, loud = 1], w) => {
    end += seconds;
    const stray = w === words.length - 1 ? 0 : loose * (rand() - 0.5);
    const first = s;
    const last = Math.round((end + stray) * rate);
    // Lips and tongue nearly close between syllables, but not around a hum.
    const hums = vowel === 'm' || words[w + 1]?.[0] === 'm';
    const shut = hums ? 0.8 : legato + (1 - legato) * between(rand, 0.05, 0.4);
    // An open "a" carries further than an "i" or "u"; a hum hardly carries at all.
    const carry = vowel === '-' ? 0 : (VOWELS[vowel][0] / 740) ** (vowel === 'm' ? 1.7 : 0.7);
    const held = loud * carry * between(rand, 0.8, 1);
    if (level < 0.05) note = goal - 1;
    for (; s < last; s++) {
      if (vowel === '-' && level < 1e-4) {
        // Never quite nothing: filters crawl on the vanishing numbers that true silence leaves.
        out[j]! += 1e-9;
        j = (j + STEP) % n;
        continue;
      }
      if (vowel !== '-') note += (goal - note) * 0.05;
      drift += (2 * rand() - 1 - drift) * 0.05;
      const step = ((pitch * 2 ** ((note + 2.5 * drift) / 12)) / SOUND_RATE) * 1024;
      const target =
        vowel === '-'
          ? 0
          : s > last - 0.035 * rate
            ? held * shut
            : held * (1 - (0.25 * (s - first)) / (last - first));
      const slope = ((target - level) * (target > level ? 0.09 : 0.06)) / STEP;
      for (let i = STEP; i > 0; i--) {
        const q = p | 0;
        const tone = throat[q]! + (throat[q + 1]! - throat[q]!) * (p - q);
        air = (Math.imul(air, 1664525) + 1013904223) | 0;
        out[j]! += (tone + breath * air * 2 ** -31) * level * gain;
        level += slope;
        p += step;
        if (p >= 1024) p -= 1024;
        if (++j === n) j = 0;
      }
    }
  });
}

/** Voices that say the same `words`, from the start of `x`, through a mouth `size` times a man's. */
export function speak(
  x: Float32Array,
  words: readonly Syllable[],
  size: number,
  bright: number,
  loop = true,
): Float32Array {
  const total = x.length / SOUND_RATE;
  const curves: [number[], number[]] = [[], []];
  let time = 0;
  for (const [vowel, , seconds] of words) {
    if (vowel !== '-') {
      const [low, high] = VOWELS[vowel];
      // The jaw opens into each vowel.
      curves[0].push(time / total, low * size * 0.72);
      curves[0].push((time + 0.3 * seconds) / total, low * size);
      curves[0].push((time + 0.8 * seconds) / total, low * size);
      curves[1].push((time + 0.25 * seconds) / total, high * size);
      curves[1].push((time + 0.75 * seconds) / total, high * size);
    }
    time += seconds;
  }
  return resonate(
    x,
    [
      [curves[0], 4, 1],
      [curves[1], 5.5, 0.35 + 0.45 * bright],
      [2700 * size, 4, 0.08 + 0.3 * bright],
    ],
    0.03,
    loop,
  );
}

/**
 * Turns a handful of voices into a multitude: adds `copies` of `x`, each up to `late` seconds behind
 * and drifting in time, so that it is never quite in tune or in step with the rest.
 */
export function many(
  x: Float32Array,
  copies: number,
  late: number,
  dull: number,
  rand: Rand,
  loop = true,
): Float32Array {
  const n = x.length;
  const far = filter(x.slice(), 'low', dull, 0.6, loop);
  const waves = Math.max(1, Math.round((0.5 * n) / SOUND_RATE));
  for (let k = 0; k < copies; k++) {
    const behind = (late * (k + rand())) / copies;
    const sway = swell(n, waves, rand);
    const gain = between(rand, 0.55, 0.85);
    for (let i = 0; i < n; i++) {
      let p = i - (behind + 0.014 * sway[i]!) * SOUND_RATE;
      if (p < 0) {
        if (!loop) continue;
        p += n;
      }
      const q = p | 0;
      const v = far[q]!;
      x[i]! += gain * (v + (far[q + 1 === n ? 0 : q + 1]! - v) * (p - q));
    }
  }
  return x;
}

/**
 * A prayer said by heart, squeezed into `seconds`: nearly one note, rising a little on the stressed
 * vowels (capitals) and sinking before each breath (","). ":" draws a vowel out.
 */
function prayer(line: string, seconds: number): Syllable[] {
  const words = [...line.matchAll(/([a-z])(:?)|,/gi)].map((match): Syllable => {
    const [, letter, long] = match;
    if (!letter) return ['-', 0, 1.3];
    const stressed = letter !== letter.toLowerCase();
    const rest = line.slice(match.index + match[0].length);
    const sinks = rest === '' || rest[0] === ',' ? -2.5 : /^[a-z]:?(,|$)/i.test(rest) ? -0.8 : 0;
    return [
      letter.toLowerCase() as Vowel,
      (stressed ? 1.3 : 0) + sinks,
      (stressed ? 1.2 : 0.95) + (long ? 0.9 : 0),
      stressed ? 1 : 0.7,
    ];
  });
  const scale = seconds / words.reduce((sum, [, , length]) => sum + length, 0);
  return words.map(([vowel, note, length, loud]) => [vowel, note, length * scale, loud]);
}

/** Talk: a clip of random syllables, about five a second, that ends in silence. */
function talk(
  throat: Float32Array,
  pitch: number,
  size: number,
  syllables: number,
  rand: Rand,
): Float32Array {
  const words: Syllable[] = Array.from({ length: syllables }, (_, k) => [
    (['a', 'a', 'a', 'i', 'o', 'e', 'u'] as const)[Math.floor(7 * rand())]!,
    between(rand, -1.5, 2.5) - (3 * k) / syllables,
    between(rand, 0.14, 0.24),
    between(rand, 0.6, 1),
  ]);
  words.push(['-', 0, 0.2]);
  const clip = buffer(words.reduce((sum, [, , seconds]) => sum + seconds, 0.01));
  recite(clip, throat, words, pitch, 1, rand);
  return speak(clip, words, size, 0.4, false);
}

/** A slow processional tune of our own in F, two verses of four bars: `[note, beats, …]`, 0 rests. */
const PROCESSIONAL = [
  [
    [60, 1, 65, 1.5, 64, 0.5, 67, 1],
    [69, 2, 62, 1.5, 0, 0.5],
    [62, 1, 70, 1.5, 69, 0.5, 64, 1],
    [65, 3.25, 0, 0.75],
  ].flat(),
  [
    [69, 1, 70, 1.5, 69, 0.5, 67, 1],
    [72, 2, 69, 1.5, 0, 0.5],
    [70, 1, 67, 1.5, 65, 0.5, 64, 1],
    [65, 3.25, 0, 0.75],
  ].flat(),
];
const PROCESSIONAL_VOWELS = ['aeiaao-oeiaa-', 'oaeiao-aeioa-'];

/** The halves of a prayer: the leader's, when the crowd comes in on it, and how long they take. */
const ROSARY = [
  {
    lead: 'aiO:aIa,aUoaAia,oEaiaO:ai,eAoaaIo:',
    led: 3.75,
    turn: 3.72,
    answer: 'AaaIa,iAoiO:,iaAaioOaaA:a,aoAiaOaaAoaaI:o',
    answered: 4.75,
  },
  {
    lead: 'oaIaeO:,iAaoIa,aoEiaA:oa,iaOaiaE:a,oAi:a',
    led: 4.3,
    turn: 4.27,
    answer: 'aOiaA:,iaoEaAaoI:a,oaAiaeOaaIoaA:o,aIoA:',
    answered: 4.2,
  },
];

/** What the priest reads: `[words, seconds, the pause after them]`. In one, the crowd responds. */
const READINGS: readonly {
  lines: readonly (readonly [words: string, seconds: number, pause: number])[];
  /** When somebody coughs. */
  cough: number;
  /** When the crowd responds. */
  response?: number;
}[] = [
  {
    lines: [
      ['aAio:eaOaI:a', 2.35, 0.85],
      ['iaOaaEia,oaAi:o', 3, 0.95],
      ['aoIaA:e', 1.4, 0.75],
    ],
    cough: 6.72,
  },
  {
    lines: [
      ['aiOaeA:a,ioaEaoIa,aOaiaeA:o', 5.3, 0.75],
      ['oAiE:a', 1.15, 2.1],
    ],
    cough: 5.6,
    response: 7.4,
  },
];

/** Adds everyone saying `words`, men and women, on one low note: in step but never exactly. */
function respond(out: Float32Array, words: readonly Syllable[], gain: number, rand: Rand): void {
  const [deep, high] = throats();
  for (const [throat, size, pitches] of [
    [deep, 1, [98, 104, 110, 117]],
    [high, 1.16, [185, 194, 204, 212]],
  ] as const) {
    const side = new Float32Array(out.length);
    for (const pitch of pitches)
      recite(side, throat, words, pitch, between(rand, 0.7, 1), rand, {
        late: 0.09 * rand(),
        loose: 0.05,
        breath: 0.25,
        legato: 0.25,
      });
    mix(out, many(speak(side, words, size, 0.12), 4, 0.13, 1100, rand), gain);
  }
}

/** A `hand` on the skin of a drum. */
function drum(out: Float32Array, hand: Float32Array, time: number, gain: number, rand: Rand): void {
  strike(out, time, 92, 0.11, 0.9 * gain);
  strike(out, time, 171, 0.05, 0.4 * gain);
  puff(out, hand, time, 0.003, 0.014, 0.4 * gain, rand);
}

/** Prayers and crowds of a Marian fiesta, on the river and in the streets. */
export const DEVOTION_LOOPS = {
  // Thousands of people outdoors: talk upon talk until only a low roar is left, which swells and
  // sinks, and out of it a few voices close by.
  throng(rand) {
    const near = buffer(8);
    const n = near.length;
    const [deep, high] = throats();
    const clips = [98, 112, 121, 135, 104, 128, 146, 196, 214, 238, 205, 262].map((pitch, k) =>
      talk(pitch > 165 ? high : deep, pitch, pitch > 165 ? 1.17 : 1, 4 + (k % 5), rand),
    );
    const far = new Float32Array(n);
    for (let k = 0; k < 120; k++)
      mix(far, clips[k % 12]!, between(rand, 0.4, 1), ((k + rand()) / 120) * n);
    many(filter(far, 'low', 620, 0.5), 3, 0.9, 480, rand);
    // What is further off than any single voice: the breath of the whole crowd, on "oh" and "ah".
    const roar = resonate(noise(n, rand), [
      [150, 0.8, 1],
      [330, 1.3, 1],
      [560, 1.6, 0.35],
    ]);
    filter(roar, 'low', 750, 0.6);
    const waves = swell(n, 4, rand);
    const stir = swell(n, 26, rand);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const surge = 0.7 + 0.45 * waves[i]!;
      out[i] = surge * (1.1 * far[i]! + (0.75 + 0.35 * stir[i]!) * roar[i]! * 1.4);
    }
    for (const [clip, time, gain] of [
      [8, 0.6, 0.8],
      [2, 1.7, 1],
      [10, 3.2, 0.6],
      [5, 4.4, 0.9],
      [11, 5.6, 0.7],
      [0, 6.7, 0.9],
    ] as const)
      mix(near, clips[clip]!, gain, time * SOUND_RATE);
    mix(out, filter(near, 'low', 1500, 0.6), 1.7);
    return filter(out, 'high', 70);
  },

  // The rosary: a woman leads with her half of the prayer, and before she is quite done everyone
  // answers with the other half, on one low note, in step but never exactly.
  rosary(rand, take) {
    const out = buffer(9);
    const said = nth(ROSARY, take);
    const [, high] = throats();
    const lead: Syllable[] = [...prayer(said.lead, said.led), ['-', 0, 9 - said.led]];
    const leader = new Float32Array(out.length);
    recite(leader, high, lead, 196, 1, rand, { breath: 0.4 });
    mix(out, speak(leader, lead, 1.16, 0.45), 1.1);
    const answer: Syllable[] = [
      ['-', 0, said.turn],
      ...prayer(said.answer, said.answered),
      ['-', 0, 9 - said.turn - said.answered],
    ];
    const sibilants = filter(noise(8192, rand), 'band', 4300, 1.1);
    respond(out, answer, 0.42, rand);
    // Hundreds of tongues on the same "s".
    let time = 0;
    answer.forEach(([vowel, , seconds], k) => {
      if (vowel !== '-' && k % 4 === 2)
        for (let person = 0; person < 4; person++)
          puff(out, sibilants, time + 0.09 * rand(), 0.02, 0.022, 0.13, rand);
      time += seconds;
    });
    mix(out, filter(noise(out.length, rand), 'band', 380, 0.5), 0.05);
    return filter(echo(out, [[0.083, 0.16]], 1200), 'high', 80);
  },

  // Devotees singing as they walk: a plain tune with nothing to hold it together, women over men an
  // octave down, each in their own time and near enough in tune, and their feet on the street.
  devotees(rand, take) {
    const beat = 0.6;
    const out = buffer(16 * beat);
    const tune = nth(PROCESSIONAL, take);
    const [deep, high] = throats();
    const words = [...nth(PROCESSIONAL_VOWELS, take)].map((vowel, k): Syllable => [
      vowel as Vowel | '-',
      0,
      tune[2 * k + 1]! * beat,
    ]);
    for (const [throat, size, down, gains] of [
      [high, 1.16, 0, [1, 0.85, 0.75, 0.6]],
      [deep, 1, 12, [1, 0.9, 0.7]],
    ] as const) {
      const side = new Float32Array(out.length);
      for (const gain of gains)
        sing(side, throat, tune, beat, gain, rand, {
          late: between(rand, 0.02, 0.28),
          down,
          miss: 0.3,
          shake: between(rand, 0.1, 0.35),
          scoop: between(rand, 0.8, 2.4),
          breath: 0.12,
        });
      mix(out, many(speak(side, words, size, 0.3), 4, 0.24, 1500, rand), down ? 0.95 : 0.8);
    }
    const sole = filter(noise(8192, rand), 'band', 380, 0.7);
    const grit = filter(noise(8192, rand), 'band', 2100, 0.6);
    for (let k = 0; k < 72; k++) {
      // Two steps to three beats, more or less.
      const time = (k * 16 * beat) / 72 + 0.12 * rand();
      const g = between(rand, 0.2, 0.8);
      puff(out, sole, time, 0.006, 0.022, 2.4 * g, rand);
      puff(out, grit, time + 0.02, 0.02, 0.03, 0.6 * g, rand);
    }
    mix(out, filter(noise(out.length, rand), 'band', 420, 0.5), 0.25);
    return filter(echo(out, [[0.094, 0.14]], 1300), 'high', 85);
  },

  // Three long boats, twenty paddles each: the blades go in together, the men grunt on the pull, the
  // water boils past and drips off. The boats keep one stroke, but not to the instant: a hand drum
  // gives it, and every other time a caller, "ho-oy", as the paddles come forward.
  paddles(rand) {
    const stroke = 1.4;
    const strokes = 6;
    const out = buffer(strokes * stroke);
    const n = out.length;
    const [deep] = throats();
    const spray = filter(noise(16384, rand), 'band', 950, 0.5);
    const swirl = filter(noise(16384, rand), 'band', 430, 0.7);
    const pull = [0, 1, 2].map(() => {
      const clip = buffer(1.35);
      for (let k = 0; k < 20; k++) {
        const time = 0.03 + 0.05 * (rand() + rand());
        puff(clip, spray, time, 0.004, between(rand, 0.012, 0.035), between(rand, 0.12, 0.3), rand);
        bubble(clip, time + 0.02, between(rand, 230, 760), between(rand, 0.03, 0.11));
        bubble(clip, 0.72 + 0.5 * rand(), between(rand, 800, 2100), 0.05 * rand());
      }
      for (let k = 0; k < 7; k++)
        puff(clip, swirl, 0.1 + 0.06 * k, 0.09, 0.05, between(rand, 0.25, 0.6), rand);
      const words: Syllable[] = [
        ['-', 0, 0.09],
        ['o', 1, 0.08],
        ['a', -2, 0.12, 0.8],
        ['-', -4, 1.06],
      ];
      const throatful = buffer(1.35);
      for (const pitch of [92, 103, 112, 124, 137])
        recite(throatful, deep, words, pitch * between(rand, 0.96, 1.04), 1, rand, {
          loose: 0.05,
          breath: 0.9,
          legato: 1,
        });
      const grunt = many(speak(throatful, words, 1, 0.05, false), 4, 0.07, 800, rand, false);
      return mix(clip, grunt, 0.34);
    });
    for (let k = 0; k < strokes; k++)
      for (const [boat, behind, gain] of [
        [0, 0.02, 1],
        [1, 0.13, 0.6],
        [2, 0.27, 0.42],
      ] as const) {
        const time = k * stroke + behind + 0.03 * rand();
        mix(out, pull[(k + boat) % 3]!, gain * between(rand, 0.85, 1.1), time * SOUND_RATE);
      }
    const hand = filter(noise(8192, rand), 'band', 420, 0.8);
    for (let k = 0; k < strokes; k++) {
      drum(out, hand, k * stroke + 0.03, 1, rand);
      drum(out, hand, (k + 0.72) * stroke, 0.35, rand);
    }
    const calls: Syllable[] = [0, 1, 2].flatMap((k): Syllable[] => [
      ['-', 0, 0.72],
      ['o', k === 1 ? 4 : 2, 0.52],
      ['i', k === 1 ? 1 : -1, 0.2, 0.7],
      ['-', 0, 2 * stroke - 1.44],
    ]);
    const caller = new Float32Array(n);
    recite(caller, deep, calls, 147, 1, rand, { breath: 0.2, legato: 0.8 });
    mix(out, filter(echo(speak(caller, calls, 1, 0.3), [[0.12, 0.2]], 1100), 'low', 1700), 0.75);
    const river = filter(noise(n, rand), 'band', 520, 0.6);
    const eddy = swell(n, 70, rand);
    const calm = swell(n, 5, rand);
    for (let i = 0; i < n; i++) out[i]! += river[i]! * (0.05 + 0.13 * eddy[i]! * calm[i]!);
    for (let k = 0; k < 60; k++)
      bubble(out, strokes * stroke * rand(), between(rand, 380, 1500), 0.07 * rand());
    return filter(filter(out, 'low', 3200, 0.6), 'high', 85);
  },

  // Mass in the plaza: the priest over horn loudspeakers, which have no bass and little top, his
  // words coming back off the buildings, and a crowd keeping quiet until it is time to respond.
  openMass(rand, take) {
    const out = buffer(9.4);
    const n = out.length;
    const { lines, cough, response } = nth(READINGS, take);
    const [deep, high] = throats();
    const words: Syllable[] = [
      ['-', 0, 0.1],
      ...lines.flatMap(([line, seconds, pause]): Syllable[] => [
        ...prayer(line, seconds),
        ['-', 0, pause],
      ]),
    ];
    const priest = new Float32Array(n);
    recite(priest, deep, words, 122, 1, rand, { breath: 0.12 });
    const said = speak(priest, words, 1, 0.8);
    const tongue = filter(noise(8192, rand), 'band', 2600, 1);
    let time = 0;
    for (const [vowel, , seconds] of words) {
      if (vowel !== '-' && rand() < 0.5)
        puff(said, tongue, time - 0.01, 0.012, 0.014, between(rand, 0.1, 0.35), rand);
      time += seconds;
    }
    const horn = filter(filter(said, 'high', 330), 'low', 2300, 0.7);
    for (let i = 0; i < n; i++) horn[i] = Math.tanh(1.3 * horn[i]!);
    echo(
      horn,
      [
        [0.19, 0.42],
        [0.37, 0.22],
        [0.61, 0.11],
      ],
      1500,
    );
    mix(out, horn);
    // The crowd: a hush, a word here and there, a cough.
    const hush = filter(noise(n, rand), 'band', 360, 0.5);
    const stir = swell(n, 9, rand);
    for (let i = 0; i < n; i++) out[i]! += hush[i]! * (0.12 + 0.08 * stir[i]!);
    const people = new Float32Array(n);
    const clips = [112, 208, 131, 226].map((pitch, k) =>
      talk(k % 2 ? high : deep, pitch, k % 2 ? 1.17 : 1, 4 + k, rand),
    );
    for (let k = 0; k < 28; k++)
      mix(people, clips[k % 4]!, between(rand, 0.2, 0.7), ((k + rand()) / 28) * n);
    mix(out, filter(people, 'low', 520, 0.6), 0.16);
    const throat = filter(noise(8192, rand), 'band', 620, 1);
    puff(out, throat, cough, 0.006, 0.035, 0.3, rand);
    puff(out, throat, cough + 0.23, 0.006, 0.045, 0.22, rand);
    if (response !== undefined) {
      const reply = buffer(2);
      respond(reply, [...prayer('AiaO:a', 1.5), ['-', 0, 0.5]], 0.3, rand);
      mix(out, reply, 1, response * SOUND_RATE);
    }
    return filter(out, 'high', 100);
  },
} satisfies Record<string, Build>;

export const DEVOTION_SHOTS = {
  // "Ee-ah!": one person calls it out, climbing, and the whole crowd throws it back and goes on
  // cheering. A man; then a woman, who draws it out and leaps higher, to a crowd of mostly women;
  // then an older man, short and hoarse, whose crowd is on him at once, larger and longer.
  viva(rand, take) {
    const out = buffer(2.5);
    const [deep, high] = throats();
    const { voice, pitch, body, breath, ee, ah, leap } = nth(
      [
        { voice: deep, pitch: 208, body: 1.04, breath: 0.25, ee: 0.21, ah: 0.46, leap: 4.5 },
        { voice: high, pitch: 322, body: 1.2, breath: 0.2, ee: 0.36, ah: 0.5, leap: 7 },
        { voice: deep, pitch: 156, body: 1, breath: 0.6, ee: 0.14, ah: 0.3, leap: 3 },
      ],
      take,
    );
    // When the crowd answers, how high it leaps, how long it goes on and how far it straggles.
    const [start, up, long, late, roars] = nth(
      [
        [1, 4, 1, 0.12, 0.8],
        [1.08, 5.5, 1, 0.12, 0.6],
        [0.62, 3, 1.3, 0.2, 1],
      ] as const,
      take,
    );
    const [men, women] = nth(
      [
        [
          [165, 182, 196, 214, 178],
          [290, 318, 345, 372],
        ],
        [
          [170, 188, 205],
          [284, 306, 330, 352, 381, 420],
        ],
        [
          [138, 149, 160, 171, 186, 197],
          [262, 288, 311],
        ],
      ] as const,
      take,
    );
    const call: Syllable[] = [
      ['-', 0, 0.02],
      ['i', 0, ee],
      ['a', leap, ah],
      ['-', 0, 2.48 - ee - ah],
    ];
    const caller = new Float32Array(out.length);
    recite(caller, voice, call, pitch, 1, rand, { breath, legato: 0.5 });
    const alone = speak(caller, call, body, 0.8, false);
    mix(out, echo(alone, [[0.11, 0.16]], 1500, false), 0.9);
    for (const [throat, size, pitches] of [
      [deep, 1.04, men],
      [high, 1.2, women],
    ] as const) {
      const side = new Float32Array(out.length);
      const shape: Syllable[] = [
        ['-', 0, start],
        ['i', 0, 0.2],
        ['a', up, 2.3 - start],
      ];
      for (const pitch of pitches) {
        const held = between(rand, 0.36, 0.6) * long;
        const cheer = between(rand, 0.35, 0.5) * long;
        const words: Syllable[] = [
          ['-', 0, start],
          ['i', 0, 0.2],
          ['a', up, held],
          ['-', 0, 0.06],
          ['a', between(rand, 2, 6), 0.55 * cheer, 0.42],
          ['a', between(rand, -3, 1), 0.45 * cheer, 0.25],
          ['-', 0, 2.24 - start - held - cheer],
        ];
        recite(side, throat, words, pitch, between(rand, 0.7, 1), rand, {
          late: 0.06 * rand(),
          loose: 0.04,
          breath: 0.4,
          legato: 0.35,
        });
      }
      mix(out, many(speak(side, shape, size, 0.45, false), 5, late, 1900, rand, false), 0.3);
    }
    // The crowd behind them, too many to hear apart.
    const roar = resonate(
      noise(out.length, rand),
      [
        [480, 1.4, 1],
        [900, 1.6, 0.8],
        [1700, 1.5, 0.25],
      ],
      0,
      false,
    );
    const swells: Curve = nth(
      [
        [0, 0, 0.4, 0, 0.5, 0.35, 0.58, 1, 0.7, 0.75, 1, 0],
        [0, 0, 0.43, 0, 0.53, 0.35, 0.62, 1, 0.74, 0.7, 1, 0],
        [0, 0, 0.25, 0, 0.34, 0.5, 0.42, 0.9, 0.52, 0.7, 0.68, 1, 1, 0],
      ],
      take,
    );
    for (let i = 0; i < roar.length; i++) out[i]! += roars * roar[i]! * at(swells, i / roar.length);
    return out;
  },

  // "Ah-men": a congregation says it, low and unhurried, humming from one syllable into the next.
  // Another one, mostly women, sings it: a held note, and up a tone for a longer one.
  amen(rand, take) {
    const out = buffer(nth([1.8, 2.3], take));
    const [deep, high] = throats();
    const words = nth<Syllable[]>(
      [
        [
          ['-', 0, 0.02],
          ['a', 0, 0.58],
          ['m', -0.5, 0.13],
          ['e', -2, 0.5, 0.95],
          ['m', -2.5, 0.2],
          ['-', 0, 0.37],
        ],
        [
          ['-', 0, 0.02],
          ['a', 0, 0.62],
          ['m', 0.5, 0.12],
          ['e', 2, 0.84],
          ['m', 2, 0.3],
          ['-', 2, 0.4],
        ],
      ],
      take,
    );
    const [men, women] = nth(
      [
        [
          [96, 104, 110, 118, 125],
          [186, 197, 208, 221],
        ],
        [
          [145, 147],
          [289, 292, 294, 297, 301],
        ],
      ] as const,
      take,
    );
    for (const [throat, size, pitches] of [
      [deep, 1, men],
      [high, 1.16, women],
    ] as const) {
      const side = new Float32Array(out.length);
      for (const pitch of pitches)
        recite(side, throat, words, pitch, between(rand, 0.7, 1), rand, {
          late: 0.08 * rand(),
          loose: 0.06,
          breath: 0.35,
          legato: 0.5,
        });
      mix(out, many(speak(side, words, size, 0.15, false), 5, 0.12, 1200, rand, false), 0.4);
    }
    return echo(
      out,
      [
        [0.07, 0.18],
        [0.15, 0.1],
      ],
      1100,
      false,
    );
  },

  // Altar bells: four little brass bells on one handle, shaken three times, the last left to ring.
  handbells(rand) {
    const out = buffer(2.2);
    const bells = [1480, 1865, 2217, 2794].map((f) => {
      const ring = buffer(1);
      for (const [ratio, decay, level] of [
        [1, 0.2, 1],
        [1.004, 0.19, 0.6],
        [2.62, 0.09, 0.55],
        [4.4, 0.035, 0.25],
      ] as const)
        if (f * ratio < 9500) strike(ring, 0, f * ratio, decay, level, false);
      return ring;
    });
    for (const [start, shakes] of [
      [0.01, 5],
      [0.57, 5],
      [1.13, 6],
    ] as const)
      for (let k = 0; k < shakes; k++)
        for (const bell of bells) {
          // The clappers swing together, but each lands when it lands.
          const time = start + 0.072 * k + 0.035 * rand();
          const g = between(rand, 0.45, 1) * (1 - 0.09 * k);
          const tail = Math.floor((2.2 - time) * SOUND_RATE);
          mix(out, bell.subarray(0, tail), g, time * SOUND_RATE);
        }
    return out;
  },
} satisfies Record<string, Build>;
