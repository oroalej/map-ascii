import {
  at,
  between,
  buffer,
  type Build,
  type Curve,
  filter,
  mix,
  noise,
  nth,
  puff,
  type Rand,
  resonate,
  strike,
  swell,
} from './dsp';

/** Noise made of separate grains over a faint hiss: `share` is how many samples hold one. */
export function grains(n: number, share: number, rand: Rand): Float32Array {
  const x = noise(n, rand);
  for (let i = 0; i < n; i++) if (rand() > share) x[i]! *= 0.12;
  return x;
}

/** A loose sheet's ringing notes, in Hz, with how long each lasts. */
const TIN = [
  [215, 0.026],
  [385, 0.032],
  [540, 0.036],
  [735, 0.038],
  [1010, 0.036],
  [1290, 0.032],
  [1640, 0.027],
  [2130, 0.02],
  [2870, 0.013],
] as const;

/**
 * Moving air and what it moves. The mix raises and lowers these with each gust that crosses the
 * view, so they keep an even level and only flutter.
 */
export const BREEZE_LOOPS = {
  // Open air: a low, soft rush without a beat, which only drifts a little in depth.
  wind(rand) {
    const n = buffer(6).length;
    const drift = swell(n, 4, rand);
    const depth = drift.map((d) => 250 + 60 * d);
    const out = filter(filter(noise(n, rand), 'low', depth, 0.5), 'high', 95, 0.6);
    const flutter = swell(n, 30, rand);
    // A deeper rush is also a weaker one: this levels it out.
    for (let i = 0; i < n; i++) out[i]! *= 1.05 - 0.14 * drift[i]! + 0.16 * flutter[i]!;
    return out;
  },

  // A gust: the rush fills out and rises, and wires and eaves howl faintly, each at its own pitch.
  gale(rand) {
    const n = buffer(5.6).length;
    const drift = swell(n, 5, rand);
    const rush = filter(
      noise(n, rand),
      'band',
      drift.map((d) => 500 + 130 * d),
      0.55,
    );
    filter(rush, 'low', 1500, 0.6);
    const buffet = swell(n, 55, rand);
    for (let i = 0; i < n; i++) rush[i]! *= 0.85 + 0.3 * buffet[i]!;
    for (const [low, span, gain] of [
      [410, 130, 2],
      [640, 190, 1.6],
    ] as const) {
      const pitch = swell(n, 3, rand).map((s) => low + span * s);
      const breath = swell(n, 4, rand);
      const howl = filter(noise(n, rand), 'band', pitch, 16);
      for (let i = 0; i < n; i++) rush[i]! += howl[i]! * gain * (0.55 + 0.45 * breath[i]!);
    }
    return rush;
  },

  // A tree crown: every bough flutters at its own pace, and at each shake its dry leaves tick
  // and brush against each other. A few palm fronds clatter among them.
  leaves(rand, take) {
    const seconds = 6;
    const out = buffer(seconds);
    const n = out.length;
    const twigs = [2000, 2900, 4000].map((f) => filter(grains(16384, 0.08, rand), 'band', f, 0.7));
    const boughs = nth([13, 11], take);
    for (let b = 0; b < boughs; b++) {
      const shakes = Math.round(seconds * between(rand, 3.4, 7));
      const pitch = 1700 * 2 ** ((1.35 * (b + rand())) / boughs);
      const near = between(rand, 0.4, 1);
      const offset = rand();
      for (let s = 0; s < shakes; s++) {
        const time = ((s + offset + 0.5 * rand()) / shakes) * seconds;
        const spread = between(rand, 0.08, 0.16);
        const g = near * between(rand, 0.45, 1);
        const twig = twigs[Math.floor((3 * b) / boughs)]!;
        puff(out, twig, time, 0.35 * spread, 0.25 * spread, 0.8 * g, rand);
        for (let k = 0; k < 22; k++) {
          const late = time + (spread * (rand() + rand() + rand())) / 3;
          const f = pitch * between(rand, 0.75, 1.45);
          strike(out, late, f, between(rand, 0.0004, 0.0013), g * (0.08 + 0.45 * rand() ** 3));
        }
      }
    }
    // The leaves too far in to tell apart.
    const crown = filter(grains(n, 0.12, rand), 'band', 2700, 0.6);
    const flutter = swell(n, 45, rand);
    for (let i = 0; i < n; i++) out[i]! += crown[i]! * (0.1 + 0.4 * flutter[i]!);
    const fronds = nth(
      [
        [0.35, 1.7, 2.45, 3.9, 5.05],
        [0.8, 1.45, 3.15, 4.7],
      ],
      take,
    );
    for (const start of fronds) {
      const slaps = Math.round(between(rand, 6, 11));
      const pace = between(rand, 0.045, 0.07);
      const f = between(rand, 0.85, 1.2);
      for (let k = 0; k < slaps; k++) {
        const time = start + pace * (k + 0.5 * rand());
        const g = 0.32 * Math.sin((Math.PI * (k + 0.7)) / (slaps + 0.4)) * between(rand, 0.4, 1);
        strike(out, time, 1150 * f * between(rand, 0.94, 1.06), 0.0035, g);
        strike(out, time + 0.001, 2350 * f * between(rand, 0.9, 1.1), 0.002, 0.8 * g);
      }
    }
    return filter(out, 'low', 6200, 0.55);
  },

  // Tall grass and rice: stalks lean over and brush past each other in long, soft swishes, one
  // always starting before the last is over.
  grass(rand) {
    const seconds = 5.4;
    const out = buffer(seconds);
    const n = out.length;
    const blades = [1050, 1400, 1850, 2400].map((f) =>
      filter(grains(16384, 0.1, rand), 'band', f, 0.8),
    );
    const swishes = 50;
    for (let s = 0; s < swishes; s++) {
      const time = ((s + 0.8 * rand()) / swishes) * seconds;
      const g = between(rand, 0.45, 1);
      const rise = between(rand, 0.08, 0.17);
      const fall = between(rand, 0.05, 0.1);
      const k = Math.floor(rand() * 3);
      // The tips slip free last, and higher than the stems.
      puff(out, blades[k]!, time, rise, fall, g, rand);
      puff(out, blades[k + 1]!, time + 0.4 * rise, rise, 0.8 * fall, 0.6 * g, rand);
    }
    const field = filter(noise(n, rand), 'band', 1500, 0.6);
    mix(out, field, 0.16);
    return filter(out, 'low', 3600, 0.55);
  },
} satisfies Record<string, Build>;

