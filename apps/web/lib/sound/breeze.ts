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
  SOUND_RATE,
  strike,
  swell,
} from './dsp';

/** One push of a steady breeze: when it is at its height, how hard it is, and how it comes and goes. */
interface Push {
  time: number;
  force: number;
  rise: number;
  fall: number;
}

/** Leaves that move together: the boughs of a crown, or the strips of a field, side by side. */
interface Plant {
  seconds: number;
  boughs: number;
  /**
   * The breeze: seconds from one push to the next, how long each takes to cross the plant, and how
   * far the sound sinks between them, in dB.
   */
  breeze: readonly [every: number, cross: number, lull: number];
  /** Where the farthest and the nearest bough sound, in Hz, and how narrow their bands are. */
  band: readonly [far: number, near: number, q: number];
  /** How many octaves a bough's sound climbs as it bends. */
  climb?: number;
  /** How many times a second the leaves flutter, and how deep. */
  flutter: readonly [rate: number, depth: number];
  /**
   * The leaves near enough to tell apart: how many touch in a second, how long each brushes past
   * (seconds), and how much of the nearest bough's sound they are.
   */
  touch: readonly [rate: number, brush: number, share: number];
  /** Where the top fades, in Hz. */
  dull: number;
  /** What else moves in it. */
  among?: (out: Float32Array, rand: Rand, pushes: readonly Push[]) => void;
}

/** Points in the movement of a bough over a loop: one about every 8 ms. */
const POINTS = 1024;

/** A movement of `POINTS` points spread over `n` samples. */
function spread(points: Float32Array, n: number): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i / n) * POINTS;
    const j = Math.floor(p);
    x[i] = points[j]! + (points[(j + 1) % POINTS]! - points[j]!) * (p - j);
  }
  return x;
}

/**
 * How far a bough is bent, 0 to 1. Each push reaches it `late` seconds after the first bough, and
 * bends it in its own way.
 */
function bend(seconds: number, pushes: readonly Push[], late: number, rand: Rand): Float32Array {
  const still = new Float32Array(POINTS).fill(1);
  for (const { time, force, rise, fall } of pushes) {
    const height = time + late + between(rand, -0.2, 0.2);
    const give = force * between(rand, 0.6, 1);
    for (let j = 0; j < POINTS; j++) {
      let away = (j / POINTS) * seconds - height;
      // From the nearest lap of this push.
      away -= seconds * Math.round(away / seconds);
      const u = away < 0 ? -away / rise : away / fall;
      if (u < 1) still[j]! *= 1 - give * (0.5 + 0.5 * Math.cos(Math.PI * u));
    }
  }
  return still.map((s) => 1 - s);
}

/** Leaves fluttering about `rate` times a second, never evenly: mostly between -1 and 1. */
function flutters(seconds: number, rate: number, rand: Rand): Float32Array {
  const x = new Float32Array(POINTS);
  const waves = 9;
  for (let k = 0; k < waves; k++) {
    const turns = 2 * Math.PI * Math.round(seconds * rate * between(rand, 0.7, 1.35));
    const phase = 2 * Math.PI * rand();
    for (let j = 0; j < POINTS; j++) x[j]! += (2 * Math.sin((turns * j) / POINTS + phase)) / waves;
  }
  return x;
}

/**
 * A bough's rustle before its band is cut out of it: a smooth hush of leaves too many to tell
 * apart, and in it those that can be, touching at random moments, most of them faintly. `share` is
 * how much they are of it.
 */
function rustle(n: number, rate: number, brush: number, share: number, rand: Rand): Float32Array {
  const keep = Math.exp(-1 / (brush * SOUND_RATE));
  // A touch swells for a moment first, or it would tick.
  const soft = 1 - keep ** 6;
  // As loud as the hush, however many there are at once (the power of touches of these strengths).
  const crowd = rate * brush;
  const even = 1 / Math.sqrt(4.8 * crowd ** 2 + 3.2 * crowd);
  const x = noise(n, rand);
  let touch = 0;
  let heard = 0;
  for (let i = 0; i < n; i++) {
    if (rand() < rate / SOUND_RATE) touch += Math.min(7, rand() ** -0.6);
    heard += soft * (touch - heard);
    touch *= keep;
    x[i]! *= 1 - share + share * even * heard;
  }
  return x;
}

/**
 * Leaves in a steady breeze, from big slow boughs to blades of grass. Its pushes pass over one bough
 * after another, and each surges, sinks back and flutters in its own way.
 */
