/**
 * What is heard of whoever is in the river (wild.ts `Cues`): a carabao that bathes, a fisher with a
 * cast net, and a boat, whose waves come ashore after it. All of it is water that gives way and closes
 * again, so the top is dulled everywhere: drops, never a hiss.
 */
import {
  at,
  between,
  bubble,
  buffer,
  type Build,
  type Curve,
  filter,
  mix,
  noise,
  nth,
  puff,
  type Rand,
  SOUND_RATE,
  strike,
  tone,
} from './dsp';

/** Water pushed about: when, how long until it is at its most, how long it takes to sink, how much. */
type Push = readonly [time: number, rise: number, fall: number, level: number];

/** A heavy body that lets itself fall over in the shallows. */
interface Flop {
  /** The note the water has under so much weight, Hz, and how long it holds, s. */
  weight: Curve;
  sinks: number;
  /** The water it shoves aside, first below and then on top. */
  shoves: readonly Push[];
  washes: readonly Push[];
  /** Where the wash lies, Hz: mud is thicker than water. */
  wash: number;
  /** The air that comes up as the water closes over: from when to when, s, and how many big gulps. */
  closes: readonly [from: number, to: number, gulps: number];
}
const FLOPS: readonly Flop[] = [
  // It heaves itself up and lets go: one great shove, and the water falls back in.
  {
    weight: [0, 128, 0.35, 88, 1, 64],
    sinks: 0.34,
    shoves: [
      [0.012, 0.045, 0.085, 1],
      [0.36, 0.07, 0.08, 0.4],
    ],
    washes: [
      [0.05, 0.07, 0.1, 0.5],
      [0.4, 0.08, 0.1, 0.24],
    ],
    wash: 620,
    closes: [0.24, 0.72, 5],
  },
  // It rolls onto its side in no hurry, and then a little farther.
  {
    weight: [0, 96, 0.4, 104, 1, 60],
    sinks: 0.46,
    shoves: [
      [0.012, 0.11, 0.09, 0.8],
      [0.3, 0.07, 0.1, 0.75],
    ],
    washes: [
      [0.06, 0.11, 0.09, 0.42],
      [0.35, 0.08, 0.13, 0.52],
    ],
    wash: 520,
    closes: [0.42, 0.86, 6],
  },
  // Down in the mud, "flump": thick and short, and the mud lets go of it in fat bubbles.
  {
    weight: [0, 112, 0.3, 80, 1, 58],
    sinks: 0.28,
    shoves: [
      [0.012, 0.035, 0.07, 1],
      [0.27, 0.05, 0.05, 0.3],
    ],
    washes: [[0.04, 0.05, 0.09, 0.5]],
    wash: 480,
    closes: [0.2, 0.66, 8],
  },
];

/** A breath let out through the nose: when, how long, how hard, and how much the nostrils flap. */
type Breath = readonly [time: number, seconds: number, level: number, flap: number];
const SNORTS: readonly (readonly Breath[])[] = [
  [[0.008, 0.36, 1, 0.25]],
  // Water in its nose: it flaps, "pfrrr".
  [[0.008, 0.46, 1, 0.75]],
  // A short one to clear it, and then the rest.
  [
    [0.008, 0.16, 0.7, 0.15],
    [0.22, 0.34, 1, 0.35],
  ],
];
/** How fast they flap, times a second, as the breath sets off and as it runs out. */
const FLAPS: Curve = [0, 34, 1, 21];

/** A cast net that lands on the water, spread out flat. */
interface Cast {
  /** The small weights all round its rim: from when to when they go in, s, and how many. */
  rim: readonly [from: number, to: number, count: number];
  slaps: readonly Push[];
  /** What patters down after it, and until when, s. */
  patter: readonly [count: number, until: number];
}
const CASTS: readonly Cast[] = [
  // A full circle, all of it at once.
  { rim: [0.01, 0.13, 46], slaps: [[0.02, 0.035, 0.06, 1]], patter: [11, 0.62] },
  // It opened a little late on one side.
  {
    rim: [0.01, 0.17, 42],
    slaps: [
      [0.015, 0.03, 0.045, 0.7],
      [0.085, 0.03, 0.06, 0.85],
    ],
    patter: [9, 0.6],
  },
  // From higher up: it lies down softly, and drips for longer.
  { rim: [0.01, 0.15, 36], slaps: [[0.02, 0.055, 0.07, 0.85]], patter: [15, 0.78] },
];

