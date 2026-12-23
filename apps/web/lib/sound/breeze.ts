import {
  at,
  between,
  buffer,
  type Build,
  type Curve,
  filter,
  mix,
  noise,
  puff,
  type Rand,
  resonate,
  strike,
  swell,
} from './dsp';

/** Noise made of separate grains over a faint hiss: `share` is how many samples hold one. */
function grains(n: number, share: number, rand: Rand): Float32Array {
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
  leaves(rand) {
    const seconds = 6;
    const out = buffer(seconds);
    const n = out.length;
    const twigs = [2000, 2900, 4000].map((f) => filter(grains(16384, 0.08, rand), 'band', f, 0.7));
    const boughs = 13;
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
    for (const start of [0.35, 1.7, 2.45, 3.9, 5.05]) {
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

export const BREEZE_SHOTS = {
  // Bamboo bending and easing back: the stems stick, slip and stick again, in jolts that crowd
  // together as the bend speeds up, and the hollow wood gives them its note.
  creak(rand) {
    const seconds = 1.5;
    const slips = buffer(seconds);
    const rate: Curve = [0, 34, 0.25, 74, 0.42, 40, 0.52, 27, 0.68, 66, 0.86, 108, 1, 60];
    const force: Curve = [0, 0, 0.08, 0.4, 0.27, 1, 0.45, 0.3, 0.53, 0.2, 0.7, 0.75, 0.96, 0];
    const fiber = filter(noise(8192, rand), 'band', 1300, 0.6);
    for (let time = 0.015; time < 0.96 * seconds;) {
      const t = time / seconds;
      const g = at(force, t) * between(rand, 0.5, 1);
      puff(slips, fiber, time, 0.0008, 0.0016, g, rand);
      strike(slips, time, 520, 0.0011, 0.6 * g, false);
      time += between(rand, 0.86, 1.14) / at(rate, t);
    }
    const wood = resonate(
      slips,
      [
        [[0, 345, 0.27, 372, 0.52, 340, 0.86, 392, 1, 370], 8, 1],
        [845, 11, 0.8],
        [1460, 12, 0.45],
        [2280, 9, 0.2],
      ],
      0.08,
      false,
    );
    return filter(wood, 'low', 2600, 0.6, false);
  },

  // A loose roof sheet: the gust lifts its edge and it chatters back down on the purlin, three
  // times, never landing on quite the same spot.
  rattle(rand) {
    const out = buffer(1.2);
    const scuff = filter(noise(8192, rand), 'band', 1250, 0.6);
    for (const [start, bounces, first, level] of [
      [0.015, 5, 0.066, 0.45],
      [0.3, 8, 0.078, 1],
      [0.78, 6, 0.056, 0.4],
    ] as const) {
      let time: number = start;
      let gap: number = first;
      for (let k = 0; k < bounces; k++) {
        const g = level * 0.78 ** k * between(rand, 0.65, 1);
        // One corner, then the next.
        for (const [late, share] of [
          [0, 1],
          [between(rand, 0.004, 0.013), 0.6],
        ] as const) {
          for (const [f, decay] of TIN)
            strike(
              out,
              time + late,
              f * between(rand, 0.97, 1.03),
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
    return filter(out, 'low', 3000, 0.55, false);
  },
} satisfies Record<string, Build>;