function foliage(plant: Plant, rand: Rand): Float32Array {
  const { seconds, boughs, climb = 0 } = plant;
  const [every, cross, lull] = plant.breeze;
  const [far, near, q] = plant.band;
  const [rate, depth] = plant.flutter;
  const [touches, brush, share] = plant.touch;
  const out = buffer(seconds);
  const n = out.length;
  const count = Math.round(seconds / every);
  const gap = seconds / count;
  const pushes = Array.from({ length: count }, (_, k) => ({
    time: (k + between(rand, 0.25, 0.75)) * gap,
    force: between(rand, 0.6, 1),
    rise: gap * between(rand, 0.25, 0.5),
    fall: gap * between(rand, 0.45, 0.85),
  }));
  for (let b = 0; b < boughs; b++) {
    const across = (b + rand()) / boughs;
    // The nearest are in the middle. Those farther off are weaker, duller and more of a blur.
    const close = 1 - Math.abs(2 * across - 1);
    const pitch = far * (near / far) ** close;
    const bent = bend(seconds, pushes, cross * across, rand);
    const flutter = flutters(seconds, rate * between(rand, 0.85, 1.15), rand);
    // The branch itself swings about once a second.
    const swing = swell(POINTS, Math.round(1.2 * seconds), rand);
    const level = spread(
      bent.map(
        (s, j) =>
          10 ** ((lull * (s - 1) + 4 * swing[j]!) / 20) *
          (1 + depth * (0.4 + 0.6 * s) * flutter[j]!),
      ),
      n,
    );
    const x = rustle(n, touches, brush, share * close, rand);
    for (let i = 0; i < n; i++) x[i]! *= level[i]!;
    const bending = bent.map((s) => pitch * 2 ** (climb * s));
    filter(x, 'band', climb ? spread(bending, n) : pitch, q);
    // A wide or high band lets more noise through: this makes them alike.
    mix(out, x, (0.4 + 0.6 * close) * Math.sqrt((1000 * q) / pitch));
  }
  plant.among?.(out, rand, pushes);
  return filter(out, 'low', plant.dull, 0.6);
}

/**
 * Palm fronds swinging in each push: their long, dry leaflets slap one after another along the
 * stem, in runs that gather and tail off.
 */
function clatter(out: Float32Array, rand: Rand, pushes: readonly Push[]): void {
  const fronds = 4;
  for (let f = 0; f < fronds; f++) {
    const size = 0.78 * 1.7 ** ((f + rand()) / fronds);
    const paper = filter(noise(16384, rand), 'band', 1250 * size, 0.9);
    const edges = filter(noise(16384, rand), 'band', 2900 * size, 0.8);
    const near = between(rand, 0.3, 1);
    for (const { time: height, force, rise } of pushes) {
      const slaps = Math.round(between(rand, 9, 18));
      let time = height - 0.7 * rise + between(rand, 0, 1.3);
      for (let k = 0; k < slaps; k++) {
        const run = Math.sin((Math.PI * (k + 0.6)) / (slaps + 0.2));
        const g = near * force * run * between(rand, 0.3, 1);
        puff(out, paper, time, 0.002, 0.008, 4.5 * g, rand);
        puff(out, edges, time + 0.002, 0.003, 0.014, 2.6 * g, rand);
        strike(out, time, 610 * size * between(rand, 0.92, 1.08), 0.005, 0.6 * g);
        time += between(rand, 0.6, 1.4) * (0.1 - 0.045 * run);
      }
    }
  }
}

/** Bamboo stems lean on each other: now and then two meet, with a soft, hollow knock or two. */
function knock(out: Float32Array, rand: Rand): void {
  for (const [start, f, level, times] of [
    [0.62, 392, 0.7, 2],
    [2.95, 331, 1, 1],
    [3.32, 455, 0.45, 3],
    [7.1, 352, 0.8, 2],
  ] as const) {
    let time = start;
    let g = 0.24 * level;
    for (let k = 0; k < times; k++) {
      strike(out, time, f, 0.03, g);
      strike(out, time, 2.3 * f, 0.012, 0.3 * g);
      // Taken off its first instant, so that it swells instead of clicking.
      strike(out, time, f, 0.004, -g);
      time += between(rand, 0.09, 0.21);
      g *= between(rand, 0.35, 0.7);
    }
  }
}

