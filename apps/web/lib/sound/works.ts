/**
 * What is heard of those who work on the streets: a garbage truck, a road that is mended, and a new
 * building beside it.
 */
import {
  at,
  between,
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
  SOUND_RATE,
  strike,
  swell,
  tone,
} from './dsp';
import { engine } from './engines';
import { crackle, knock } from './places';

/** The house fronts it comes back from: s, and how loud. */
const STREET = [
  [0.07, 0.2],
  [0.16, 0.13],
  [0.29, 0.08],
] as const;

/**
 * A heavy hand bell: its lowest note, Hz, and what rings with it, as ratio, decay and level, in pairs
 * that beat slowly. Lower and rounder than an ice cream vendor's, and with a clean twelfth,
 * which the gong of a level crossing hasn't.
 */
const BELL_HZ = 540;
const BELL = [
  [1, 0.42, 1],
  [1.0015, 0.4, 0.5],
  [3, 0.26, 0.6],
  [3.008, 0.24, 0.4],
  [5.1, 0.09, 0.16],
] as const;
/** An arm swings it out and, a little slower, back, s; on the way back the clapper lands softer. */
const SWING = { out: 0.54, back: 0.68, softer: 0.62 } as const;

/** The steel of the hopper that a bag lands in. */
const HOPPER = [
  [86, 0.07, 0.8],
  [143, 0.06, 1],
  [262, 0.045, 0.6],
  [430, 0.03, 0.3],
] as const;

/** Blows a second of a jackhammer. */
const BLOWS = 19;

/** Boards on their beams, as the next floor is cast on them. */
const BOARDS = [
  [172, 0.034, 0.6],
  [305, 0.026, 1],
  [560, 0.016, 0.9],
  [1010, 0.008, 0.55],
] as const;
/** The head of a nail, Hz: the deeper it sits, the higher it rings. */
const NAIL = [1100, 1700] as const;
/** A steel bar that lies on others: it rings as any free bar does, but not for long. */
const BAR = [
  [330, 0.1, 0.55],
  [330 * 2.756, 0.075, 1],
  [330 * 5.404, 0.03, 0.35],
] as const;

/**
 * A small drum mixer. Its drum goes round 25 times a minute, as makers of small ones say, and has two
 * blades, each of which lifts some of the wet gravel and lets it slump back.
 */
const DRUM = { turn: 60 / 25, turns: 2, blades: 2 } as const;
/** How loud the load is, from one blade to the next: it creeps up, and falls. */
const LOAD: Curve = [0, 0.25, 0.2, 0.08, 0.55, 0.35, 0.72, 1, 1, 0.25];

/** One burst: it stumbles as the point bites, runs evenly, and dies as the trigger is let go. */
function hammer(
  out: Float32Array,
  [start, seconds]: readonly [number, number],
  size: number,
  rand: Rand,
): void {
  const breath = filter(noise(8192, rand), 'band', 420 * size, 0.8);
  const end = start + seconds;
  let time = start;
  for (let k = 0; time < end; k++) {
    const g = Math.min(1, (k + 2) / 6, (end - time) / 0.16 + 0.3) * between(rand, 0.8, 1);
    strike(out, time, 104 * size, 0.014, 0.6 * g, false);
    strike(out, time, 212 * size * between(rand, 0.98, 1.02), 0.011, 0.7 * g, false);
    // The steel itself, dulled by the ground it stands in.
    strike(out, time, 610 * size * between(rand, 0.97, 1.03), 0.007, 0.8 * g, false);
    puff(out, breath, time + 0.012, 0.004, 0.009, 0.9 * g, rand);
    time += ((k < 2 ? 1.7 : 1) * between(rand, 0.96, 1.04)) / (BLOWS * size);
  }
}

