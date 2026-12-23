/**
 * City sounds synthesized from small physical models: no audio files, no dependencies. Each sound is
 * one mono buffer, built once and then played by the sound engine. Loops are circular by
 * construction: events wrap past the end, slow movements span whole periods, and filters start in
 * the state the previous lap would have left them in.
 */

export const SOUND_RATE = 22050;

export const LOOP_NAMES = [
  'rain',
  'wind',
  'water',
  'crickets',
  'frogs',
  'tricycle',
  'motorcycle',
  'car',
  'diesel',
  'motorboat',
  'paddle',
  'train',
  'crowd',
] as const;
export const SHOT_NAMES = [
  'bell',
  'rooster',
  'bark',
  'meow',
  'chirp',
  'coo',
  'quack',
  'jeepHorn',
  'tricycleHorn',
  'bikeBell',
] as const;

export type LoopName = (typeof LOOP_NAMES)[number];
export type ShotName = (typeof SHOT_NAMES)[number];
export type SoundName = LoopName | ShotName;

const TAU = 2 * Math.PI;
/** Samples between updates of slowly moving parameters (1.5 ms). */
const STEP = 32;
/** Samples of the previous lap a loop's filter runs through first (0.37 s). */
const WARM = 8192;

type Rand = () => number;
/** Keyframes `[t0, v0, t1, v1, …]` over a sound's length (t from 0 to 1), eased in between. */
type Curve = readonly number[];
/** A resonance: frequency in Hz (fixed, or moving over the sound), Q, gain. */
type Mode = readonly [f: number | Curve, q: number, gain: number];

// --- Helpers ------------------------------------------------------------------------------------

const buffer = (seconds: number) => new Float32Array(Math.round(seconds * SOUND_RATE));

/** Seeded random numbers (mulberry32), 0 ≤ n < 1, so every build of a sound is identical. */
function seeded(seed: number): Rand {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (rand: Rand, lo: number, hi: number) => lo + (hi - lo) * rand();

function noise(n: number, rand: Rand): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = rand() * 2 - 1;
  return x;
}

function at(curve: number | Curve, t: number): number {
  if (typeof curve === 'number') return curve;
  let k = 2;
  while (k < curve.length - 2 && curve[k]! < t) k += 2;
  const u = Math.min(1, Math.max(0, (t - curve[k - 2]!) / (curve[k]! - curve[k - 2]!)));
  return curve[k - 1]! + (curve[k + 1]! - curve[k - 1]!) * u * u * (3 - 2 * u);
}