const TREES: readonly Plant[] = [
  // A big broadleaf, a mango or a narra: deep and full, and slow to move.
  {
    seconds: 8.6,
    boughs: 8,
    breeze: [2.15, 0.7, 13],
    band: [430, 1600, 0.45],
    flutter: [6.2, 0.5],
    touch: [32, 0.016, 0.9],
    dull: 3800,
  },
  // A rain tree: leaflets by the thousand, a silky shimmer.
  {
    seconds: 7.3,
    boughs: 8,
    breeze: [1.45, 0.6, 14],
    band: [1000, 2500, 0.65],
    flutter: [8, 0.7],
    touch: [260, 0.004, 0.7],
    dull: 5000,
  },
  // Coconut palms: a low rush with papery fronds in it.
  {
    seconds: 8.1,
    boughs: 6,
    breeze: [2, 0.9, 11],
    band: [400, 2200, 0.6],
    flutter: [6.5, 0.55],
    touch: [120, 0.006, 0.7],
    dull: 5000,
    among: clatter,
  },
  // A bamboo grove: long, narrow leaves that whisper, higher as the wind bends them.
  {
    seconds: 9,
    boughs: 7,
    breeze: [1.8, 0.9, 14],
    band: [1300, 2500, 1.5],
    climb: 0.35,
    flutter: [5, 0.4],
    touch: [40, 0.022, 0.7],
    dull: 4800,
    among: knock,
  },
];

const LAWNS: readonly Plant[] = [
  // A park lawn: blades too short to brush far, all air.
  {
    seconds: 6.4,
    boughs: 6,
    breeze: [1.6, 0.8, 15],
    band: [1900, 3000, 0.75],
    flutter: [7.5, 0.2],
    touch: [300, 0.007, 0.5],
    dull: 3600,
  },
  // Cogon as tall as a man leans over in long strokes. The tips slip free last, and higher.
  {
    seconds: 7.6,
    boughs: 6,
    breeze: [1.25, 0.8, 17],
    band: [650, 1350, 0.9],
    climb: 0.9,
    flutter: [4, 0.25],
    touch: [40, 0.03, 0.7],
    dull: 4200,
  },
  // Dry grass: thin, stiff and crisper.
  {
    seconds: 5.7,
    boughs: 6,
    breeze: [1.15, 0.5, 12],
    band: [1700, 3000, 0.9],
    climb: 0.3,
    flutter: [7, 0.45],
    touch: [130, 0.005, 0.8],
    dull: 4800,
  },
];

const PADDIES: readonly Plant[] = [
  // Green rice, soft and dense.
  {
    seconds: 8.4,
    boughs: 9,
    breeze: [2.8, 1.6, 16],
    band: [1000, 2300, 1],
    climb: 0.3,
    flutter: [6, 0.25],
    touch: [70, 0.014, 0.75],
    dull: 4000,
  },
  // Ripe rice: drier, and its heavy heads rattle faintly.
  {
    seconds: 7.2,
    boughs: 8,
    breeze: [1.8, 1.4, 17],
    band: [1200, 3000, 0.9],
    climb: 0.2,
    flutter: [9, 0.5],
    touch: [90, 0.004, 0.9],
    dull: 5000,
  },
];

