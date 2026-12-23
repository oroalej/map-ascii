/** The parts the city sounds are built from: noise, filters, struck resonances, tones and voices. */

export const SOUND_RATE = 22050;

const TAU = 2 * Math.PI;
/** A pitch as a MIDI note number (69 is the A of 440 Hz). */
export const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Samples between updates of slowly moving parameters (1.5 ms). */
export const STEP = 32;
/** Samples of the previous lap a loop's filter runs through first (0.37 s). */
const WARM = 8192;

export type Rand = () => number;
/**
 * Makes one sound's samples, before they are brought to a common loudness. `take` counts from 0
 * (takes.ts); `rand` is another sequence for each. `words` are the syllables of a shout.
 */
export type Build = (rand: Rand, take: number, words?: string) => Float32Array;
/** What this take has of its own, from a list with an entry for each. */
export const nth = <T>(list: readonly T[], take: number): T => list[take % list.length]!;
/** Keyframes `[t0, v0, t1, v1, …]` over a sound's length (t from 0 to 1), eased in between. */
export type Curve = readonly number[];
/** A resonance: frequency in Hz (fixed, or moving over the sound), Q, gain. */
type Mode = readonly [f: number | Curve, q: number, gain: number];

export const buffer = (seconds: number) => new Float32Array(Math.round(seconds * SOUND_RATE));

/** Seeded random numbers (mulberry32), 0 ≤ n < 1, so every build of a sound is identical. */
export function seeded(seed: number): Rand {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const between = (rand: Rand, lo: number, hi: number) => lo + (hi - lo) * rand();

export function noise(n: number, rand: Rand): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = rand() * 2 - 1;
  return x;
}

export function at(curve: number | Curve, t: number): number {
  if (typeof curve === 'number') return curve;
  let k = 2;
  while (k < curve.length - 2 && curve[k]! < t) k += 2;
  const u = Math.min(1, Math.max(0, (t - curve[k - 2]!) / (curve[k]! - curve[k - 2]!)));
  return curve[k - 1]! + (curve[k + 1]! - curve[k - 1]!) * u * u * (3 - 2 * u);
}

/** A slow random movement between 0 and 1 that returns to its start at the end of the loop. */
export function swell(n: number, waves: number, rand: Rand): Float32Array {
  const table = new Float32Array(257);
  for (let k = 1; k <= waves; k++) {
    const phase = TAU * rand();
    for (let j = 0; j <= 256; j++) table[j]! += Math.sin((TAU * k * j) / 256 + phase);
  }
  const lo = Math.min(...table);
  const span = Math.max(...table) - lo;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i / n) * 256;
    const j = Math.floor(p);
    x[i] = (table[j]! + (table[j + 1]! - table[j]!) * (p - j) - lo) / span;
  }
  return x;
}

/** Filters `x` in place (a state-variable filter, stable while its frequency moves). */
export function filter(
  x: Float32Array,
  kind: 'low' | 'band' | 'high',
  freq: number | Curve | Float32Array,
  q = 0.7,
  loop = true,
): Float32Array {
  const n = x.length;
  const k = 1 / q;
  let s1 = 0;
  let s2 = 0;
  let a1 = 0;
  let a2 = 0;
  let a3 = 0;
  for (let i = loop ? -WARM : 0; i < n; i++) {
    const j = i < 0 ? i + n : i;
    if (a1 === 0 || (typeof freq !== 'number' && i % STEP === 0)) {
      const f = freq instanceof Float32Array ? freq[j]! : at(freq, j / n);
      const g = Math.tan((Math.PI * Math.min(f, 10000)) / SOUND_RATE);
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    }
    const v = x[j]!;
    const v3 = v - s2;
    const v1 = a1 * s1 + a2 * v3;
    const v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1;
    s2 = 2 * v2 - s2;
    if (i >= 0) x[i] = kind === 'low' ? v2 : kind === 'band' ? k * v1 : v - k * v1 - v2;
  }
  return x;
}

