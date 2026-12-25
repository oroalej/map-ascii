/** What answers when the visitor touches the map: a tree, grass, water, a door, or someone cross. */
import {
  at,
  between,
  bubble,
  buffer,
  type Build,
  echo,
  filter,
  mix,
  noise,
  nth,
  puff,
  type Rand,
  strike,
  tone,
  voice,
} from './dsp';
import { ALARM_BARS } from './takes';
import { crackle, type Hit, knock, type Line, replay, say, tune } from './places';

/** Noise made of separate grains over a faint hiss: `share` is how many samples hold one. */
function grains(n: number, share: number, rand: Rand): Float32Array {
  const x = noise(n, rand);
  for (let i = 0; i < n; i++) if (rand() > share) x[i]! *= 0.12;
  return x;
}

/** What falls into the water: how big (as the note of the air it traps), and the drops after it. */
interface Plop {
  note: number;
  slap: number;
  drops: readonly (readonly [time: number, note: number, gain: number])[];
}
const PLOPS: readonly Plop[] = [
  {
    note: 330,
    slap: 0.3,
    drops: [
      [0.3, 980, 0.75],
      [0.47, 1320, 0.5],
    ],
  },
  // A bigger one, "bloop": it goes in without a slap, and one fat drop follows.
  { note: 215, slap: 0.12, drops: [[0.42, 720, 0.7]] },
  // A small one, and three drops that run up.
  {
    note: 470,
    slap: 0.4,
    drops: [
      [0.2, 1150, 0.7],
      [0.31, 1420, 0.6],
      [0.45, 1760, 0.4],
    ],
  },
];

/** A front door: its panel's low notes, and the knuckle's short ones. */
const DOOR = [
  [128, 0.04, 0.8],
  [262, 0.03, 1],
  [455, 0.018, 0.7],
  [960, 0.008, 0.5],
  [1750, 0.004, 0.3],
] as const;
const KNOCKS: readonly (readonly Hit[])[] = [
  [
    [0.01, 0.9],
    [0.22, 1],
  ],
  // Whoever knocks again (taps.ts `QUICK`).
  [
    [0.01, 0.8],
    [0.18, 0.85],
    [0.36, 1],
  ],
  // The one everybody knows: long, two short, long, long.
  [
    [0.01, 1],
    [0.27, 0.7],
    [0.39, 0.75],
    [0.53, 0.95],
    [0.78, 1],
  ],
];

/** People who have had enough, the same ones who greet (shots.ts `greeting`), without a word. */
const GRUMBLES: readonly { clicks: readonly Hit[]; line: Line }[] = [
  // A man, down his nose.
  {
    clicks: [],
    line: [
      0.01,
      0.56,
      1,
      { pitch: 150, mouth: 1, breath: 0.2, rasp: 0.45, effort: 0.2, legato: 0.85 },
      tune('u1.05:0.6 e1.22 u0.8:1.7'),
    ],
  },
  // A woman: "tsk, tsk", and a sigh that sinks.
  {
    clicks: [
      [0.01, 0.8],
      [0.13, 1],
    ],
    line: [
      0.23,
      0.35,
      0.8,
      { pitch: 255, mouth: 1.17, breath: 0.35, rasp: 0.2, effort: 0.3, legato: 0.9 },
      tune('e1.2:0.7 a0.86:1.6'),
    ],
  },
  // A young man who complains: up, and up again.
  {
    clicks: [],
    line: [
      0.01,
      0.55,
      1,
      { pitch: 185, mouth: 1.04, breath: 0.12, rasp: 0.3, effort: 0.55, legato: 0.5 },
      tune('a1:0.7 a1.28:1.3 o0.9:0.9'),
    ],
  },
  // An old man mutters into his chin.
  {
    clicks: [],
    line: [
      0.01,
      0.57,
      1,
      { pitch: 104, mouth: 0.97, breath: 0.12, rasp: 0.6, effort: 0, legato: 0.45 },
      tune('u1 o1.1:0.7 u0.95:0.7 u0.8:1.4'),
    ],
  },
];

/** It is there at once and gone at once, and a cheap speaker makes it thin. */
const SOUNDS = [0, 0, 0.04, 0.5, 0.9, 0.46, 1, 0];
const REEDY = [1, 0.25, 0.34, 0.1, 0.12];