/** The net drawn in, hand over hand: when each hand pulls, s, how hard, and what drips off it then. */
type Pull = readonly [time: number, level: number, drips: readonly number[]];
const HAULS: readonly (readonly Pull[])[] = [
  [
    [0.01, 0.8, [860]],
    [0.4, 1, [1080, 780]],
  ],
  [
    [0.01, 1, [700, 1180]],
    [0.46, 0.65, [940]],
  ],
  // Three short pulls.
  [
    [0.01, 0.7, [1010]],
    [0.29, 0.9, [760]],
    [0.58, 0.75, [1240]],
  ],
];

/** A boat's wave that runs out on the bank. */
interface Landing {
  /** It washes up over mud and grass, and then slaps there a few more times, ever more softly. */
  washes: readonly Push[];
  laps: readonly Push[];
  /** The air that each lap lets go under the bank's edge, Hz. */
  gulps: readonly number[];
}
const LANDINGS: readonly Landing[] = [
  // A long wash, and two laps after it.
  {
    washes: [[0.01, 0.24, 0.16, 1]],
    laps: [
      [0.62, 0.07, 0.07, 0.7],
      [1.06, 0.08, 0.08, 0.45],
    ],
    gulps: [430, 520, 360],
  },
  // Three small ones in a row, the second of them the strongest.
  {
    washes: [[0.01, 0.17, 0.12, 0.7]],
    laps: [
      [0.44, 0.08, 0.08, 0.95],
      [0.84, 0.07, 0.07, 0.6],
      [1.2, 0.08, 0.07, 0.35],
    ],
    gulps: [500, 390, 460],
  },
  // It runs up in two goes, and one lap is left of it.
  {
    washes: [
      [0.01, 0.18, 0.1, 0.8],
      [0.36, 0.16, 0.16, 0.85],
    ],
    laps: [[1.02, 0.08, 0.08, 0.5]],
    gulps: [340, 440],
  },
];

/** Water that `pushes` move, out of noise around `f` Hz. */
function shove(out: Float32Array, f: number, pushes: readonly Push[], gain: number, rand: Rand) {
  const water = filter(filter(noise(16384, rand), 'band', f, 0.6), 'low', 2.6 * f, 0.6);
  for (const [time, rise, fall, level] of pushes)
    puff(out, water, time, rise, fall, gain * level, rand);
}

