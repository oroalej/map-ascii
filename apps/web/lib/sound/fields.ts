/**
 * What goes on in the rice fields (wild.ts `CUES`): water, mud, and rice that is set, cut and drawn
 * together. All of it is soft and low, for someone who stands on the dike, and nothing of it hisses.
 */
import {
  at,
  between,
  bubble,
  buffer,
  type Build,
  type Curve,
  filter,
  noise,
  nth,
  puff,
  type Rand,
  SOUND_RATE,
  strike,
  tone,
} from './dsp';
import { crackle, type Hit, knock } from './places';

/** The board of a small gate: thick, wet wood. */
const SLUICE = [
  [148, 0.045, 0.7],
  [325, 0.032, 1],
  [610, 0.016, 0.45],
  [1120, 0.006, 0.2],
] as const;
/** How the board comes out, and how the water takes over: the note of its gulps, and how many a second. */
const GATES: readonly { hits: readonly Hit[]; from: number; note: number; pace: number }[] = [
  { hits: [[0.02, 1]], from: 0.16, note: 285, pace: 8.5 },
  // It is stuck, and gives at the second pull.
  {
    hits: [
      [0.02, 0.6],
      [0.27, 1],
    ],
    from: 0.4,
    note: 330,
    pace: 10,
  },
  // A wide one, that lets it go in slow round gulps.
  { hits: [[0.02, 0.9]], from: 0.14, note: 215, pace: 6 },
];

/** A foot that is drawn out of the mud: how long it holds on, and the note as it lets go. */
const PULLS = [
  { seconds: 0.42, note: 262, drips: 2 },
  // Deeper: it holds on longer.
  { seconds: 0.6, note: 224, drips: 3 },
  // Hardly in at all.
  { seconds: 0.3, note: 320, drips: 1 },
  { seconds: 0.5, note: 240, drips: 1 },
] as const;

/** The seedlings that a hand sets at a time: when, and the note of the bit of air they take along. */
const PLIPS: readonly (readonly (readonly [time: number, note: number, gain: number])[])[] = [
  [[0.05, 760, 1]],
  [[0.045, 900, 1]],
  [
    [0.05, 680, 1],
    [0.13, 980, 0.4],
  ],
  [
    [0.04, 830, 0.55],
    [0.12, 720, 1],
  ],
];

/** A sickle's way through a handful: its pulls, each so long and so hard. */
const CUTS: readonly (readonly (readonly [time: number, seconds: number, level: number])[])[] = [
  [[0.07, 0.2, 1]],
  // It takes two.
  [
    [0.06, 0.13, 0.75],
    [0.21, 0.16, 1],
  ],
  [[0.05, 0.27, 1]],
];

/** The strokes of the board that palay is drawn together with. */
const STROKES: readonly (readonly (readonly [time: number, seconds: number, level: number])[])[] = [
  [
    [0.02, 0.62, 1],
    [0.86, 0.6, 0.9],
  ],
  // Three short ones.
  [
    [0.02, 0.44, 0.9],
    [0.6, 0.44, 1],
    [1.18, 0.48, 0.85],
  ],
  // A long one that heaps it up, and one for what was left.
  [
    [0.02, 0.8, 1],
    [1.06, 0.46, 0.7],
  ],
];

/** A stretch of `air` that rises and falls by a curve, added to `out`; `rough` makes it grainy. */
function breath(
  out: Float32Array,
  time: number,
  seconds: number,
  { pitch, q, amp, rough = 0 }: { pitch: number | Curve; q: number; amp: Curve; rough?: number },
  rand: Rand,
) {
  const n = Math.floor(seconds * SOUND_RATE);
  const start = Math.floor(time * SOUND_RATE);
  const air = filter(noise(n, rand), 'band', pitch, q, false);
  // Slower than a note and faster than a beat: that is where a texture is grainy.
  const grain = rough ? filter(noise(n, rand), 'band', 45, 0.7, false) : undefined;
  for (let i = 0; i < n && start + i < out.length; i++) {
    const catches = grain ? Math.max(0, 1 + rough * 14 * grain[i]!) : 1;
    out[start + i]! += air[i]! * at(amp, i / n) * catches;
  }
}

