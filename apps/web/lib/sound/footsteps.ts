import {
  at,
  between,
  bubble,
  buffer,
  type Build,
  type Curve,
  echo,
  filter,
  noise,
  nth,
  puff,
  type Rand,
  resonate,
  SOUND_RATE,
  strike,
} from './dsp';
import { FEET, SHOES } from './takes';

interface Shoe {
  /** How long after the heel the ball of the foot lands, in seconds, and how hard next to it. */
  roll: number;
  ball: number;
  /** How fast the sole lands and lets go, in seconds, and where its blow is dulled, in Hz. */
  rise: number;
  fall: number;
  bright: number;
  /** How much it brushes over the ground. */
  scuff: number;
  /** How hard its loose end slaps up against the heel. */
  slap?: number;
}
const WORN: Record<(typeof SHOES)[number], Shoe> = {
  // Tsinelas: a flat foam sole that lands almost at once.
  slippers: {
    roll: 0.045,
    ball: 0.6,
    rise: 0.002,
    fall: 0.006,
    bright: 900,
    scuff: 1,
    slap: 0.12,
  },
  // Work shoes have rubber soles too: heavier, with no heel to click.
  shoes: { roll: 0.11, ball: 0.75, rise: 0.003, fall: 0.006, bright: 800, scuff: 0.8 },
  // Rubber rolls from one to the other.
  sneakers: { roll: 0.08, ball: 0.8, rise: 0.003, fall: 0.006, bright: 1000, scuff: 0.8 },
};

interface Foot {
  /** Its timing, the weight on the ball of the foot, and the note of the spot it lands on. */
  pace: number;
  lean: number;
  tune: number;
  /** How far it drags. */
  drag: number;
}
/** Right, left, right, and a left that comes up a little late and drags. */
const STRIDES: readonly Foot[] = [
  { pace: 1, lean: 1, tune: 1, drag: 0 },
  { pace: 1.14, lean: 0.82, tune: 0.95, drag: 0.15 },
  { pace: 0.9, lean: 1.15, tune: 1.04, drag: 0 },
  { pace: 1.05, lean: 0.9, tune: 0.98, drag: 1 },
];

interface Ground {
  seconds: number;
  /** What a blow wakes in it: notes in Hz, how clearly each rings, and its level. */
  modes: readonly (readonly [f: number, q: number, gain: number])[];
  /** How far it gives underfoot, in seconds that it adds to a blow. */
  give: number;
  /** How hard a slipper springs back from it. */
  spring: number;
  /** How hard it knocks once more as it settles. */
  loose?: number;
  /** Loose bits, which move in small slides while the foot presses down. */
  grains?: {
    slides: number;
    each: number;
    /** How long the foot keeps them moving and how long one slide takes, in seconds. */
    press: number;
    spread: number;
    /** The notes of the biggest and the smallest, in Hz, how many cycles each rings, and its level. */
    low: number;
    high: number;
    cycles: number;
    level: number;
  };
  /** The sole brushing over it: note, level, how crackly (an odd power), rise and fall. */
  brush: { f: number; q: number; level: number; rough: number; rise: number; fall: number };
  /** Where its sound is dulled, in Hz. */
  dull: number | Curve;
  /** What only this ground does, once the foot is on it at `heel` and `ball`. */
  extra?: (out: Float32Array, heel: number, ball: number, rand: Rand) => void;
}

/** One footfall: the shoe's blows ring the ground, its loose bits move and the sole brushes it. */
const footfall =
  (ground: Ground): Build =>
  (rand, take) => {
    const { give, spring, loose, grains, brush } = ground;
    const shoe = WORN[nth(SHOES, Math.floor(take / FEET))];
    const foot = nth(STRIDES, take);
    const heel = 0.012;
    // Soft ground takes the whole foot sooner.
    const ball = heel + shoe.roll * foot.pace * (1 - 20 * give);
    const landings = [
      [heel, 1],
      [ball, shoe.ball * foot.lean],
    ] as const;
    const slap = heel + 0.11 * foot.pace;

    const force = buffer(ground.seconds);
    const sole = noise(4096, rand).map((v) => 1 + 0.6 * v);
    const blow = (time: number, g: number) =>
      puff(force, sole, time, shoe.rise + give, shoe.fall + give, g, rand);
    for (const [time, g] of landings) blow(time, g);
    if (loose) blow(ball + 0.05 * foot.pace, loose);
    if (shoe.slap) blow(slap, 0.3 * spring);
    filter(force, 'low', shoe.bright, 0.6, false);
    const out = resonate(
      force,
      ground.modes.map(([f, q, gain]) => [f * foot.tune, q, gain]),
      0,
      false,
    );
    if (shoe.slap) {
      const pat = filter(noise(8192, rand), 'band', 1000, 0.7);
      puff(out, pat, slap, 0.003, 0.007, shoe.slap * spring, rand);
    }

    const crackle = noise(8192, rand).map((v) => v ** brush.rough);
    const air = filter(crackle, 'band', brush.f, brush.q);
    const level = brush.level * shoe.scuff;
    for (const [time, g] of landings) {
      puff(out, air, time, brush.rise, brush.fall, level * g, rand);
      if (grains) crumble(out, time, g, grains, rand);
    }
    if (foot.drag) puff(out, air, ball + 0.06, 0.04, 0.03, 0.6 * level * foot.drag, rand);
    ground.extra?.(out, heel, ball, rand);
    return filter(soften(out), 'low', ground.dull, 0.55, false);
  };