/** A slow random movement between 0 and 1 that returns to its start at the end of the loop. */
function swell(n: number, waves: number, rand: Rand): Float32Array {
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
function filter(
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
function mix(out: Float32Array, x: Float32Array, gain = 1, start = 0): Float32Array {
  const n = out.length;
  for (let i = 0, j = Math.floor(start) % n; i < x.length; i++) {
    out[j]! += x[i]! * gain;
    if (++j === n) j = 0;
  }
  return out;
}

/** `x` heard through a body with resonances: some of it dry, plus each mode. */
function resonate(x: Float32Array, modes: readonly Mode[], dry = 0, loop = true): Float32Array {
  const out = mix(new Float32Array(x.length), x, dry);
  for (const [f, q, gain] of modes) mix(out, filter(x.slice(), 'band', f, q, loop), gain);
  return out;
}

/** Adds a struck resonance: a sine at `f` that falls by 1/e every `decay` seconds. */
function strike(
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
function tone(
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
function voice(out: Float32Array, time: number, seconds: number, rand: Rand, v: Voice): void {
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
function pulses(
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
const radiate = (x: Float32Array, treble: number, bass: number) =>
  filter(filter(x, 'low', treble), 'high', bass, 0.5);

/** Air bubbles closing under water: each rings at a pitch set by its size, rising as it shrinks. */
function bubble(out: Float32Array, time: number, f: number, gain: number): void {
  const seconds = 0.02 + 14 / f;
  tone(out, time, seconds, [0, f, 1, f * 1.35], [0, 0, 0.06, gain, 0.4, gain * 0.25, 1, 0]);
}

// --- Loops --------------------------------------------------------------------------------------

type Build = (rand: Rand) => Float32Array;

const LOOPS: Record<LoopName, Build> = {
  // Steady rain: far drops merge into a hiss; near ones tick on leaves and roofs or plink in puddles.
  rain(rand) {
    const out = filter(noise(buffer(5).length, rand), 'high', 500, 0.5);
    filter(out, 'low', 5200, 0.5);
    const body = swell(out.length, 7, rand);
    for (let i = 0; i < out.length; i++) out[i]! *= 0.42 + 0.06 * body[i]!;
    for (let i = 0; i < 900; i++) {
      const near = rand() ** 6;
      strike(out, 5 * rand(), between(rand, 900, 7000), between(rand, 0.0006, 0.003), 0.15 + near);
    }
    for (let i = 0; i < 40; i++)
      bubble(out, 5 * rand(), between(rand, 1400, 3800), 0.05 + 0.3 * rand() ** 3);
    return out;
  },

  // Wind: gusts raise both the loudness and the pitch of the rush, and stir the leaves.
  wind(rand) {
    const n = buffer(6).length;
    const gust = swell(n, 5, rand);
    const low = gust.map((g) => 170 + 330 * g);
    const whistle = gust.map((g) => 480 + 420 * g);
    const rush = filter(noise(n, rand), 'band', low, 0.8);
    const howl = filter(noise(n, rand), 'band', whistle, 9);
    const leaves = filter(noise(n, rand), 'band', 3000, 0.6);
    const flutter = swell(n, 40, rand);
    return rush.map((v, i) => {
      const g = gust[i]!;
      return v * (0.35 + g) + howl[i]! * g * 0.8 + leaves[i]! * g * g * (0.05 + 0.16 * flutter[i]!);
    });
  },

  // A river bank: soft laps of low noise, each trailing a run of bubbles.
  water(rand) {
    const n = buffer(6).length;
    const out = filter(noise(n, rand), 'band', 420, 0.6);
    const slosh = swell(n, 9, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.05 + 0.3 * slosh[i]! ** 2;
    for (let i = 0; i < 260; i++) {
      const time = 6 * rand();
      const s = slosh[Math.floor((time / 6) * n)]!;
      const f = 350 * 2 ** (2.6 * rand());
      bubble(out, time, f, (0.05 + 0.3 * rand() ** 3) * (0.25 + s) * (500 / f) ** 0.4);
    }
    return out;
  },

  // Field crickets chirp in groups of wing strokes near 4.7 kHz; ground crickets trill higher.
  crickets(rand) {
    const out = buffer(5);
    const singers = [
      [4650, 13, 4, 0.031, 1],
      [4980, 11, 3, 0.034, 0.55],
      [4420, 9, 5, 0.029, 0.35],
      [5300, 14, 3, 0.03, 0.2],
    ] as const;
    for (const [f, chirps, strokes, gap, level] of singers) {
      const offset = rand();
      for (let c = 0; c < chirps; c++) {
        if (rand() < 0.08) continue;
        const start = ((c + offset + 0.12 * rand()) / chirps) * 5;
        for (let s = 0; s < strokes; s++) {
          // A stroke starts soft and slides down a little as the wings close.
          const g = level * (0.55 + (0.45 * s) / (strokes - 1)) * between(rand, 0.85, 1);
          tone(out, start + s * gap, 0.019, [0, f * 1.015, 1, f * 0.985], [0, 0, 0.45, g, 1, 0]);
        }
      }
    }
    for (const [f, strokes, level] of [
      [6350, 212, 0.09],
      [7100, 281, 0.04],
    ] as const) {
      const breath = swell(out.length, 4, rand);
      for (let s = 0; s < strokes; s++) {
        const g = level * (0.15 + breath[Math.floor((s / strokes) * out.length)]!);
        tone(out, (s / strokes) * 5, 0.013, f, [0, 0, 0.4, g, 1, 0]);
      }
    }
    return mix(out, filter(noise(out.length, rand), 'band', 5000, 1.5), 0.012);
  },

  // Rice-paddy frogs: small ones answer each other in runs of pulsed "krek" notes; two painted
  // bullfrogs groan low underneath.
  frogs(rand) {
    const out = buffer(6);
    const callers: (readonly [
      f: number,
      start: number,
      notes: number,
      gap: number,
      level: number,
    ])[] = [
      [1750, 0.0, 9, 0.125, 1],
      [2050, 1.45, 8, 0.135, 0.6],
      [1600, 2.7, 10, 0.12, 0.75],
      [2250, 4.25, 9, 0.115, 0.35],
      [1900, 3.6, 7, 0.14, 0.28],
      [2150, 0.6, 9, 0.13, 0.22],
    ];
    // The far side of the paddy: many more, faint and overlapping.
    for (let i = 0; i < 26; i++)
      callers.push([
        between(rand, 1500, 2500),
        6 * rand(),
        5 + Math.floor(rand() * 8),
        between(rand, 0.1, 0.16),
        between(rand, 0.03, 0.13),
      ]);
    for (const [f, start, notes, gap, level] of callers)
      for (let k = 0; k < notes; k++) {
        const g = level * Math.min(1, 0.45 + k * 0.2) * between(rand, 0.75, 1);
        const time = start + k * gap * between(rand, 0.97, 1.03);
        const beats = 5 + Math.floor(rand() * 2);
        for (let p = 0; p < beats; p++) {
          const swing = g * Math.sin((Math.PI * (p + 0.7)) / (beats + 0.4));
          strike(out, time + p * 0.0085, f * between(rand, 0.98, 1.02), 0.0032, swing);
          strike(out, time + p * 0.0085, f * 1.72, 0.0022, swing * 0.4);
          strike(out, time + p * 0.0085, f * 0.5, 0.004, swing * 0.3);
        }
      }
    for (const [time, f, level] of [
      [0.35, 118, 1],
      [1.75, 104, 0.6],
      [3.3, 118, 0.95],
      [4.95, 104, 0.6],
    ] as const)
      voice(out, time, 0.55, rand, {
        pitch: [0, f * 0.85, 0.3, f, 1, f * 0.95],
        amp: [0, 0, 0.2, level, 0.7, level * 0.8, 1, 0],
        formants: [
          [[0, 260, 0.4, 420, 1, 380], 5, 0.8],
          [950, 5, 0.25],
        ],
        rasp: 0.2,
      });
    return out;
  },

  // A tricycle: a small single-cylinder motorcycle straining under its sidecar. Each explosion pops
  // through a thin short exhaust, and the sidecar's sheet metal rattles along.
  tricycle(rand) {
    const n = buffer(4).length;
    const out = resonate(
      pulses(n, 188, 0.0028, rand, { jitter: 0.07, hiss: 0.9, wobble: 0.4 }),
      [
        [150, 2.5, 1],
        [430, 3.5, 1],
        [820, 4, 0.8],
        [1450, 4, 0.5],
        [2500, 3, 0.25],
      ],
      0.25,
    );
    const bumps = swell(n, 11, rand);
    for (let k = 0; k < 188; k++) {
      // Loose panels hit after some of the explosions, harder over bumps.
      if (rand() < 0.35) continue;
      const time = ((k + 0.5 * rand()) / 188) * 4;
      const g = 0.16 * rand() * (0.15 + bumps[Math.floor((k / 188) * n)]! ** 2);
      for (const f of [1870, 3130, 4270])
        strike(out, time, f * between(rand, 0.97, 1.03), 0.004, g * between(rand, 0.3, 1));
    }
    return radiate(out, 5000, 230);
  },

  // A lone motorcycle: the same engine revving freely through a proper muffler, so smoother.
  motorcycle(rand) {
    const n = buffer(4).length;
    const out = resonate(
      pulses(n, 372, 0.0022, rand, { jitter: 0.02, hiss: 0.45, wobble: 0.9, pattern: [1, 0.8] }),
      [
        [190, 2, 1],
        [380, 3, 0.7],
        [700, 3, 0.7],
        [1250, 3, 0.45],
      ],
      0.25,
    );
    // Chain and cooling-fin whirr.
    mix(out, filter(noise(n, rand), 'band', 2600, 0.8), 0.035);
    return radiate(out, 3600, 260);
  },

  // A passing car: mostly tyre hush around 900 Hz over a faint four-cylinder hum.
  car(rand) {
    const n = buffer(5).length;
    const tyres = filter(filter(noise(n, rand), 'band', 850, 0.6), 'low', 2200);
    const road = filter(noise(n, rand), 'band', 160, 0.7);
    const texture = swell(n, 30, rand);
    const hum = resonate(
      pulses(n, 380, 0.004, rand, { jitter: 0.012, hiss: 0.1, pattern: [1, 0.85, 0.95, 0.88] }),
      [
        [76, 2, 1],
        [160, 2, 0.5],
      ],
    );
    const out = tyres.map((v, i) => v * (0.85 + 0.3 * texture[i]!) + road[i]! * 0.9);
    return filter(mix(out, hum, 0.22), 'high', 45);
  },

  // A jeepney or bus diesel: slow uneven firing, and on every injection the block rings like a
  // hammered pot (the clatter).
  diesel(rand) {
    const n = buffer(4).length;
    const fires = 124;
    const pattern = [1, 0.78, 0.94, 0.7];
    const out = resonate(
      pulses(n, fires, 0.006, rand, { jitter: 0.03, hiss: 0.5, pattern }),
      [
        [62, 2, 1.2],
        [125, 2.5, 1],
        [270, 3, 0.7],
        [520, 3, 0.4],
      ],
      0.1,
    );
    for (let k = 0; k < fires; k++) {
      const time = ((k + 0.93 + 0.05 * rand()) / fires) * 4;
      const g = 0.24 * pattern[k % 4]! * between(rand, 0.5, 1.1);
      for (const f of [1180, 1730, 2480, 3350])
        strike(out, time, f * between(rand, 0.96, 1.04), 0.0035, g * between(rand, 0.35, 1));
    }
    // Radiator fan and intake.
    mix(out, filter(noise(n, rand), 'band', 700, 0.5), 0.07);
    return radiate(out, 4200, 130);
  },

  // A pump boat: a single-cylinder engine with an open pipe, putt-putting over its own wash.
  motorboat(rand) {
    const n = buffer(4).length;
    const out = resonate(
      pulses(n, 84, 0.005, rand, { jitter: 0.05, hiss: 0.9, wobble: 0.2 }),
      [
        [105, 2.5, 1.2],
        [310, 3.5, 1],
        [560, 4, 0.7],
        [1050, 4, 0.35],
      ],
      0.25,
    );
    const wash = filter(noise(n, rand), 'band', 900, 0.5);
    const surge = swell(n, 8, rand);
    for (let i = 0; i < n; i++) out[i]! += wash[i]! * (0.03 + 0.06 * surge[i]!);
    return radiate(out, 3500, 190);
  },

  // Paddling: the blade dips with a soft plop, pulls a swirl of water, and lifts out dripping.
  paddle(rand) {
    const n = buffer(5.2).length;
    const out = filter(noise(n, rand), 'band', 380, 0.6);
    const calm = swell(n, 6, rand);
    const pull = filter(noise(n, rand), 'band', 520, 0.9);
    const eddy = swell(n, 60, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.02 + 0.025 * calm[i]!;
    for (const [dip, level] of [
      [0.35, 1],
      [2.98, 0.8],
    ] as const) {
      const length = Math.floor(1.1 * SOUND_RATE);
      const start = Math.floor(dip * SOUND_RATE);
      const push: Curve = [0, 0, 0.06, 0.5, 0.2, 0.16, 0.5, 0.3, 1, 0];
      for (let i = 0; i < length; i++)
        out[start + i]! += pull[start + i]! * level * at(push, i / length) * (0.3 + eddy[i]!);
      for (let i = 0; i < 24; i++)
        bubble(out, dip + 0.03 + 0.8 * rand() ** 2, between(rand, 240, 1000), 0.3 * level * rand());
      for (let i = 0; i < 16; i++) {
        // Drips from the lifted blade, thinning out.
        const time = dip + 1.05 + 1.2 * (i / 16) ** 1.6 + 0.05 * rand();
        bubble(out, time, between(rand, 900, 2600), 0.2 * level * (1 - i / 20) * rand());
      }
    }
    return out;
  },

  // A train: wheels rumbling on steel, a diesel locomotive's drone, and at each rail joint the two
  // axles of every bogie going "clack-clack".
  train(rand) {
    const n = buffer(4.8).length;
    const out = filter(filter(noise(n, rand), 'low', 170, 0.8), 'high', 35);
    const sway = swell(n, 6, rand);
    const steel = filter(noise(n, rand), 'band', 620, 0.8);
    for (let i = 0; i < n; i++)
      out[i] = out[i]! * (1.1 + 0.5 * sway[i]!) + steel[i]! * (0.22 + 0.14 * sway[i]!);
    mix(out, resonate(pulses(n, 216, 0.006, rand), [[90, 2, 1]]), 0.25);
    const wheel = filter(noise(1600, rand), 'band', 1300, 0.8, false);
    for (let joint = 0; joint < 4; joint++)
      for (const [offset, level] of [
        [0.1, 1],
        [0.29, 0.85],
        [0.62, 0.45],
        [0.81, 0.4],
      ] as const) {
        const time = joint * 1.2 + offset + 0.012 * rand();
        const g = level * between(rand, 0.75, 1);
        strike(out, time, 72, 0.035, 0.7 * g);
        strike(out, time, 185, 0.022, 0.5 * g);
        strike(out, time, 640 * between(rand, 0.97, 1.03), 0.012, 0.65 * g);
        strike(out, time, 1480 * between(rand, 0.97, 1.03), 0.008, 0.45 * g);
        mix(
          out,
          wheel.map((v, i) => v * Math.exp(-i / 180)),
          0.9 * g,
          time * SOUND_RATE,
        );
      }
    return out;
  },

  // A plaza murmur: people talking over each other in phrases of random vowels, a few steps away.
  crowd(rand) {
    const seconds = 4.4;
    const near = buffer(seconds);
    const vowels = [
      [730, 1150],
      [420, 2000],
      [330, 2250],
      [500, 950],
      [380, 850],
      [600, 1600],
    ] as const;
    for (const base of [108, 126, 142, 196, 228]) {
      let time = seconds * rand();
      const end = time + seconds - 0.7;
      while (time < end) {
        const syllables = 4 + Math.floor(rand() * 6);
        const length = syllables * between(rand, 0.15, 0.21);
        const pitch: number[] = [];
        const amp: number[] = [0, 0];
        const f1: number[] = [];
        const f2: number[] = [];
        for (let s = 0; s < syllables; s++) {
          const t = (s + 0.5 + 0.25 * rand()) / syllables;
          const [a, b] = vowels[Math.floor(rand() * vowels.length)]!;
          const size = base > 160 ? 1.15 : 1;
          pitch.push(t, base * between(rand, 0.88, 1.2) * (1.08 - 0.2 * t));
          amp.push(t, between(rand, 0.35, 1), (s + 0.97) / syllables, between(rand, 0.02, 0.3));
          f1.push(t, a * size);
          f2.push(t, b * size);
        }
        amp[amp.length - 1] = 0;
        amp.push(1, 0);
        voice(near, time, Math.min(length, end + 0.5 - time), rand, {
          pitch,
          amp,
          formants: [
            [f1, 5, 1],
            [f2, 7, 0.7],
            [2800, 5, 0.25],
          ],
          breath: 0.12,
          rasp: 0.08,
        });
        time += length + between(rand, 0.15, 0.5);
      }
    }
    // The same talk again, duller and out of step, stands in for the people further back.
    const n = near.length;
    const far = filter(near.slice(), 'low', 900, 0.6);
    const out = mix(mix(near.slice(), far, 0.8, n * 0.37), far, 0.6, n * 0.71);
    mix(out, filter(noise(n, rand), 'band', 500, 0.6), 0.05);
    return filter(filter(out, 'low', 3400), 'high', 160);
  },
};

// --- Shots --------------------------------------------------------------------------------------

const SHOTS: Record<ShotName, Build> = {
  // A large church bell. A bell is tuned so its partials form hum, prime, tierce (a minor third),
  // quint and nominal; each comes as a close pair that beats, and high ones die first.
  bell(rand) {
    const out = buffer(6);
    const prime = 233;
    for (const [ratio, decay, level, split] of [
      [0.5, 2.6, 0.55, 0.35],
      [1, 1.8, 0.6, 0.5],
      [1.19, 1.9, 0.75, 0.8],
      [1.5, 0.7, 0.3, 0.9],
      [2, 1.3, 0.9, 1.1],
      [2.51, 0.45, 0.35, 1.6],
      [2.66, 0.4, 0.3, 1.9],
      [3.01, 0.75, 0.5, 1.7],
      [4.17, 0.32, 0.35, 2.3],
      [5.43, 0.2, 0.25, 3],
      [6.8, 0.12, 0.2, 4],
      [8.2, 0.08, 0.15, 5],
    ] as const)
      for (const side of [-0.5, 0.5])
        strike(out, 0, prime * ratio + side * split, decay, level * (0.65 + 0.7 * side), false);
    // The clapper's blow.
    const clap = filter(noise(700, rand), 'band', 1900, 0.8, false);
    return mix(
      out,
      clap.map((v, i) => v * Math.min(1, i / 20) * Math.exp(-i / 110)),
      0.9,
    );
  },

  // A rooster's four-part crow, "tik-ti-la-ok": two short notes, a climbing third, and a long last
  // one that peaks and sags. The windpipe adds formants; the loud parts are raspy.
  rooster(rand) {
    const out = buffer(2.3);
    const part = (time: number, seconds: number, pitch: Curve, amp: Curve, rasp: number) =>
      voice(out, time, seconds, rand, {
        pitch,
        amp,
        formants: [
          [[0, 900, 0.5, 1400, 1, 1000], 3, 1],
          [2250, 3.5, 1.4],
          [3500, 4, 0.9],
        ],
        breath: 0.12,
        rasp,
      });
    part(0.02, 0.19, [0, 380, 0.4, 520, 1, 440], [0, 0, 0.2, 0.6, 0.7, 0.45, 1, 0], 0.5);
    part(0.26, 0.17, [0, 520, 0.5, 690, 1, 640], [0, 0, 0.2, 0.7, 0.7, 0.6, 1, 0], 0.35);
    part(0.45, 0.4, [0, 600, 0.6, 830, 1, 780], [0, 0, 0.12, 0.75, 0.8, 0.95, 1, 0], 0.3);
    part(
      0.87,
      1.3,
      [0, 700, 0.12, 890, 0.4, 850, 0.75, 700, 0.92, 540, 1, 420],
      [0, 0, 0.06, 1, 0.45, 0.9, 0.8, 0.5, 1, 0],
      0.38,
    );
    return out;
  },

  // A street dog, "arf-arf": the pitch leaps up and falls as the jaw snaps open and shut.
  bark(rand) {
    const out = buffer(0.72);
    for (const [time, seconds, f, level] of [
      [0.01, 0.17, 1, 1],
      [0.39, 0.2, 0.92, 0.85],
    ] as const)
      voice(out, time, seconds, rand, {
        pitch: [0, 330 * f, 0.25, 640 * f, 0.5, 560 * f, 1, 270 * f],
        amp: [0, 0, 0.12, level, 0.35, level * 0.8, 0.6, level * 0.3, 1, 0],
        formants: [
          [[0, 500, 0.3, 1050, 1, 550], 3, 1],
          [[0, 1300, 0.3, 1850, 1, 1400], 4, 0.6],
          [3000, 4, 0.25],
        ],
        breath: 0.5,
        rasp: 0.6,
      });
    return out;
  },

  // A cat, "m-ee-ow": closed lips hum, the mouth opens on a bright vowel, then rounds shut.
  meow(rand) {
    const out = buffer(0.95);
    voice(out, 0.01, 0.9, rand, {
      pitch: [0, 460, 0.3, 640, 0.55, 610, 1, 390],
      amp: [0, 0, 0.1, 0.22, 0.28, 0.9, 0.55, 1, 0.8, 0.45, 1, 0],
      formants: [
        [[0, 420, 0.12, 450, 0.32, 950, 0.55, 1250, 1, 560], 4, 1],
        [[0, 1300, 0.12, 1500, 0.32, 2450, 0.55, 1800, 1, 950], 5, 1.3],
        [[0, 3000, 0.4, 3700, 1, 3000], 5, 0.7],
      ],
      breath: 0.06,
      rasp: 0.14,
    });
    return out;
  },

  // Tree sparrows (maya) on the wires: dry "chip" notes that shoot up and drop within 70 ms.
  chirp(rand) {
    const out = buffer(0.95);
    for (const [time, f, level] of [
      [0.01, 1, 0.9],
      [0.27, 1.07, 0.7],
      [0.44, 0.96, 1],
      [0.74, 1.03, 0.6],
    ] as const) {
      const seconds = between(rand, 0.06, 0.08);
      const top = 5100 * f;
      tone(
        out,
        time,
        seconds,
        [
          0,
          2900 * f,
          0.28,
          top,
          0.55,
          top * between(rand, 0.65, 0.85),
          0.72,
          top * between(rand, 0.7, 0.9),
          1,
          3000 * f,
        ],
        [0, 0, 0.18, level, 0.5, level * 0.55, 0.7, level * 0.8, 1, 0],
        [1, 0.14],
      );
    }
    return out;
  },

  // A pigeon: a soft "coo", a rolling "roo-coo-coo", and a falling last note, almost pure tones.
  coo(rand) {
    const out = buffer(2);
    const partials = [1, 0.22, 0.1, 0.03];
    tone(out, 0.02, 0.24, [0, 270, 0.5, 325, 1, 300], [0, 0, 0.4, 0.45, 1, 0], partials);
    // The throat flutters: short beats that run together.
    for (let k = 0; k < 13; k++) {
      const f = 315 + 95 * Math.sin((Math.PI * k) / 14);
      const g = 0.45 + 0.5 * Math.sin((Math.PI * (k + 1)) / 14);
      tone(
        out,
        0.33 + k * 0.045,
        0.062,
        [0, f, 0.5, f * 1.04, 1, f],
        [0, 0, 0.45, g, 1, 0],
        partials,
      );
    }
    tone(
      out,
      1.05,
      0.72,
      [0, 330, 0.25, 385, 0.6, 340, 1, 262],
      [0, 0, 0.2, 0.95, 0.6, 0.7, 1, 0],
      partials,
    );
    const air = filter(noise(out.length, rand), 'band', 700, 1, false);
    const loud = filter(out.map(Math.abs), 'low', 20, 0.6, false);
    return mix(
      out,
      air.map((v, i) => v * loud[i]!),
      0.35,
    );
  },

  // A duck: three falling quacks, a reedy buzz squeezed through a nasal bill.
  quack(rand) {
    const out = buffer(0.95);
    for (const [time, seconds, f, level] of [
      [0.01, 0.2, 265, 1],
      [0.3, 0.17, 250, 0.8],
      [0.56, 0.16, 236, 0.6],
    ] as const)
      voice(out, time, seconds, rand, {
        pitch: [0, f * 0.92, 0.3, f * 1.08, 1, f * 0.8],
        amp: [0, 0, 0.15, level, 0.6, level * 0.8, 1, 0],
        formants: [
          [[0, 900, 0.3, 1350, 1, 1050], 6, 1],
          [[0, 2100, 0.3, 2600, 1, 2300], 7, 0.8],
          [600, 3, 0.15],
        ],
        breath: 0.2,
        rasp: 0.45,
      });
    return out;
  },

  // A jeepney's paired horns, a third apart: a short toot, then a longer one a fourth higher.
  jeepHorn(rand) {
    const out = buffer(0.85);
    for (const [time, seconds, f] of [
      [0.01, 0.15, 370],
      [0.23, 0.55, 494],
    ] as const)
      for (const third of [1, 1.262]) horn(out, time, seconds, f * third, rand);
    return out;
  },

  // A tricycle's single small horn: a thin, buzzing "meep-meep".
  tricycleHorn(rand) {
    const out = buffer(0.55);
    horn(out, 0.01, 0.13, 455, rand, 3100);
    horn(out, 0.21, 0.28, 455, rand, 3100);
    return out;
  },

  // A thumb bell: the lever spins two loose washers against a small steel dome, twice.
  bikeBell(rand) {
    const out = buffer(1.9);
    for (const [start, hits] of [
      [0.01, 6],
      [0.42, 7],
    ] as const)
      for (let k = 0; k < hits; k++) {
        const time = start + k * between(rand, 0.036, 0.042);
        const g = between(rand, 0.6, 1);
        for (const [f, decay, level] of [
          [2310, 0.3, 1],
          [2322, 0.28, 0.8],
          [5480, 0.12, 0.5],
          [5515, 0.11, 0.4],
          [8900, 0.04, 0.25],
        ] as const)
          strike(out, time, f, decay, g * level, false);
      }
    return out;
  },
};

/** An electric horn: a steel diaphragm buzzing at `f`, sharpest where its trumpet resonates. */
function horn(
  out: Float32Array,
  time: number,
  seconds: number,
  f: number,
  rand: Rand,
  bright = 2300,
): void {
  const edge = 0.012 / seconds;
  voice(out, time, seconds, rand, {
    pitch: [0, f * 0.96, edge * 2, f, 1, f * 0.995],
    amp: [0, 0, edge, 1, 1 - edge * 2, 0.9, 1, 0],
    formants: [
      [f * 2.2, 1.2, 0.6],
      [bright, 2.5, 1],
    ],
    rasp: 0.03,
  });
}

// --- Finishing ----------------------------------------------------------------------------------

/** Centers a loop and brings it to a common loudness, rounding off peaks near full scale. */
function finishLoop(x: Float32Array): Float32Array {
  const n = x.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i]! / n;
  let power = 0;
  for (let i = 0; i < n; i++) power += (x[i]! - mean) ** 2 / n;
  const gain = 0.12 / Math.sqrt(power);
  for (let i = 0; i < n; i++) x[i] = 0.88 * Math.tanh(((x[i]! - mean) * gain) / 0.88);
  return x;
}

/** Takes out rumble below hearing, eases the last 50 ms to silence and sets the peak to 0.8. */
function finishShot(x: Float32Array): Float32Array {
  const n = x.length;
  const tail = 0.05 * SOUND_RATE;
  filter(x, 'high', 50, 0.7, false);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    x[i]! *= Math.min(1, (n - 1 - i) / tail);
    peak = Math.max(peak, Math.abs(x[i]!));
  }
  for (let i = 0; i < n; i++) x[i]! *= 0.8 / peak;
  return x;
}

/** Builds one sound: mono samples at `SOUND_RATE`, the same on every call. */
export function synthesize(name: SoundName): Float32Array {
  // Any seed works; the name's letters give each sound a different one.
  const rand = seeded([...name].reduce((seed, c) => seed * 31 + c.charCodeAt(0), 7));
  return name in LOOPS
    ? finishLoop(LOOPS[name as LoopName](rand))
    : finishShot(SHOTS[name as ShotName](rand));
}