interface Branch {
  seconds: number;
  /** How many jolts a second, and how hard they are. */
  rate: Curve;
  force: Curve;
  /** The lowest note of the wood, which tightens as it bends, and how far above the others lie. */
  note: Curve;
  size: number;
}
const BRANCHES: readonly Branch[] = [
  // Bamboo bends and eases back.
  {
    seconds: 1.5,
    rate: [0, 34, 0.25, 74, 0.42, 40, 0.52, 27, 0.68, 66, 0.86, 108, 1, 60],
    force: [0, 0, 0.08, 0.4, 0.27, 1, 0.45, 0.3, 0.53, 0.2, 0.7, 0.75, 0.96, 0],
    note: [0, 345, 0.27, 372, 0.52, 340, 0.86, 392, 1, 370],
    size: 1,
  },
  // A thick bough leans over once, so slowly that its jolts can almost be counted.
  {
    seconds: 2.4,
    rate: [0, 11, 0.3, 24, 0.55, 46, 0.72, 30, 0.88, 14, 1, 9],
    force: [0, 0, 0.05, 0.5, 0.35, 0.6, 0.56, 1, 0.8, 0.5, 0.96, 0],
    note: [0, 205, 0.55, 246, 1, 214],
    size: 0.62,
  },
  // Two thin stems rub together: a short squeak, and a shorter one back.
  {
    seconds: 0.9,
    rate: [0, 120, 0.22, 205, 0.42, 150, 0.55, 170, 0.75, 250, 1, 190],
    force: [0, 0, 0.1, 0.8, 0.26, 1, 0.4, 0, 0.54, 0, 0.62, 0.7, 0.76, 0.8, 0.92, 0],
    note: [0, 560, 0.25, 640, 0.42, 600, 0.55, 660, 0.78, 740, 1, 700],
    size: 1.6,
  },
];

