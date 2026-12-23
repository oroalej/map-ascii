import {
  between,
  buffer,
  type Build,
  echo,
  filter,
  mix,
  noise,
  puff,
  SOUND_RATE,
  strike,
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
    const k = Math.floor(p);
    const v = wave[k]! + (wave[k + 1]! - wave[k]!) * (p - k);
    out[j]! += v * gain * Math.min(1, i / edge, (length - i) / edge);
    p += step;
    if (p >= 1024) p -= 1024;
    if (++j === n) j = 0;
  }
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

/** Four bars for the drum line, in sixteenths: X accent, x tap, r roll. */
const SNARES = 'X.xxX.xxX.xxXxxxX.xxX.xxXxXxX.X.X.xxXxxxX.xxXxxxrrrrrrrrX.X.X...';
const BASS_DRUM = 'X.......X...x...X.......X...x...X.......X...x...X...x...X.X.X...';
const CYMBALS = 'X...............x.......x.......X...............x...........X...';

/** Calls `play` with each hit of a pattern: its time as a share of the loop, and its mark. */
function each(pattern: string, play: (at: number, mark: string) => void): void {
  for (let i = 0; i < pattern.length; i++)
    if (pattern[i] !== '.') play(i / pattern.length, pattern[i]!);
}

export const MUSIC: Record<'carnival' | 'musicBox' | 'drums', Build> = {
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
};