export const RIVER_SHOTS = {
  // A carabao flops over in the shallows: the weight of it, the water it shoves aside, and the air
  // that comes up in slow gulps where the water closes.
  wallow(rand, take) {
    const { weight, sinks, shoves, washes, wash, closes } = nth(FLOPS, take);
    const out = buffer(1.15);
    tone(out, 0.012, sinks, weight, [0, 0, 0.16, 0.5, 0.45, 0.3, 1, 0], [1, 0.6, 0.25]);
    shove(out, 230, shoves, 3.2, rand);
    shove(out, wash, washes, 4.4, rand);
    const [from, to, gulps] = closes;
    for (let i = 0; i < gulps; i++) {
      const time = from + ((to - from) * (i + 0.7 * rand())) / gulps;
      bubble(out, time, between(rand, 210, 390), 0.55 * (1 - (0.5 * i) / gulps));
    }
    for (let i = 0; i < 20; i++) {
      const late = rand() ** 1.3;
      const f = 480 * 2 ** (1.2 * rand());
      bubble(out, 0.12 + 0.74 * late, f, 0.4 * (1 - 0.7 * late) * rand());
    }
    return filter(out, 'low', 1900, 0.6, false);
  },

  // It blows the water out of its nose: air through two wide nostrils, with no voice in it.
  snort(rand, take) {
    const breaths = nth(SNORTS, take);
    const last = breaths.at(-1)!;
    const out = buffer(last[0] + last[1] + 0.06);
    for (const [time, seconds, level, flap] of breaths) {
      const n = Math.floor(seconds * SOUND_RATE);
      const air = noise(n, rand);
      const puffed = filter(air.slice(), 'band', [0, 290, 0.2, 410, 1, 260], 1.1, false);
      mix(puffed, filter(air, 'band', [0, 640, 0.2, 900, 1, 600], 1.4, false), 0.5);
      const amp = [0, 0, 0.14, 1, 0.42, 0.5, 1, 0];
      let beat = 0;
      for (let i = 0; i < n; i++) {
        const u = i / n;
        beat += at(FLAPS, u) / SOUND_RATE;
        // They hang loose only once the first of the breath is out.
        const loose = flap * Math.min(1, Math.max(0, (u - 0.1) / 0.25));
        const shut = 0.5 - 0.5 * Math.cos(2 * Math.PI * beat);
        puffed[i]! *= level * at(amp, u) * (1 - loose * shut);
      }
      mix(out, puffed, 1, time * SOUND_RATE);
    }
    return filter(out, 'low', 1250, 0.6, false);
  },

  // A cast net lands: dozens of little weights prick the water all round it, the mesh lies down with
  // one soft broad slap, and a few drops patter after it.
  castNet(rand, take) {
    const { rim, slaps, patter } = nth(CASTS, take);
    const out = buffer(0.95);
    shove(out, 560, slaps, 1.7, rand);
    const [from, to, count] = rim;
    for (let i = 0; i < count; i++) {
      // Most of them in the middle of it, as a circle meets the water that isn't quite level.
      const time = from + ((to - from) * (i + rand() + count * rand())) / (2 * count);
      const f = 780 * 2 ** (1.4 * rand());
      strike(out, time, 1.25 * f, 5 / f, between(rand, 0.12, 0.42), false);
      // Every other one takes a little air down with it.
      if (i % 2) bubble(out, time + 0.004, f, between(rand, 0.1, 0.28));
    }
    const [drops, until] = patter;
    for (let i = 0; i < drops; i++) {
      const late = (i + rand()) / drops;
      const f = 700 * 2 ** (1.4 * rand());
      bubble(out, to + 0.04 + (until - to) * late ** 1.2, f, 0.24 * (1 - 0.75 * late));
    }
    return filter(out, 'low', 3000, 0.6, false);
  },

  // The net is drawn in: at every pull the water swirls about the hands, and a drop or two falls off
  // the mesh.
  haul(rand, take) {
    const pulls = nth(HAULS, take);
    const out = buffer(0.98);
    for (const [time, level, drips] of pulls) {
      shove(out, 430, [[time, 0.09, 0.06, level]], 0.75, rand);
      drips.forEach((f, i) => {
        const falls = time + 0.13 + 0.12 * i + 0.03 * rand();
        const g = 0.42 * level * (1 - 0.3 * i);
        bubble(out, falls, f, g);
        // The ring of the hole it leaves, as after a plop (touch.ts).
        bubble(out, falls + 0.035, 0.62 * f, 0.4 * g);
      });
    }
    return filter(out, 'low', 2200, 0.6, false);
  },

  // The waves of a boat reach the bank: water runs up over mud and grass, and laps at it a few times,
  // with a gulp of air at each.
  lap(rand, take) {
    const { washes, laps, gulps } = nth(LANDINGS, take);
    const out = buffer(1.6);
    shove(out, 420, washes, 1, rand);
    shove(out, 620, laps, 0.9, rand);
    laps.forEach(([time, rise, , level], i) => {
      const f = nth(gulps, i);
      bubble(out, time + rise, f, 0.3 * level);
      bubble(out, time + rise + between(rand, 0.05, 0.1), 1.3 * f, 0.16 * level);
    });
    return filter(out, 'low', 1900, 0.6, false);
  },
} satisfies Record<string, Build>;
