import {
  between,
  buffer,
  type Build,
  echo,
  filter,
  mix,
  noise,
  puff,
  type Rand,
  resonate,
  SOUND_RATE,
  STEP,
  strike,
  tone,
} from './dsp';

/** A pitch as a MIDI note number (69 is the A of 440 Hz). */
const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** One cycle of a pipe with these harmonics, looked up instead of summed again for every sample. */
function cycle(harmonics: readonly number[]): Float32Array {
  const table = new Float32Array(1025);
  for (let i = 0; i <= 1024; i++)
    harmonics.forEach((g, h) => (table[i]! += g * Math.sin((2 * Math.PI * (h + 1) * i) / 1024)));
  return table;
}

/** Adds an organ pipe: it speaks within 15 ms, holds, and stops as quickly. */
function pipe(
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
function sing(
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

/** The carousel's waltz, eight bars of our own: `[note, beats, …]`. */
const WALTZ = [
  [76, 0.5, 75, 0.5, 76, 1, 79, 1],
  [84, 1.5, 83, 0.5, 81, 1],
  [77, 0.5, 76, 0.5, 77, 1, 81, 1],
  [86, 1.5, 84, 0.5, 83, 1],
  [84, 0.5, 83, 0.5, 84, 1, 79, 1],
  [81, 0.5, 80, 0.5, 81, 1, 84, 1],
  [83, 0.5, 81, 0.5, 79, 0.5, 77, 0.5, 74, 0.5, 71, 0.5],
  [72, 1, 76, 0.5, 79, 0.5, 84, 1],
].flat();
/** Its accompaniment, a bar each: the bass note, then the chord for beats two and three. */
const WALTZ_CHORDS = [
  [48, 60, 64, 67],
  [45, 60, 64, 69],
  [50, 62, 65, 69],
  [43, 59, 62, 65],
  [48, 60, 64, 67],
  [41, 60, 65, 69],
  [43, 59, 62, 65],
  [48, 60, 64, 67],
] as const;

/** "Jingle Bells", the chorus (J. Pierpont, 1857), up to the half close that leads back round. */
const JINGLE = [
  [76, 1, 76, 1, 76, 2],
  [76, 1, 76, 1, 76, 2],
  [76, 1, 79, 1, 72, 1.5, 74, 0.5],
  [76, 4],
  [77, 1, 77, 1, 77, 1.5, 77, 0.5],
  [77, 1, 76, 1, 76, 1, 76, 0.5, 76, 0.5],
  [76, 1, 74, 1, 74, 1, 76, 1],
  [74, 2, 79, 2],
].flat();
/** Broken chords under it, a note every two beats. */
const JINGLE_BASS = [48, 55, 48, 55, 48, 55, 48, 52, 53, 57, 48, 55, 50, 54, 55, 59];

/** Four bars of a hymn of our own in F, by part from the top: `[note, beats, …]`. */
const HYMN = [
  [72, 1.5, 70, 0.5, 69, 1, 70, 2, 74, 1, 72, 1, 69, 1, 67, 1, 65, 2, 67, 1],
  [65, 3, 62, 2, 65, 2, 65, 1, 64, 1, 60, 2, 64, 1],
  [57, 3, 55, 2, 58, 1, 60, 2, 58, 1, 57, 2, 58, 1],
  [41, 2, 50, 1, 43, 2, 50, 1, 45, 1, 48, 2, 41, 2, 48, 1],
] as const;

/** A ballad of our own in D for the neighbor, four bars: `[note, beats, …]`, 0 rests. */
const BALLAD = [
  [0, 0.5, 57, 0.5, 61, 0.5, 62, 0.5, 66, 1.5, 62, 0.5],
  [64, 0.5, 62, 0.5, 61, 0.5, 59, 2, 0, 0.5],
  [0, 0.5, 59, 0.5, 62, 0.5, 64, 0.5, 67, 1.5, 66, 0.5],
  [62, 0.5, 64, 3, 0, 0.5],
].flat();
/** The vowel on each of its notes, and what the mouth does for it: its two lowest resonances. */
const BALLAD_VOWELS = ['-oeaao', 'aeoa-', '-aioae', 'ia-'].join('');
const VOWELS: Record<string, readonly [number, number]> = {
  a: [740, 1180],
  e: [560, 1750],
  i: [380, 2050],
  o: [520, 900],
  '-': [600, 1200],
};
/** Its backing, a bar each: the bass note, then the chord. */
const BALLAD_CHORDS = [
  [38, 62, 66, 69],
  [35, 62, 66, 71],
  [43, 62, 67, 71],
  [45, 61, 64, 69],
] as const;

/** Four bars for the drum line, in sixteenths: X accent, x tap, r roll. */
const SNARES = 'X.xxX.xxX.xxXxxxX.xxX.xxXxXxX.X.X.xxXxxxX.xxXxxxrrrrrrrrX.X.X...';
const BASS_DRUM = 'X.......X...x...X.......X...x...X.......X...x...X...x...X.X.X...';
const CYMBALS = 'X...............x.......x.......X...............x...........X...';

/** Calls `play` with each hit of a pattern: its time as a share of the loop, and its mark. */
function each(pattern: string, play: (at: number, mark: string) => void): void {
  for (let i = 0; i < pattern.length; i++)
    if (pattern[i] !== '.') play(i / pattern.length, pattern[i]!);
}

export const MUSIC: Record<'carnival' | 'musicBox' | 'drums' | 'hymn' | 'videoke', Build> = {
  // A carousel's organ: two ranks of pipes a hair apart in tune so that they shimmer, a stopped
  // bass going oom-pah-pah, small bells on the tune, and a tremulant shaking the wind.
  carnival(rand) {
    const beat = 1 / 3;
    const out = buffer(WALTZ_CHORDS.length * 3 * beat);
    const flute = cycle([1, 0.32, 0.22, 0.09, 0.06]);
    const reed = cycle([0.7, 0.6, 0.55, 0.4, 0.3, 0.18, 0.1]);
    const stopped = cycle([1, 0.12, 0.4, 0.05, 0.16, 0, 0.06]);
    const chiff = filter(noise(8192, rand), 'band', 2600, 1.2);
    let time = 0;
    for (let i = 0; i < WALTZ.length; i += 2) {
      const f = hertz(WALTZ[i]!);
      const held = WALTZ[i + 1]! * beat;
      pipe(out, flute, time, held * 0.86, f * 1.003, 0.5);
      pipe(out, reed, time, held * 0.86, f * 0.997, 0.26);
      puff(out, chiff, time, 0.004, 0.012, 0.35, rand);
      strike(out, time, f * 2, 0.12, 0.16);
      time += held;
    }
    WALTZ_CHORDS.forEach(([bass, ...chord], bar) => {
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
  musicBox(rand) {
    const beat = 0.28;
    const out = buffer(32 * beat);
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
    for (let i = 0; i < JINGLE.length; i += 2) {
      pluck(time, JINGLE[i]! + 12, 1);
      time += JINGLE[i + 1]! * beat;
    }
    JINGLE_BASS.forEach((note, i) => {
      pluck(i * 2 * beat, note + 24, 0.5);
      // The teeth between: the chord's upper note on the off beat.
      pluck((i * 2 + 1) * beat, JINGLE_BASS[i ^ 1]! + 24, 0.28);
    });
    return out;
  },

  // A marching band's drum line: several snares never quite together, a bass drum, crash cymbals.
  drums(rand) {
    const beat = 60 / 126;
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
    each(SNARES, (at, mark) => {
      const time = at * seconds;
      if (mark === 'X') snare(time, true, 0.8);
      else if (mark === 'x') snare(time, false, 0.42);
      // A roll: each stick bounces, and the strokes swell toward the accent.
      else
        for (let k = 0; k < 3; k++) snare(time + (k * beat) / 12, false, 0.12 + 0.5 * (at % 0.25));
    });
    const skin = filter(noise(8192, rand), 'low', 700);
    each(BASS_DRUM, (at, mark) => {
      const g = mark === 'X' ? 1 : 0.65;
      const time = at * seconds;
      strike(out, time, 62, 0.09, 0.55 * g);
      strike(out, time, 104, 0.06, 0.6 * g);
      strike(out, time, 178, 0.035, 0.5 * g);
      puff(out, skin, time, 0.001, 0.012, 1.8 * g, rand);
    });
    const plates = filter(noise(32768, rand), 'high', 3200, 0.6);
    each(CYMBALS, (at, mark) => {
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
  hymn(rand) {
    const beat = 0.82;
    const out = buffer(12 * beat);
    const principal = cycle([1, 0.75, 0.38, 0.45, 0.14, 0.18, 0.06, 0.18, 0.03, 0.03, 0, 0.05]);
    const flute = cycle([1, 0.1, 0.12, 0.02, 0.03]);
    HYMN.forEach((part, k) => {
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
      sing(pews, throat, HYMN[part], beat, gain, rand, {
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
  videoke(rand) {
    const beat = 0.6;
    const out = buffer(16 * beat);
    const seconds = 16 * beat;
    const skin = filter(noise(8192, rand), 'band', 1700, 0.6);
    const bass = cycle([1, 0.5, 0.3, 0.12, 0.08]);
    const strings = cycle([1, 0.5, 0.33, 0.25, 0.2, 0.16]);
    BALLAD_CHORDS.forEach(([root, ...chord], bar) => {
      const start = bar * 4 * beat;
      for (const [at, held, up] of [
        [0, 1.4, 0],
        [1.5, 0.45, 0],
        [2, 1.4, 7],
        [3.5, 0.45, 0],
      ] as const)
        pipe(out, bass, start + at * beat, held * beat, hertz(root + up), 0.26);
      for (const at of [0, 1.5, 2]) {
        tone(out, start + at * beat, 0.16, [0, 120, 0.3, 58, 1, 48], [0, 0, 0.03, 0.6, 1, 0]);
      }
      for (const at of [1, 3]) {
        strike(out, start + at * beat, 190, 0.03, 0.35);
        puff(out, skin, start + at * beat, 0.001, 0.05, 0.9, rand);
      }
      for (let k = 0; k < 8; k++) {
        const f = hertz(chord[[0, 1, 2, 1][k % 4]!]!);
        strike(out, start + (k / 2) * beat, f, 0.2, 0.2);
        strike(out, start + (k / 2) * beat, f * 2, 0.1, 0.12);
        puff(out, skin, start + (k / 2) * beat, 0.001, 0.008, k % 2 ? 0.12 : 0.2, rand);
      }
      for (const note of chord) pipe(out, strings, start, 4 * beat - 0.03, hertz(note), 0.045);
    });
    const throat = cycle(Array.from({ length: 20 }, (_, h) => (h + 1) ** -0.9));
    const singer = new Float32Array(out.length);
    sing(singer, throat, BALLAD, beat, 1, rand, {
      late: 0.05,
      down: 0,
      miss: 0.7,
      shake: 0.6,
      scoop: 2.2,
      breath: 0.05,
    });
    const mouth = [0, 1].map((k) => {
      const curve: number[] = [];
      let time = 0;
      for (let i = 0; i < BALLAD.length; i += 2) {
        const f = VOWELS[BALLAD_VOWELS[i / 2]!]![k]!;
        const next = time + BALLAD[i + 1]! * beat;
        curve.push((time + 0.1) / seconds, f, (next + 0.02) / seconds, f);
        time = next;
      }
      return curve;
    });
    const sung = resonate(singer, [
      [mouth[0]!, 4, 1],
      [mouth[1]!, 6, 0.7],
      [2700, 5, 0.3],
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