export const TOUCH_SHOTS = {
  // Something drops into the water: the hole it makes closes over a pocket of air, whose note
  // rises as it is squeezed, and the drops it threw up fall back one by one.
  plop(rand, take) {
    const { note, slap, drops } = nth(PLOPS, take);
    const out = buffer(0.75);
    puff(out, filter(noise(8192, rand), 'band', 1200, 0.6), 0.01, 0.003, 0.02, slap, rand);
    const gulp = [0, note, 0.35, note * 1.15, 1, note * 2.3];
    tone(out, 0.03, 0.14, gulp, [0, 0, 0.08, 1, 0.45, 0.5, 1, 0], [1, 0.12]);
    for (const [time, f, gain] of drops) {
      bubble(out, time, f, gain);
      // The ring of the hole a drop leaves.
      bubble(out, time + 0.035, f * 0.62, 0.35 * gain);
    }
    return out;
  },

  // Someone shakes a tree: the crown swings over and back, all its leaves at once, and each swing
  // is weaker. The last leaves tick down through the branches.
  shake(rand, take) {
    const swings = nth<readonly Hit[]>(
      [
        [
          [0.01, 1],
          [0.35, 0.75],
          [0.68, 0.4],
        ],
        // One hard push, and the crown comes back once.
        [
          [0.01, 1],
          [0.47, 0.6],
        ],
        // It takes a try to get it going.
        [
          [0.01, 0.5],
          [0.27, 1],
          [0.61, 0.6],
        ],
      ],
      take,
    );
    const out = buffer(1.25);
    const twigs = [1800, 2700, 3900].map((f) => filter(grains(16384, 0.1, rand), 'band', f, 0.7));
    for (const [time, level] of swings) {
      twigs.forEach((twig, k) =>
        puff(out, twig, time + 0.03 * k, 0.07, 0.055, level * (1 - 0.2 * k), rand),
      );
      crackle(out, time, 0.32, 110, [1500, 4800], 0.5 * level, rand);
    }
    crackle(out, 0.75, 0.42, 26, [2000, 5200], 0.22, rand);
    return filter(out, 'low', 6000, 0.55, false);
  },

  // A hand brushes over the grass: the stems first, then the tips slip free, a little higher.
  swish(rand, take) {
    const strokes = nth(
      [
        [[0.01, 1, 1]],
        // There and back.
        [
          [0.01, 0.8, 1],
          [0.21, 1, 1.2],
        ],
      ] as const,
      take,
    );
    const out = buffer(0.5);
    for (const [time, level, high] of strokes)
      for (const [f, late, gain] of [
        [1300, 0, 1],
        [2100, 0.05, 0.7],
      ] as const) {
        const blades = filter(grains(8192, 0.12, rand), 'band', f * high, 0.8);
        puff(out, blades, time + late, 0.09, 0.03, level * gain, rand);
      }
    return filter(out, 'low', 3800, 0.55, false);
  },

  // The visitor's gust goes by: air alone, that swells and rises, and sinks as it leaves.
  whoosh(rand, take) {
    const { pitch, swell } = nth(
      [
        { pitch: [0, 260, 0.4, 720, 1, 280], swell: [0, 0, 0.18, 0.35, 0.42, 1, 0.7, 0.4, 1, 0] },
        // It draws breath twice.
        {
          pitch: [0, 240, 0.28, 560, 0.42, 420, 0.62, 800, 1, 300],
          swell: [0, 0, 0.28, 0.65, 0.42, 0.45, 0.62, 1, 0.8, 0.35, 1, 0],
        },
      ],
      take,
    );
    const out = buffer(1.9);
    const n = out.length;
    const air = filter(noise(n, rand), 'band', pitch, 0.7, false);
    // Without its top it is wind; with it, a hiss.
    filter(air, 'low', 1000, 0.6, false);
    mix(
      out,
      air.map((v, i) => v * at(swell, i / n)),
    );
    return out;
  },

  // Knuckles on a wooden door, and the room behind it.
  knock(rand, take) {
    const hits = nth(KNOCKS, take);
    const out = buffer(hits.at(-1)![0] + 0.35);
    const knuckle = filter(noise(8192, rand), 'band', 1400, 0.7);
    for (const [time, level] of hits) {
      const g = level * between(rand, 0.9, 1);
      knock(out, time, g, DOOR, rand, false);
      puff(out, knuckle, time, 0.0006, 0.004, 0.7 * g, rand);
    }
    return echo(
      out,
      [
        [0.023, 0.2],
        [0.051, 0.12],
      ],
      900,
      false,
    );
  },

  // Poked once too often: a short grumble. All of them last as long, so that it can go round.
  grumble(rand, take) {
    const { clicks, line } = nth(GRUMBLES, take);
    const out = buffer(0.6);
    const [time, seconds, gain, who, words] = line;
    replay(out, say(rand, seconds, who, words), time, gain);
    // The tongue lets go of the teeth.
    const teeth = filter(noise(8192, rand), 'band', 3600, 1.4);
    for (const [when, level] of clicks) {
      puff(out, teeth, when, 0.001, 0.007, 1.3 * level, rand);
      strike(out, when, 1900, 0.002, 0.45 * level, false);
    }
    return out;
  },

  // A parked car's alarm: it chirps, whoops twice without much heart, and gives up.
  alarm(_rand, take) {
    const { chirps, whoop, gap } = nth(
      [
        { chirps: [0.01, 0.13], whoop: [0, 620, 0.85, 1180, 1, 1100], gap: 0.6 },
        // An older one that only goes to and fro between two notes.
        {
          chirps: [0.01],
          whoop: [0, 880, 0.46, 880, 0.52, 660, 1, 660],
          gap: 0.62,
        },
      ],
      take,
    );
    const out = buffer(1.85);
    for (const time of chirps)
      tone(out, time, 0.07, [0, 1650, 1, 1950], [0, 0, 0.1, 0.6, 0.8, 0.5, 1, 0], [1, 0, 0.2]);
    for (let k = 0; k < 2; k++) {
      const g = 0.6 * 0.6 ** k;
      const amp = [0, 0, 0.06, g, 0.88, 0.8 * g, 1, 0];
      tone(out, 0.36 + k * gap, 0.92 * gap, whoop, amp, [1, 0.25, 0.3, 0.1]);
    }
    return echo(
      filter(out, 'low', 2100, 0.6, false),
      [
        [0.07, 0.18],
        [0.16, 0.1],
      ],
      1300,
      false,
    );
  },

  // One bar of an alarm that something has set off, by the kind of alarm: a siren that whoops up and
  // up, two notes to and fro, or the horn itself, on and off.
  carAlarm(_rand, take) {
    const seconds = nth(ALARM_BARS, take);
    const out = buffer(seconds);
    const kind = take % ALARM_BARS.length;
    if (kind === 0)
      for (let k = 0; k < 4; k++)
        tone(out, (k * seconds) / 4, (0.94 * seconds) / 4, [0, 640, 0.85, 1420, 1, 1300], SOUNDS, REEDY); // prettier-ignore
    else if (kind === 1)
      for (let k = 0; k < 4; k++)
        tone(out, (k * seconds) / 4, (0.97 * seconds) / 4, k % 2 ? 760 : 1010, SOUNDS, REEDY);
    else
      for (let k = 0; k < 3; k++)
        for (const [note, loud] of [[405, 0.6], [508, 0.5]] as const) // prettier-ignore
          tone(out, (k * seconds) / 3, (0.56 * seconds) / 3, note, SOUNDS.map((v, i) => (i % 2 ? loud * v : v)), [1, 0.7, 0.55, 0.4, 0.25, 0.15]); // prettier-ignore
    return echo(filter(out, 'low', 2300, 0.6, false), [[0.08, 0.16]], 1300, false);
  },

  // The key's own two chirps as it turns the alarm off.
  keyFob() {
    const out = buffer(0.42);
    for (const time of [0.01, 0.17])
      tone(out, time, 0.075, [0, 1900, 1, 2150], [0, 0, 0.1, 0.6, 0.8, 0.5, 1, 0], [1, 0, 0.2]);
    return filter(out, 'low', 2600, 0.6, false);
  },

  // A frightened cat: it spits, hisses through its teeth, and yowls as it goes.
  hiss(rand, take) {
    const { seconds, breath, yowl } = nth(
      [
        {
          seconds: 0.85,
          breath: [0, 0, 0.02, 1, 0.1, 0.5, 0.35, 0.4, 0.5, 0, 1, 0],
          yowl: [0.36, 0.42, [0, 480, 0.3, 790, 0.6, 700, 1, 390]],
        },
        // A longer hiss, and a low yowl that climbs instead.
        {
          seconds: 1.15,
          breath: [0, 0, 0.015, 1, 0.06, 0.4, 0.3, 0.6, 0.52, 0.35, 0.62, 0, 1, 0],
          yowl: [0.62, 0.46, [0, 300, 0.45, 420, 0.8, 640, 1, 520]],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    const n = out.length;
    const air = filter(noise(n, rand), 'band', [0, 3000, 0.1, 4600, 1, 3900], 0.8, false);
    mix(
      out,
      air.map((v, i) => v * at(breath, i / n)),
      1.1,
    );
    puff(out, air, 0.008, 0.002, 0.012, 1.4, rand);
    const [time, length, pitch] = yowl;
    voice(out, time, length, rand, {
      pitch,
      amp: [0, 0, 0.2, 0.8, 0.6, 0.7, 1, 0],
      formants: [
        [[0, 700, 0.4, 1250, 1, 700], 3.5, 1],
        [[0, 1700, 0.4, 2300, 1, 1500], 4, 1],
        [3600, 4, 0.5],
      ],
      breath: 0.25,
      rasp: 0.7,
    });
    return out;
  },
} satisfies Record<string, Build>;