const SHRUBS: readonly Plant[] = [
  // A clipped hedge: small, stiff leaves.
  {
    seconds: 5.8,
    boughs: 7,
    breeze: [1.15, 0.4, 12],
    band: [1200, 2500, 1.1],
    flutter: [8.5, 0.6],
    touch: [50, 0.009, 0.8],
    dull: 4600,
  },
  // Garden plants with broad leaves that flap softly.
  {
    seconds: 6.6,
    boughs: 6,
    breeze: [1.3, 0.5, 12],
    band: [700, 1700, 0.9],
    flutter: [5.5, 0.55],
    touch: [28, 0.016, 0.9],
    dull: 3800,
  },
];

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
 * view, so they are what a steady breeze sounds like: they never fall silent or build to a gust.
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

  // Tree crowns: a deep, soft hush that surges from bough to bough.
  leaves: (rand, take) => foliage(nth(TREES, take), rand),

  // Blades brushing past each other close to the ground.
  grass: (rand, take) => foliage(nth(LAWNS, take), rand),

  // A paddy field: every push runs across it in a wave of whispers.
  rice: (rand, take) => foliage(nth(PADDIES, take), rand),

  // Shrubs and garden plants, near enough to hear their single leaves.
  hedge: (rand, take) => foliage(nth(SHRUBS, take), rand),
  // A kite far up: thin paper that ripples on its frame, fold after fold and never evenly, in pulls
  // that come and go. All of it is soft and low, or it would hiss and rattle.
  kite(rand, take) {
    const { seconds, folds } = nth(
      [
        { seconds: 5.8, folds: 31 },
        { seconds: 5.2, folds: 26 },
      ],
      take,
    );
    const out = buffer(seconds);
    const [cloth, crease] = [230, 460].map((f) =>
      filter(filter(noise(32768, rand), 'band', f, 0.9), 'low', 700),
    );
    const pulls = swell(folds, 4, rand);
    for (let k = 0; k < folds; k++) {
      const time = ((k + between(rand, 0, 0.35)) / folds) * seconds;
      // Over, and more weakly back; one fold runs into the next.
      const g = (0.35 + 0.65 * pulls[k]!) * (k % 2 ? 0.7 : 1) * between(rand, 0.8, 1);
      puff(out, cloth!, time, 0.1, 0.075, g, rand);
      puff(out, crease!, time + 0.03, 0.075, 0.05, 0.5 * g, rand);
    }
    return filter(out, 'low', 900, 0.6);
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

/** A dry leaf's dash over concrete: when it starts, how long it lasts, how small it is, its level. */
type Dash = readonly [start: number, length: number, size: number, level: number];
const DASHES: readonly { seconds: number; dashes: readonly Dash[] }[] = [
  // One big curled leaf budges, catches, and then hurries on.
  {
    seconds: 1.7,
    dashes: [
      [0.02, 0.28, 0.78, 0.5],
      [0.5, 0.75, 0.78, 1],
      [1.42, 0.1, 0.78, 0.35],
    ],
  },
  // Three small ones after each other.
  {
    seconds: 2.3,
    dashes: [
      [0.02, 0.62, 1.15, 0.7],
      [0.4, 0.8, 0.95, 1],
      [1.05, 0.55, 1.35, 0.6],
      [1.72, 0.3, 0.95, 0.4],
    ],
  },
  // A handful swept up at once, that settles as quickly.
  {
    seconds: 1.3,
    dashes: [
      [0.02, 0.7, 0.9, 0.8],
      [0.1, 0.6, 1.2, 0.7],
      [0.17, 0.75, 1.45, 0.55],
      [0.26, 0.45, 1.05, 0.8],
      [0.95, 0.15, 1.2, 0.3],
    ],
  },
];

export const BREEZE_SHOTS = {
  // A kite flies a loop: its paper flutters faster and faster as it dives, the air goes by in one soft
  // swoop, and the folds come apart again as it climbs.
  kiteLoop(rand, take) {
    const { seconds, dive } = nth(
      [
        { seconds: 1.7, dive: 0.42 },
        { seconds: 1.5, dive: 0.36 },
      ],
      take,
    );
    const out = buffer(seconds);
    const n = out.length;
    const rush = [0, 0, 0.6 * dive, 0.35, dive, 1, 0.8, 0.25, 1, 0];
    const air = filter(noise(n, rand), 'band', [0, 210, dive, 520, 1, 190], 0.8, false);
    mix(
      out,
      air.map((v, i) => 0.6 * v * at(rush, i / n)),
    );
    const [cloth, crease] = [250, 480].map((f) =>
      filter(filter(noise(16384, rand), 'band', f, 0.9), 'low', 700),
    );
    for (let time = 0.02, k = 0; time < 0.92 * seconds; k++) {
      const pull = at(rush, time / seconds);
      const g = (0.3 + 0.7 * pull) * (k % 2 ? 0.7 : 1) * between(rand, 0.8, 1);
      puff(out, cloth!, time, 0.03, 0.045, g, rand);
      puff(out, crease!, time + 0.015, 0.025, 0.03, 0.5 * g, rand);
      time += between(rand, 0.9, 1.1) / (6 + 9 * pull);
    }
    return filter(filter(out, 'low', 900, 0.6, false), 'low', 1100, 0.6, false);
  },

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

  // Dry leaves scuttling over concrete in a gust: a curled edge scrapes over the grit, catches and
  // lets go again, quicker as the wind takes hold and slower as it drops them.
  skitter(rand, take) {
    const { seconds, dashes } = nth(DASHES, take);
    const out = buffer(seconds);
    for (const [start, length, size, level] of dashes) {
      const paper = resonate(noise(8192, rand), [
        [900 * size, 2.2, 0.55],
        [1900 * size, 1.8, 1],
        [3300 * size, 1.6, 0.8],
      ]);
      for (let time = start; time < start + length;) {
        const speed = Math.sin(Math.PI * (0.2 + (0.65 * (time - start)) / length));
        const scrape = between(rand, 0.02, 0.12) * (1.5 - 0.8 * speed);
        const g = level * (0.35 + 0.65 * speed) * between(rand, 0.5, 1);
        puff(out, paper, time, 0.4 * scrape, 0.2 * scrape, 0.35 * g, rand);
        for (let grit = time; grit < time + scrape;) {
          puff(out, paper, grit, 0.0008, 0.0025, g * between(rand, 0.2, 1), rand);
          grit += between(rand, 0.5, 1.5) / (90 + 130 * speed);
        }
        time += scrape;
        if (rand() < 0.5) puff(out, paper, time, 0.001, 0.006, 0.8 * g, rand);
        time += (0.012 + 0.12 * rand() ** 2) * (1.7 - speed);
      }
    }
    return filter(out, 'low', 6000, 0.6, false);
  },
} satisfies Record<string, Build>;