export const FIELD_SHOTS = {
  // Water let into a paddy: the board of the gate knocks as it comes loose, and the water gurgles
  // through after it, round and low, until it has found its way.
  gate(rand, take) {
    const { hits, from, note, pace } = nth(GATES, take);
    const out = buffer(2.3);
    const wood = filter(noise(8192, rand), 'band', 620, 0.8);
    for (const [time, level] of hits) {
      knock(out, time, 0.62 * level, SLUICE, rand, false);
      puff(out, wood, time, 0.001, 0.007, 0.5 * level, rand);
    }
    const rest = 2.2 - from;
    const flow: Curve = [0, 0, 0.16, 0.8, 0.35, 1, 0.65, 0.55, 1, 0];
    breath(
      out,
      from,
      rest,
      {
        pitch: [0, 300, 0.3, 430, 1, 320],
        q: 0.8,
        amp: flow.map((v, i) => (i % 2 ? 0.16 * v : v)),
      },
      rand,
    );
    // Every gulp is a pocket of air that the water closes over, and most bring a smaller one along.
    for (let t = 0; t < rest; t += between(rand, 0.6, 1.4) / pace) {
      const g = at(flow, t / rest);
      const f = note * 2 ** (0.45 * Math.sin(5.5 * t) + between(rand, -0.25, 0.3));
      const seconds = between(rand, 0.075, 0.12);
      const rises: Curve = [0, f, 0.4, f * 1.12, 1, f * 1.6];
      const level = g * between(rand, 0.3, 0.62);
      tone(out, from + t, seconds, rises, [0, 0, 0.18, level, 0.5, 0.5 * level, 1, 0], [1, 0.1]);
      if (rand() < 0.7)
        bubble(out, from + t + 0.06 * rand(), f * between(rand, 1.8, 2.7), 0.35 * level);
    }
    return filter(out, 'low', 1500, 0.6, false);
  },

  // A foot, or a hoof, is drawn out of deep mud: it sucks, ever higher as the hole opens, lets go
  // with a soft "plup", and a drop or two run back.
  squelch(rand, take) {
    const { seconds, note, drips } = nth(PULLS, take);
    const out = buffer(seconds + 0.32);
    const letGo = 0.01 + seconds;
    const mouth: Curve = [0, 300, 0.35, 330, 0.7, 520, 1, 980];
    const pull: Curve = [0, 0, 0.18, 0.9, 0.45, 0.7, 0.8, 2, 0.92, 1.7, 1, 0];
    breath(out, 0.01, seconds, { pitch: mouth, q: 2.4, amp: pull, rough: 0.8 }, rand);
    // The mud gives way in lumps.
    for (let k = 0; k < 6; k++) {
      const t = seconds * between(rand, 0.15, 0.9);
      bubble(out, t, between(rand, 240, 520), between(rand, 0.05, 0.16));
    }
    const plup: Curve = [0, note, 0.4, note * 1.35, 1, note * 2.4];
    tone(out, letGo - 0.045, 0.1, plup, [0, 0, 0.25, 0.42, 0.5, 0.25, 1, 0], [1, 0.15]);
    for (let k = 0; k < drips; k++)
      bubble(out, letGo + 0.07 + 0.09 * k, between(rand, 560, 900), 0.16 / (1 + k));
    return filter(out, 'low', 1500, 0.6, false);
  },

  // Seedlings set in shallow water: the fingers go in without a splash, and a bit of air slips out.
  seedling(rand, take) {
    const out = buffer(0.32);
    const mud = filter(noise(8192, rand), 'low', 420, 0.6);
    for (const [time, note, gain] of nth(PLIPS, take)) {
      puff(out, mud, time - 0.035, 0.02, 0.018, 0.4 * gain, rand);
      const f = note * between(rand, 0.97, 1.03);
      const rises: Curve = [0, f * 0.8, 0.4, f, 1, f * 1.25];
      tone(out, time, 0.055, rises, [0, 0, 0.22, 0.5 * gain, 0.5, 0.25 * gain, 1, 0], [1, 0.08]);
      bubble(out, time + 0.04, f * 0.6, 0.12 * gain);
    }
    return filter(out, 'low', 1500, 0.6, false);
  },

  // A sickle goes through a handful of rice: dry straw gives way stalk after stalk, papery, and is
  // laid down on the rest.
  sickle(rand, take) {
    const cuts = nth(CUTS, take);
    const out = buffer(0.62);
    for (const [time, seconds, level] of cuts) {
      const pitch: Curve = [0, 780, 0.6, 1350, 1, 1000];
      const amp: Curve = [0, 0, 0.3, 0.5 * level, 0.7, level, 1, 0];
      breath(out, time, seconds, { pitch, q: 0.9, amp, rough: 1 }, rand);
      crackle(
        out,
        time + 0.2 * seconds,
        0.75 * seconds,
        230 * seconds,
        [800, 2500],
        0.9 * level,
        rand,
      );
    }
    const [last, seconds] = cuts.at(-1)!;
    // The hand lets go of it.
    const laid: Curve = [0, 0, 0.35, 0.3, 1, 0];
    breath(out, last + seconds + 0.02, 0.16, { pitch: 720, q: 0.8, amp: laid, rough: 1 }, rand);
    return filter(out, 'low', 2600, 0.6, false);
  },

  // Palay drawn together with a wide board: grains by the thousand roll up before it, a low soft
  // "grrsh", stroke after stroke.
  sweep(rand, take) {
    const out = buffer(1.85);
    const roll = filter(noise(8192, rand), 'band', 900, 0.8);
    for (const [time, seconds, level] of nth(STROKES, take)) {
      // The board is set down, and is felt more than heard.
      strike(out, time + 0.02, 128, 0.03, 0.16 * level, false);
      strike(out, time + 0.02, 285, 0.016, 0.1 * level, false);
      const pitch: Curve = [0, 420, 0.55, 700, 1, 460];
      const amp: Curve = [0, 0, 0.2, 0.55 * level, 0.6, level, 0.8, 0.6 * level, 1, 0];
      breath(out, time, seconds, { pitch, q: 0.7, amp, rough: 0.7 }, rand);
      // The last of them roll down the heap.
      for (let k = 0; k < 40; k++) {
        const u = rand() ** 0.7;
        const g = 0.35 * level * u * between(rand, 0.2, 1);
        puff(
          out,
          roll,
          time + seconds * (0.15 + 0.95 * u),
          0.002,
          between(rand, 0.003, 0.008),
          g,
          rand,
        );
      }
    }
    return filter(out, 'low', 1400, 0.6, false);
  },
} satisfies Record<string, Build>;