/** Adds `x` to `out` from sample `start`, wrapping past the end. */
export function mix(out: Float32Array, x: Float32Array, gain = 1, start = 0): Float32Array {
  const n = out.length;
  for (let i = 0, j = Math.floor(start) % n; i < x.length; i++) {
    out[j]! += x[i]! * gain;
    if (++j === n) j = 0;
  }
  return out;
}

/** `x` heard through a body with resonances: some of it dry, plus each mode. */
export function resonate(
  x: Float32Array,
  modes: readonly Mode[],
  dry = 0,
  loop = true,
): Float32Array {
  const out = mix(new Float32Array(x.length), x, dry);
  for (const [f, q, gain] of modes) mix(out, filter(x.slice(), 'band', f, q, loop), gain);
  return out;
}

/** Adds a struck resonance: a sine at `f` that falls by 1/e every `decay` seconds. */
export function strike(
  out: Float32Array,
  time: number,
  f: number,
  decay: number,
  gain: number,
  loop = true,
): void {
  const n = out.length;
  const start = Math.floor(time * SOUND_RATE);
  const length = Math.floor(Math.min(decay * 8 * SOUND_RATE, loop ? n : n - start));
  const r = Math.exp(-1 / (decay * SOUND_RATE));
  const w = (TAU * f) / SOUND_RATE;
  const a = 2 * r * Math.cos(w);
  const b = r * r;
  let y1 = gain * r * Math.sin(w);
  let y2 = 0;
  for (let i = 1, j = (start + 1) % n; i < length; i++) {
    out[j]! += y1;
    const y = a * y1 - b * y2;
    y2 = y1;
    y1 = y;
    if (++j === n) j = 0;
  }
}

/** Adds a gliding tone: `partials` are the levels of its harmonics. */
export function tone(
  out: Float32Array,
  time: number,
  seconds: number,
  pitch: number | Curve,
  amp: Curve,
  partials: readonly number[] = [1],
): void {
  const n = out.length;
  const length = Math.floor(seconds * SOUND_RATE);
  let phase = 0;
  let level = at(amp, 0);
  let slope = 0;
  let f = 0;
  for (let i = 0, j = Math.floor(time * SOUND_RATE) % n; i < length; i++) {
    if (i % STEP === 0) {
      f = (TAU * at(pitch, i / length)) / SOUND_RATE;
      slope = (at(amp, Math.min(1, (i + STEP) / length)) - level) / STEP;
    }
    phase += f;
    level += slope;
    let v = 0;
    for (let h = 0; h < partials.length; h++) v += partials[h]! * Math.sin(phase * (h + 1));
    out[j]! += v * level;
    if (++j === n) j = 0;
  }
}

interface Voice {
  pitch: Curve;
  amp: Curve;
  /** The throat and mouth. */
  formants: readonly Mode[];
  /** Air noise mixed into the tone. */
  breath?: number;
  /** Irregular vibration, 0 to 1: roughens pitch and loudness. */
  rasp?: number;
}

/** Adds an animal or human call: a buzzing source shaped by moving formants. */
export function voice(
  out: Float32Array,
  time: number,
  seconds: number,
  rand: Rand,
  v: Voice,
): void {
  const { breath = 0, rasp = 0 } = v;
  const n = Math.floor(seconds * SOUND_RATE);
  const source = new Float32Array(n);
  let phase = 0;
  let step = 0;
  let rough = 0;
  for (let i = 0; i < n; i++) {
    const hiss = rand() * 2 - 1;
    // Noise below about 150 Hz: slow enough to sound rough instead of hissy.
    rough += 0.045 * (hiss - rough);
    if (i % STEP === 0) step = at(v.pitch, i / n) / SOUND_RATE;
    const d = step * (1 + rasp * rough * 0.6);
    phase += d;
    if (phase >= 1) phase -= 1;
    // A sawtooth with its jump rounded over two samples (PolyBLEP), which prevents aliasing.
    let saw = 2 * phase - 1;
    if (phase < d) saw += (1 - phase / d) ** 2;
    else if (phase > 1 - d) saw -= (1 - (1 - phase) / d) ** 2;
    source[i] = saw * (1 + rasp * rough * 5) + hiss * breath;
  }
  const shaped = resonate(source, v.formants, 0, false);
  let level = at(v.amp, 0);
  let slope = 0;
  for (let i = 0; i < n; i++) {
    if (i % STEP === 0) slope = (at(v.amp, Math.min(1, (i + STEP) / n)) - level) / STEP;
    shaped[i]! *= level;
    level += slope;
  }
  mix(out, shaped, 1, time * SOUND_RATE);
}