interface Metal {
  /** Its ringing notes, in Hz, with how long each lasts. */
  modes: readonly (readonly [f: number, decay: number])[];
  scuff: number;
  /** Where its sound is dulled, in Hz. */
  dull: number;
  /** Each time the wind moves it: when, bounces, the first gap, level, and how high it rings. */
  gusts: readonly (readonly [
    start: number,
    bounces: number,
    gap: number,
    level: number,
    size: number,
  ])[];
}
const METALS: readonly Metal[] = [
  // A loose roof sheet: the gust lifts its edge three times.
  {
    modes: TIN,
    scuff: 1250,
    dull: 3000,
    gusts: [
      [0.015, 5, 0.066, 0.45, 1],
      [0.3, 8, 0.078, 1, 1],
      [0.78, 6, 0.056, 0.4, 1],
    ],
  },
  // The chain on a gate: it swings, and its links tinkle against the bars.
  {
    modes: [
      [1130, 0.02],
      [1870, 0.034],
      [2760, 0.04],
      [3920, 0.03],
      [5350, 0.018],
    ],
    scuff: 3400,
    dull: 6500,
    gusts: [
      [0.01, 4, 0.05, 0.7, 1],
      [0.21, 3, 0.085, 0.4, 1.12],
      [0.5, 7, 0.062, 1, 0.94],
      [0.72, 5, 0.071, 0.6, 1.2],
      [1.16, 3, 0.09, 0.35, 1.05],
    ],
  },
  // Several sheets, one after another down the roof, the biggest last.
  {
    modes: TIN,
    scuff: 950,
    dull: 2600,
    gusts: [
      [0.01, 4, 0.05, 0.5, 1.45],
      [0.16, 5, 0.07, 0.7, 1.12],
      [0.42, 4, 0.095, 0.8, 0.86],
      [0.7, 5, 0.12, 1, 0.66],
    ],
  },
];

export const BREEZE_SHOTS = {
  // Wood under strain: the stems stick, slip and stick again, in jolts that crowd together as the
  // bend speeds up, and the hollow wood gives them its note.
  creak(rand, take) {
    const { seconds, rate, force, note, size } = nth(BRANCHES, take);
    const slips = buffer(seconds);
    const fiber = filter(noise(8192, rand), 'band', 1300, 0.6);
    for (let time = 0.015; time < 0.96 * seconds;) {
      const t = time / seconds;
      const g = at(force, t) * between(rand, 0.5, 1);
      puff(slips, fiber, time, 0.0008, 0.0016, g, rand);
      strike(slips, time, 520 * size, 0.0011, 0.6 * g, false);
      time += between(rand, 0.86, 1.14) / at(rate, t);
    }
    const wood = resonate(
      slips,
      [
        [note, 8, 1],
        [845 * size, 11, 0.8],
        [1460 * size, 12, 0.45],
        [2280 * size, 9, 0.2],
      ],
      0.08,
      false,
    );
    return filter(wood, 'low', 2600 * Math.max(1, size), 0.6, false);
  },

  // Loose metal in the wind: it chatters back down after every gust, never landing on quite the same
  // spot.
  rattle(rand, take) {
    const { modes, scuff: grit, dull, gusts } = nth(METALS, take);
    const out = buffer(nth([1.2, 1.5, 1.4], take));
    const scuff = filter(noise(8192, rand), 'band', grit, 0.6);
    for (const [start, bounces, first, level, size] of gusts) {
      let time = start;
      let gap = first;
      for (let k = 0; k < bounces; k++) {
        const g = level * 0.78 ** k * between(rand, 0.65, 1);
        // One corner, then the next.
        for (const [late, share] of [
          [0, 1],
          [between(rand, 0.004, 0.013), 0.6],
        ] as const) {
          for (const [f, decay] of modes)
            strike(
              out,
              time + late,
              f * size * between(rand, 0.97, 1.03),
              decay,
              g * share * between(rand, 0.1, 1) * (1000 / (1000 + f)),
              false,
            );
          puff(out, scuff, time + late, 0.0012, 0.005, 0.5 * g * share, rand);
        }
        time += gap;
        gap *= between(rand, 0.8, 0.92);
      }
    }
    return filter(out, 'low', dull, 0.55, false);
  },
} satisfies Record<string, Build>;