/** A blade is pushed through grit: noise that catches on one stone after another. */
function scrape(
  out: Float32Array,
  [time, seconds, level]: readonly [number, number, number],
  rand: Rand,
): void {
  const n = Math.round(seconds * SOUND_RATE);
  const grit = filter(noise(n, rand), 'band', [0, 620, 0.6, 1050, 1, 800], 1, false);
  const blade = filter(noise(n, rand), 'band', 1500, 3, false);
  const catches = swell(n, Math.round(60 * seconds), rand);
  const push: Curve = [0, 0, 0.18, 0.7, 0.65, 1, 1, 0];
  const start = Math.floor(time * SOUND_RATE);
  for (let i = 0; i < n; i++)
    out[start + i]! +=
      (grit[i]! + 0.3 * blade[i]!) * (0.2 + catches[i]! ** 2) * at(push, i / n) * level;
}

/** A shovelful lands: a soft heap, and the crumbs that roll off it. */
function heap(out: Float32Array, time: number, rand: Rand): void {
  const earth = filter(noise(8192, rand), 'low', 300, 0.7);
  puff(out, earth, time, 0.012, 0.045, 1.2, rand);
  strike(out, time, 96, 0.03, 0.32, false);
  puff(out, earth, time + between(rand, 0.06, 0.09), 0.015, 0.05, 0.55, rand);
  crackle(out, time + 0.03, 0.36, 34, [380, 1300], 0.4, rand);
}

export const WORK_LOOPS = {
  // A road roller: a slow, low engine, and what its drums grind along over.
  roller(rand) {
    const out = engine(rand, {
      seconds: 5.6,
      hum: 46,
      harmonics: [0.3, 0.8, 1, 0.75, 0.45, 0.25, 0.1],
      putter: 0.2,
      lope: 0.35,
    });
    const ground = filter(filter(noise(out.length, rand), 'low', 170, 0.8), 'high', 60);
    const stones = swell(out.length, 26, rand);
    return mix(
      out,
      ground.map((v, i) => v * (0.35 + 0.65 * stones[i]!)),
      2.4,
    );
  },

  // A concrete mixer: a soft low motor, and gravel that tumbles over and over in the drum.
  mixer(rand) {
    const seconds = DRUM.turn * DRUM.turns;
    const slumps = DRUM.turns * DRUM.blades;
    const motor = engine(rand, {
      ...{ seconds, hum: 58, harmonics: [0.7, 1, 0.45, 0.2, 0.08] },
      ...{ putter: 0.1, air: 0.15 },
    });
    const n = motor.length;
    const wet = filter(noise(n, rand), 'low', 430, 0.7);
    const out = motor.map((v, i) => 0.17 * v + 2.4 * wet[i]! * at(LOAD, ((i / n) * slumps) % 1));
    for (let k = 0; k < slumps; k++) {
      const time = ((k + 0.55 + between(rand, -0.05, 0.05)) * seconds) / slumps;
      crackle(out, time, 0.6, 50, [320, 1300], 1.6, rand);
    }
    return filter(out, 'low', 900, 0.6);
  },
} satisfies Record<string, Build>;