/**
 * The gas pulses leaving an engine: `fires` explosions a loop, uneven from cylinder to cylinder
 * (`pattern`) and from cycle to cycle (`jitter`). `hiss` is the turbulence each one carries.
 */
export function pulses(
  n: number,
  fires: number,
  decay: number,
  rand: Rand,
  { jitter = 0.03, wobble = 0.15, hiss = 0.5, pattern = [1] as readonly number[] } = {},
): Float32Array {
  const x = new Float32Array(n);
  const attack = Math.exp(-1 / (0.0004 * SOUND_RATE));
  const fall = Math.exp(-1 / (decay * SOUND_RATE));
  const length = Math.floor(decay * 7 * SOUND_RATE);
  for (let k = 0; k < fires; k++) {
    const drift = wobble * Math.sin((TAU * 3 * k) / fires) + jitter * (rand() * 2 - 1);
    let j = Math.floor(((k + 1 + drift) / fires) * n) % n;
    let e = pattern[k % pattern.length]! * (1 + 4 * jitter * (rand() * 2 - 1));
    let rise = e;
    for (let i = 0; i < length; i++) {
      x[j]! += (e - rise) * (1 + hiss * (rand() * 2 - 1));
      e *= fall;
      rise *= attack;
      if (++j === n) j = 0;
    }
  }
  return x;
}

/**
 * What reaches the ear from an engine: a small pipe end radiates low notes poorly (`bass` is where
 * they start to fade), and air and metalwork dull the top.
 */
export const radiate = (x: Float32Array, treble: number, bass: number) =>
  filter(filter(x, 'low', treble), 'high', bass, 0.5);

/** Air bubbles closing under water: each rings at a pitch set by its size, rising as it shrinks. */
export function bubble(out: Float32Array, time: number, f: number, gain: number): void {
  const seconds = 0.02 + 14 / f;
  tone(out, time, seconds, [0, f, 1, f * 1.35], [0, 0, 0.06, gain, 0.4, gain * 0.25, 1, 0]);
}

/** Adds a puff of `air` (noise, usually filtered): in over `rise` seconds, out by 1/e every `fall`. */
export function puff(
  out: Float32Array,
  air: Float32Array,
  time: number,
  rise: number,
  fall: number,
  gain: number,
  rand: Rand,
): void {
  const n = out.length;
  const attack = Math.max(1, rise * SOUND_RATE);
  const length = Math.min(n, Math.floor(attack + fall * 7 * SOUND_RATE));
  const r = Math.exp(-1 / (fall * SOUND_RATE));
  let from = Math.floor(rand() * air.length);
  let level = gain;
  for (let i = 0, j = Math.floor(time * SOUND_RATE) % n; i < length; i++) {
    out[j]! += air[from]! * (i < attack ? (gain * i) / attack : (level *= r));
    if (++from === air.length) from = 0;
    if (++j === n) j = 0;
  }
}

/** Adds reflections `[delay in seconds, gain, …]` to `x`, with everything over `dull` Hz softened. */
export function echo(
  x: Float32Array,
  taps: readonly (readonly [delay: number, gain: number])[],
  dull: number,
  loop = true,
): Float32Array {
  const far = filter(x.slice(), 'low', dull, 0.6, loop);
  for (const [delay, gain] of taps) {
    const start = Math.floor(delay * SOUND_RATE);
    mix(x, loop ? far : far.subarray(0, x.length - start), gain, start);
  }
  return x;
}