/** Rounds off the sharpest peaks, which would click, so that no foot stands out from the others. */
function soften(x: Float32Array): Float32Array {
  const energy = x.reduce((sum, v) => sum + v * v, 0);
  // Four times the level it would have if it lasted a tenth of a second.
  const limit = 4 * Math.sqrt(energy / (0.1 * SOUND_RATE));
  return x.map((v) => Math.tanh(v / limit));
}

/** Sets loose bits moving: a few big ones among many small ones, which sound higher and fainter. */
function crumble(
  out: Float32Array,
  time: number,
  g: number,
  { slides, each, press, spread, low, high, cycles, level }: NonNullable<Ground['grains']>,
  rand: Rand,
): void {
  for (let s = 0; s < slides * g; s++) {
    const late = (rand() * (rand() + rand())) / 2;
    const start = time + press * late;
    // The last ones only trickle.
    const fade = level * (1 - late) ** 2;
    for (let k = 0; k < each; k++) {
      const size = 0.12 / (0.12 + rand());
      const f = low * (high / low) ** (rand() * (1.2 - size));
      strike(out, start + (spread * (rand() + rand())) / 2, f, cycles / f, fade * size, false);
    }
  }
}

export const STEP_SHOTS = {
  // Hard and dry, with a little sand on it.
  stepConcrete: footfall({
    seconds: 0.42,
    modes: [
      [190, 2.2, 0.8],
      [560, 3, 0.8],
      [1300, 3.5, 1.6],
      [2400, 3.5, 2],
    ],
    give: 0,
    spring: 1,
    grains: {
      slides: 9,
      each: 1,
      press: 0.1,
      spread: 0.013,
      low: 2600,
      high: 4600,
      cycles: 1.8,
      level: 0.08,
    },
    brush: { f: 2300, q: 0.6, level: 0.1, rough: 3, rise: 0.003, fall: 0.018 },
    dull: 4800,
  }),
  // Rougher and duller: more sand scrapes than stone knocks.
  stepAsphalt: footfall({
    seconds: 0.42,
    modes: [
      [140, 1.5, 0.8],
      [330, 1.3, 0.8],
      [700, 1.2, 0.35],
    ],
    give: 0.0015,
    spring: 0.7,
    grains: {
      slides: 40,
      each: 2,
      press: 0.2,
      spread: 0.013,
      low: 800,
      high: 2400,
      cycles: 1.3,
      level: 0.12,
    },
    brush: { f: 1100, q: 0.7, level: 0.4, rough: 5, rise: 0.02, fall: 0.028 },
    dull: 2600,
  }),
  // A clean tap, and the walls or arcades around it.
  stepTile: footfall({
    seconds: 0.6,
    modes: [
      [260, 2.5, 0.4],
      [620, 3, 0.5],
      [1150, 6, 2],
      [1980, 7, 3],
      [3300, 8, 3.4],
    ],
    give: 0,
    spring: 1,
    brush: { f: 3000, q: 0.9, level: 0.02, rough: 1, rise: 0.01, fall: 0.015 },
    dull: 5200,
    extra(out) {
      for (const taps of [
        [
          [0.017, 0.34],
          [0.029, 0.3],
          [0.046, 0.24],
        ],
        [
          [0.037, 0.36],
          [0.079, 0.28],
          [0.127, 0.2],
        ],
      ] as const)
        echo(out, taps, 2400, false);
    },
  }),
  // Hollow planks, one of which knocks on its beam as the foot leaves.
  stepWood: footfall({
    seconds: 0.5,
    modes: [
      [122, 7, 0.6],
      [212, 14, 1.2],
      [355, 16, 1.3],
      [590, 16, 1.6],
      [930, 12, 1.4],
    ],
    give: 0.0005,
    spring: 0.8,
    loose: 0.2,
    brush: { f: 1300, q: 0.8, level: 0.03, rough: 3, rise: 0.01, fall: 0.015 },
    dull: 2600,
  }),
  // Stones shift and grind under the heel, then under the ball of the foot.
  stepGravel: footfall({
    seconds: 0.5,
    modes: [
      [150, 1.2, 0.9],
      [420, 1.2, 1],
    ],
    give: 0.005,
    spring: 0.35,
    grains: {
      slides: 13,
      each: 5,
      press: 0.26,
      spread: 0.021,
      low: 900,
      high: 5200,
      cycles: 1.8,
      level: 0.5,
    },
    brush: { f: 900, q: 0.6, level: 0.3, rough: 15, rise: 0.02, fall: 0.03 },
    dull: 4200,
  }),
  // Packed dirt: a dull thud and a few crumbs of soil.
  stepEarth: footfall({
    seconds: 0.42,
    modes: [
      [100, 1.6, 0.45],
      [190, 1.4, 1],
      [330, 1.2, 0.4],
    ],
    give: 0.009,
    spring: 0.5,
    grains: {
      slides: 12,
      each: 2,
      press: 0.2,
      spread: 0.026,
      low: 700,
      high: 1900,
      cycles: 1.2,
      level: 0.03,
    },
    brush: { f: 550, q: 0.6, level: 0.12, rough: 3, rise: 0.02, fall: 0.03 },
    dull: 1300,
  }),
  // Blades fold and slide along the sole: a swish, brightest as the foot settles.
  stepGrass: footfall({
    seconds: 0.6,
    modes: [
      [130, 1.2, 0.6],
      [280, 1, 0.4],
    ],
    give: 0.014,
    spring: 0.25,
    grains: {
      slides: 12,
      each: 3,
      press: 0.24,
      spread: 0.039,
      low: 1200,
      high: 2800,
      cycles: 1.2,
      level: 0.12,
    },
    brush: { f: 1550, q: 0.5, level: 1.6, rough: 9, rise: 0.06, fall: 0.05 },
    dull: [0, 1200, 0.22, 3000, 1, 1000],
  }),
  // Dry leaves crumple: papery crackles in bunches, with hardly a body to them.
  stepLeaves: footfall({
    seconds: 0.5,
    modes: [[180, 1.2, 0.3]],
    give: 0.008,
    spring: 0.25,
    grains: {
      slides: 10,
      each: 12,
      press: 0.32,
      spread: 0.034,
      low: 2300,
      high: 4800,
      cycles: 1.1,
      level: 0.5,
    },
    brush: { f: 3000, q: 0.8, level: 0.45, rough: 15, rise: 0.04, fall: 0.045 },
    dull: 4700,
  }),
  // The foot sinks in with a soft squelch, and the mud lets go of it with a small suck.
  stepMud: footfall({
    seconds: 0.55,
    modes: [
      [115, 1.4, 0.5],
      [240, 1.6, 0.7],
    ],
    give: 0.012,
    spring: 0.2,
    brush: { f: 500, q: 0.8, level: 0.3, rough: 3, rise: 0.03, fall: 0.04 },
    dull: 2200,
    extra(out, heel, ball, rand) {
      const n = out.length;
      const t = (seconds: number) => (seconds * SOUND_RATE) / n;
      const lift = ball + 0.2;
      const wet = filter(
        noise(n, rand).map((v) => v ** 3),
        'band',
        [0, 950, t(ball), 420, t(lift), 380, t(lift + 0.08), 1050],
        2.2,
        false,
      );
      const amp = [
        0,
        0,
        t(heel + 0.03),
        0.7,
        t(ball + 0.03),
        0.5,
        t(lift - 0.03),
        0.06,
        t(lift + 0.05),
        0.28,
        t(lift + 0.09),
        0,
      ];
      for (let i = 0; i < n; i++) out[i]! += wet[i]! * at(amp, i / n);
      for (let k = 0; k < 5; k++)
        bubble(
          out,
          between(rand, heel + 0.02, ball + 0.08),
          between(rand, 320, 800),
          between(rand, 0.02, 0.07),
        );
    },
  }),
  // The sidewalk under a film of rain: a small splat, and droplets that fall back.
  stepWet: footfall({
    seconds: 0.45,
    modes: [
      [190, 2.2, 0.5],
      [560, 3, 0.8],
      [1300, 3, 0.9],
    ],
    give: 0.0005,
    spring: 1,
    grains: {
      slides: 9,
      each: 1,
      press: 0.26,
      spread: 0.013,
      low: 1400,
      high: 3600,
      cycles: 4,
      level: 0.12,
    },
    brush: { f: 1700, q: 0.6, level: 0.4, rough: 1, rise: 0.005, fall: 0.022 },
    dull: 4200,
    extra(out, heel, ball, rand) {
      for (let k = 0; k < 4; k++)
        bubble(
          out,
          between(rand, heel, ball + 0.1),
          between(rand, 700, 1900),
          between(rand, 0.01, 0.04),
        );
    },
  }),
} satisfies Record<string, Build>;