export const WORK_SHOTS = {
  // The garbage truck comes: whoever stands on its step swings a bell, three times out and back,
  // unhurried. Or twice, and after a rest once more.
  truckBell(rand, take) {
    const swings = nth(
      [
        [0, 1, 2],
        [0, 1, 2.6],
      ],
      take,
    );
    const out = buffer(5.2);
    const clap = filter(noise(8192, rand), 'band', 1500, 0.8);
    for (const swing of swings) {
      const start = 0.02 + swing * (SWING.out + SWING.back) + between(rand, 0, 0.03);
      for (const [time, level] of [
        [start, between(rand, 0.9, 1)],
        [start + SWING.out + between(rand, -0.02, 0.02), SWING.softer],
      ] as const) {
        for (const [ratio, decay, share] of BELL)
          strike(out, time, BELL_HZ * ratio, decay, share * level, false);
        puff(out, clap, time, 0.0006, 0.004, 0.35 * level, rand);
      }
    }
    return echo(filter(out, 'low', 3200, 0.6, false), STREET, 1400, false);
  },

  // A bus or truck backs up: its beeper behind, twice, one plain note. Another is a little lower.
  reverseBeep(rand, take) {
    const out = buffer(1.85);
    const f = nth([1080, 960], take);
    for (const time of [0.02, 1.02])
      tone(out, time, 0.42, f, [0, 0, 0.03, 0.8, 0.95, 0.8, 1, 0], [1, 0.12, 0.05]);
    return echo(filter(out, 'low', 2600, 0.6, false), STREET, 1400, false);
  },

  // A bag of garbage lands in the hopper: soft and heavy, on steel. Or a fuller one, or two small
  // ones, with a bottle in the second.
  bagThud(rand, take) {
    const { size, bags, bottle } = nth(
      [
        { size: 1, bags: [[0.01, 1]], bottle: 0 },
        { size: 0.82, bags: [[0.01, 1]], bottle: 0 },
        {
          size: 1.15,
          bags: [
            [0.01, 0.75],
            [0.34, 1],
          ],
          bottle: 0.39,
        },
      ] as const,
      take,
    );
    const out = buffer(0.95);
    const steel = HOPPER.map(([f, decay, share]) => [f * size, decay / size, share] as const);
    const slump = filter(noise(8192, rand), 'low', 380 * size, 0.7);
    for (const [time, level] of bags) {
      knock(out, time, 0.8 * level, steel, rand, false);
      puff(out, slump, time, 0.006, 0.04, 1.6 * level, rand);
      // The plastic, as it settles.
      crackle(out, time + 0.02, 0.32, 50, [700, 2000], 0.32 * level, rand);
    }
    if (bottle) {
      strike(out, bottle, 1720, 0.03, 0.14, false);
      strike(out, bottle + 0.085, 1720, 0.03, 0.07, false);
    }
    return filter(out, 'low', 2400, 0.6, false);
  },

  // The compactor: its pump whines up and strains as the blade meets the load, which crunches and
  // gives. Or the blade has to push twice.
  compactor(rand, take) {
    const { whine, bites } = nth<{ whine: Curve; bites: readonly (readonly [number, number])[] }>(
      [
        {
          whine: [0, 150, 0.1, 268, 0.34, 276, 0.5, 222, 0.7, 206, 0.76, 262, 0.9, 268, 1, 150],
          bites: [[1.25, 1.05]],
        },
        {
          whine: [
            0, 150, 0.1, 250, 0.22, 256, 0.34, 204, 0.42, 250, 0.52, 254, 0.7, 192, 0.77, 246, 0.9,
            250, 1, 150,
          ],
          bites: [
            [0.8, 0.5],
            [1.75, 0.75],
          ],
        },
      ],
      take,
    );
    const seconds = 3.3;
    const out = buffer(seconds + 0.5);
    const times = (curve: Curve, by: number) => curve.map((v, i) => (i % 2 ? v * by : v));
    const amp = [0, 0, 0.08, 0.5, 0.35, 0.55, 0.6, 0.8, 0.72, 0.5, 0.92, 0.45, 1, 0];
    // Two gears that don't quite agree.
    for (const [apart, level] of [
      [1, 0.34],
      [1.013, 0.2],
    ] as const)
      tone(out, 0.01, seconds, times(whine, apart), times(amp, level), [1, 0.55, 0.3, 0.12]);
    const load = filter(noise(16384, rand), 'low', 340, 0.8);
    for (const [time, length] of bites) {
      crackle(out, time, length, Math.round(170 * length), [240, 1500], 1.1, rand);
      for (let t = 0; t < length; t += between(rand, 0.09, 0.2))
        puff(out, load, time + t, 0.01, 0.035, between(rand, 0.4, 1.1), rand);
    }
    // The blade comes home.
    knock(out, 0.93 * seconds, 0.5, HOPPER, rand, false);
    return echo(filter(out, 'low', 1700, 0.6, false), STREET, 1000, false);
  },

  // A jackhammer as it is heard from down the street: a dull rattle, without its hiss and its ring.
  // One burst, a longer and slower one, or two short ones.
  jackhammer(rand, take) {
    const { size, bursts } = nth<{ size: number; bursts: readonly (readonly [number, number])[] }>(
      [
        { size: 1, bursts: [[0.02, 1.25]] },
        { size: 0.92, bursts: [[0.02, 1.7]] },
        {
          size: 1.06,
          bursts: [
            [0.02, 0.5],
            [0.95, 0.8],
          ],
        },
      ],
      take,
    );
    const [start, seconds] = bursts.at(-1)!;
    const out = buffer(start + seconds + 0.4);
    for (const burst of bursts) hammer(out, burst, size, rand);
    return echo(filter(out, 'low', 900, 0.6, false), STREET, 700, false);
  },

  // A shovel bites into the ground, and what was on it falls beside the pit. Another digger is
  // slower, a third pushes twice.
  shovel(rand, take) {
    const { scrapes, falls } = nth(
      [
        { scrapes: [[0.01, 0.36, 1]], falls: 0.82 },
        { scrapes: [[0.01, 0.52, 0.9]], falls: 1.15 },
        {
          scrapes: [
            [0.01, 0.2, 0.7],
            [0.29, 0.34, 1],
          ],
          falls: 1.05,
        },
      ] as const,
      take,
    );
    const out = buffer(falls + 0.55);
    for (const push of scrapes) scrape(out, push, rand);
    heap(out, falls, rand);
    return filter(out, 'low', 2000, 0.6, false);
  },

  // A nail is driven into the boards for the next floor: a tap or two to set it, and then home. Or a
  // heavy hand that needs no tap, a quick one, or one who stops to look.
  hammering(rand, take) {
    const { size, blows } = nth<{ size: number; blows: readonly (readonly [number, number])[] }>(
      [
        {
          size: 1,
          blows: [
            [0.01, 0.35],
            [0.33, 0.42],
            [0.79, 0.85],
            [1.21, 1],
            [1.6, 0.92],
          ],
        },
        {
          size: 0.88,
          blows: [
            [0.01, 0.85],
            [0.52, 1],
            [0.98, 0.8],
          ],
        },
        {
          size: 1.12,
          blows: [
            [0.01, 0.3],
            [0.22, 0.36],
            [0.47, 0.33],
            [0.87, 0.85],
            [1.2, 1],
          ],
        },
        {
          size: 0.95,
          blows: [
            [0.01, 0.75],
            [0.4, 1],
            [1.13, 0.65],
            [1.48, 0.9],
          ],
        },
      ],
      take,
    );
    const out = buffer(blows.at(-1)![0] + 0.5);
    const boards = BOARDS.map(([f, decay, share]) => [f * size, decay / size, share] as const);
    const slap = filter(noise(8192, rand), 'band', 900 * size, 0.8);
    blows.forEach(([due, level], k) => {
      const time = due + (k && between(rand, -0.02, 0.02));
      knock(out, time, level, boards, rand, false);
      const deep = k / (blows.length - 1);
      strike(out, time, size * (NAIL[0] + (NAIL[1] - NAIL[0]) * deep), 0.012, 0.3 * level, false);
      puff(out, slap, time, 0.0008, 0.005, 0.8 * level, rand);
    });
    return echo(filter(out, 'low', 2300, 0.6, false), STREET, 800, false);
  },

  // A steel bar is laid down on the others, and bounces until it lies. Or two of them, or one that is
  // knocked into its place.
  clank(rand, take) {
    const { size, hits } = nth(
      [
        {
          size: 1,
          hits: [
            [0.01, 1],
            [0.15, 0.5],
            [0.235, 0.3],
            [0.285, 0.18],
          ],
        },
        {
          size: 0.86,
          hits: [
            [0.01, 0.6],
            [0.31, 1],
            [0.44, 0.45],
            [0.52, 0.25],
          ],
        },
        {
          size: 1.15,
          hits: [
            [0.01, 0.6],
            [0.43, 0.9],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(hits.at(-1)![0] + 0.9);
    const bar = BAR.map(([f, decay, share]) => [f * size, decay, share] as const);
    const dull = filter(noise(8192, rand), 'band', 700, 0.8);
    for (const [time, level] of hits) {
      knock(out, time, 0.7 * level, bar, rand, false);
      // What it lies on.
      strike(out, time, 148, 0.03, 0.6 * level, false);
      puff(out, dull, time, 0.0008, 0.005, 0.5 * level, rand);
    }
    return echo(filter(out, 'low', 2000, 0.6, false), STREET, 1100, false);
  },
} satisfies Record<string, Build>;
