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
  puff,
  type Rand,
  SOUND_RATE,
  strike,
  swell,
  tone,
  voice,
} from './dsp';

const TAU = 2 * Math.PI;

/** The two resonances that make each vowel, in Hz, in a grown man's mouth. */
const VOWELS = {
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

/** One phrase as a clip of its own: wordless syllables, closed off by lips and tongue. */
function say(rand: Rand, seconds: number, who: Speaker, words: readonly Syllable[]): Float32Array {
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
  // No throat holds a note still: it trembles about five times a second and drifts.
  const steps = Math.ceil(seconds * 28);
  const phase = TAU * rand();
  const live: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const waver = 0.012 * Math.sin((TAU * 5.3 * seconds * k) / steps + phase);
    live.push(k / steps, at(melody, k / steps) * (1 + waver + 0.02 * (rand() - 0.5)));
  }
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
function replay(out: Float32Array, clip: Float32Array, time: number, gain: number, rate = 1): void {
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
function crackle(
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
function knock(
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

/** What is heard around homes, schools and shops. */
export const PLACE_LOOPS = {
  // A house from the street: a radio announcer behind the wall, two people talking low, and now and
  // then a spoon on a plate or a door pulled shut.
  homes(rand) {
    const out = buffer(6);
    const n = out.length;
    const radio = buffer(6);
    let time = 0;
    for (const syllables of [9, 6, 10, 4]) {
      const clip = chat(rand, { pitch: 128, mouth: 1, rasp: 0.05 }, syllables, 5.9);
      replay(radio, clip, time, 1);
      time += clip.length / SOUND_RATE + between(rand, 0.1, 0.22);
    }
    // A small loudspeaker has no bass, and the wall then takes off the top.
    filter(filter(radio, 'high', 260), 'low', 560, 0.6);
    const talk = buffer(6);
    replay(talk, chat(rand, { pitch: 205, mouth: 1.17, breath: 0.3 }, 5, 4.6), 0.5, 1);
    replay(talk, chat(rand, { pitch: 112, mouth: 1, breath: 0.3 }, 4, 4.3), 1.95, 1);
    replay(talk, chat(rand, { pitch: 198, mouth: 1.17, breath: 0.3 }, 6, 4.8), 3.7, 0.8);
    mix(out, radio, 1.1);
    mix(out, filter(room(talk, 0.3, 1000, 0.8), 'low', 1100, 0.6), 0.55);
    for (const [t, g] of [
      [3.05, 0.07],
      [3.27, 0.045],
      [3.4, 0.06],
      [5.5, 0.035],
    ] as const)
      knock(out, t, g, PLATE, rand);
    // The latch, then the door in its frame.
    strike(out, 5.02, 1350, 0.004, 0.08);
    knock(
      out,
      5.06,
      0.12,
      [
        [92, 0.045, 1],
        [205, 0.03, 0.7],
        [480, 0.012, 0.4],
      ],
      rand,
    );
    return mix(out, filter(noise(n, rand), 'band', 320, 0.5), 0.02);
  },

  // A school yard at recess: children call, chatter and laugh near and far, and some run past.
  schoolyard(rand) {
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
      say(rand, 0.62, kid(400, 0.6), [
        ['e', 1.15, 1],
        ['i', 0.95, 1.6],
      ]),
      say(rand, 0.75, kid(370, 0.5), [
        ['a', 0.95, 1],
        ['o', 1.22, 1.8],
      ]),
      say(rand, 0.5, kid(430, 0.8), [
        ['a', 1.1, 1],
        ['a', 0.85, 1],
      ]),
      chat(rand, kid(330), 6, 5.8),
      chat(rand, kid(300), 5, 5.2),
      chat(rand, kid(350), 7, 6.2),
      chat(rand, kid(285), 4, 5),
      laugh(390, 6),
      laugh(340, 5),
    ];
    const far = babble(buffer(6), clips, 44, 0.5, rand);
    babble(near, clips, 13, 1, rand);
    // The far side of the yard comes back off the classroom walls.
    room(filter(far, 'low', 2600, 0.6), 0.7, 2000, 0.9);
    // Shouting puts little into the lowest note.
    const out = filter(mix(near, far, 0.42), 'high', 420);
    const sole = filter(noise(8192, rand), 'band', 420, 0.7);
    const grit = filter(noise(8192, rand), 'band', 2400, 0.6);
    for (const [start, paces, gap, level] of [
      [0.4, 10, 0.235, 0.8],
      [3.7, 12, 0.22, 0.55],
    ] as const)
      for (let k = 0; k < paces; k++) {
        const g = level * Math.sin((Math.PI * (k + 0.7)) / (paces + 0.4)) * between(rand, 0.7, 1);
        const time = start + (k + 0.1 * rand()) * gap;
        strike(out, time, 120, 0.014, 0.5 * g);
        puff(out, sole, time, 0.002, 0.012, 1.3 * g, rand);
        puff(out, grit, time + 0.012, 0.006, 0.018, 0.5 * g, rand);
      }
    return out;
  },

  // A lesson through open windows: the teacher says a phrase, and the class sings it back.
  lesson(rand) {
    const out = buffer(6);
    for (const [start, words] of [
      [
        0.05,
        [
          ['a', 1, 1],
          ['i', 1.2, 1],
          ['a', 1.2, 1],
          ['o', 0.94, 1.7],
        ],
      ],
      [
        3,
        [
          ['o', 1, 0.9],
          ['a', 1.2, 1],
          ['e', 1, 0.9],
          ['i', 1.2, 1],
          ['a', 0.94, 1.8],
        ],
      ],
    ] as const satisfies readonly (readonly [number, readonly Syllable[]])[]) {
      const teacher = { pitch: 212, mouth: 1.17 };
      replay(out, say(rand, 1.02, teacher, words), start, 0.75);
      // Children drag what they recite, and never start quite together.
      for (const pitch of [272, 290, 305, 318]) {
        const pupil = { pitch, mouth: between(rand, 1.28, 1.4), breath: 0.2, legato: 0.15 };
        const clip = say(rand, 1.42, pupil, words);
        for (let k = 0; k < 4; k++)
          replay(out, clip, start + 1.2 + 0.07 * rand(), 0.3, between(rand, 0.95, 1.06));
      }
    }
    // Someone shifts a chair.
    const scrape = filter(noise(8192, rand), 'band', 620, 3);
    puff(out, scrape, 2.8, 0.05, 0.05, 0.25, rand);
    mix(out, filter(noise(out.length, rand), 'band', 400, 0.5), 0.02);
    return filter(filter(room(out, 0.35, 1400, 0.9), 'low', 1700, 0.6), 'high', 170);
  },

  // A wet market: vendors call over the haggling, cleavers chop, bags rustle, a scale clanks.
  market(rand) {
    const near = buffer(6);
    const who = (pitch: number, legato = 0): Speaker => ({
      pitch,
      mouth: pitch > 165 ? 1.17 : 1,
      rasp: 0.18,
      effort: 0.6,
      legato,
    });
    const clips = [
      say(rand, 0.85, who(265, 0.6), [
        ['a', 1, 1],
        ['i', 1.2, 0.7],
        ['o', 0.95, 1.5],
      ]),
      say(rand, 0.7, who(190, 0.4), [
        ['e', 1.1, 0.6],
        ['a', 1.1, 0.6],
        ['a', 0.9, 1.4],
      ]),
      chat(rand, who(225), 7, 6),
      chat(rand, who(118), 8, 5.8),
      chat(rand, who(210), 5, 5.4),
      chat(rand, who(140), 6, 6),
      chat(rand, who(245), 9, 6.4),
      chat(rand, who(128), 5, 5),
    ];
    const far = babble(buffer(6), clips, 46, 0.5, rand);
    babble(near, clips, 17, 0.9, rand);
    // Two cleavers on wooden boards, each in its own bursts.
    const chop = filter(noise(8192, rand), 'band', 1700, 0.6);
    for (const [start, chops, gap, level] of [
      [0.4, 5, 0.19, 0.7],
      [2.1, 3, 0.27, 0.55],
      [3.9, 7, 0.165, 0.75],
      [1.35, 6, 0.2, 0.25],
      [5.2, 4, 0.23, 0.3],
    ] as const) {
      let time = start;
      for (let k = 0; k < chops; k++) {
        const g = level * between(rand, 0.55, 1);
        knock(near, time, g, BOARD, rand);
        puff(near, chop, time, 0.0005, 0.005, 1.1 * g, rand);
        time += gap * between(rand, 0.75, 1.3);
      }
    }
    for (const [time, seconds, level] of [
      [1.2, 0.55, 0.6],
      [3.2, 0.8, 0.4],
      [5, 0.45, 0.7],
    ] as const)
      crackle(near, time, seconds, 260 * seconds, [2600, 8200], level, rand);
    // The pan of a hanging scale, dropped and swinging against its hook.
    for (const [time, g] of [
      [2.86, 0.4],
      [2.99, 0.2],
      [3.17, 0.12],
    ] as const)
      knock(near, time, g, PAN, rand);
    // A dipper of water over the fish.
    const water = filter(noise(8192, rand), 'band', 1200, 0.5);
    puff(near, water, 4.65, 0.02, 0.09, 0.9, rand);
    puff(near, water, 4.8, 0.05, 0.12, 0.45, rand);
    for (let k = 0; k < 22; k++)
      bubble(near, 4.7 + 0.7 * rand(), between(rand, 500, 2200), 0.3 * rand());
    room(filter(far, 'low', 1500, 0.6), 0.5, 1300, 0.8);
    return filter(mix(near, far, 0.45), 'high', 130);
  },

  // A mall: hundreds of voices blurred by a big hall, tills beeping, a trolley, the cold air.
  mall(rand) {
    const hall = buffer(6);
    const n = hall.length;
    const clips = [118, 215, 132, 240, 200, 320].map((pitch, k) =>
      chat(rand, { pitch, mouth: pitch > 300 ? 1.32 : pitch > 165 ? 1.17 : 1 }, 5 + (k % 4), 5.4),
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

export const PLACE_SHOTS = {
  // A broom of palm ribs on a dirt yard: each stroke scratches faster and ends in a flick.
  broom(rand) {
    const out = buffer(2.45);
    const ribs = filter(noise(16384, rand), 'band', 2100, 0.6);
    const flick = filter(noise(8192, rand), 'band', 3600, 0.8);
    for (let k = 0, time = 0.01; k < 5; k++) {
      const seconds = between(rand, 0.28, 0.36);
      const g = between(rand, 0.75, 1) * (k % 2 ? 0.8 : 1);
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
      time += seconds + between(rand, 0.09, 0.15);
    }
    return out;
  },

  // Cooking: a pan set on the stove, a ladle going round and tapping the rim, then the lid.
  pots(rand) {
    const out = buffer(2.4);
    const clank = filter(noise(8192, rand), 'band', 2200, 0.7);
    for (const [time, g] of [
      [0.01, 1],
      [0.085, 0.4],
    ] as const) {
      knock(out, time, 0.7 * g, PAN, rand, false);
      strike(out, time, 175, 0.03, 0.6 * g, false);
      puff(out, clank, time, 0.0005, 0.004, g, rand);
    }
    const scrape = filter(noise(16384, rand), 'band', 1900, 1.6);
    for (const time of [0.42, 0.72, 1]) puff(out, scrape, time, 0.12, 0.045, 0.5, rand);
    for (const [time, g] of [
      [1.27, 0.8],
      [1.42, 1],
    ] as const) {
      knock(out, time, 0.45 * g, RIM, rand, false);
      puff(out, clank, time, 0.0004, 0.002, 0.5 * g, rand);
    }
    // The lid rocks on the rim, faster and faster until it sits.
    for (let k = 0, time = 1.78, gap = 0.1; k < 7; k++, time += gap, gap *= 0.72) {
      const g = 0.62 ** k;
      knock(out, time, 0.65 * g, LID, rand, false);
      puff(out, clank, time, 0.0005, 0.004, 0.8 * g, rand);
    }
    return out;
  },

  // Two children: one calls out, "hey-yoo", and the other breaks into a giggle.
  kids(rand) {
    const out = buffer(1.9);
    const caller = { pitch: 370, mouth: 1.33, breath: 0.2, rasp: 0.12, effort: 0.7, legato: 0.7 };
    replay(
      out,
      say(rand, 0.72, caller, [
        ['e', 1, 1],
        ['i', 1.24, 0.6],
        ['u', 1.02, 1.6],
      ]),
      0.01,
      1,
    );
    const giggle = [1.02, 1.2, 1.14, 1.06, 0.97, 0.86];
    replay(
      out,
      say(
        rand,
        1.02,
        { pitch: 345, mouth: 1.42, breath: 0.45, rasp: 0.15, effort: 0.5 },
        giggle.map((note, k): Syllable => [k % 3 ? 'a' : 'e', note, 1 + 0.06 * k]),
      ),
      0.72,
      0.8,
    );
    return echo(out, [[0.07, 0.14]], 1700, false);
  },

  // A vendor hawking down the street: "aaay-ohh", held high, then again, falling away.
  vendorCall(rand) {
    const out = buffer(2.5);
    const vendor = { pitch: 236, mouth: 1.04, breath: 0.1, rasp: 0.16, effort: 0.8, legato: 0.8 };
    replay(
      out,
      say(rand, 1.05, vendor, [
        ['a', 1, 2.2],
        ['i', 1.2, 0.6],
        ['o', 1.26, 2],
      ]),
      0.01,
      0.9,
    );
    replay(
      out,
      say(rand, 1.15, vendor, [
        ['a', 1.26, 2],
        ['i', 1.2, 0.6],
        ['o', 0.95, 2.4],
      ]),
      1.18,
      1,
    );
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

  // A coach's whistle, one short blast and one long: the pea circling inside shakes the note.
  whistle(rand) {
    const out = buffer(1.6);
    const air = filter(noise(16384, rand), 'band', 3000, 1.2);
    for (const [time, seconds] of [
      [0.01, 0.24],
      [0.42, 0.85],
    ] as const) {
      const turns = Math.round(seconds * 36);
      const blow: Curve = [0, 0, 0.03 / seconds, 1, 1 - 0.06 / seconds, 0.85, 1, 0];
      const pitch: number[] = [];
      const amp: number[] = [];
      for (let k = 0; k <= 2 * turns; k++) {
        const t = k / (2 * turns);
        const breath = at(blow, t);
        const open = k % 2;
        pitch.push(t, (2450 + 330 * breath + 130 * open) * between(rand, 0.99, 1.01));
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
  },
} satisfies Record<string, Build>;
