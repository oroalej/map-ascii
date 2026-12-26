/** What the power sounds like: a streetlight that is switched, and a block that loses it. */
import {
  between,
  buffer,
  type Build,
  filter,
  noise,
  nth,
  puff,
  SOUND_RATE,
  strike,
  swell,
  tone,
} from './dsp';
import { crackle, replay, say, tune } from './places';

/** How loud each harmonic of the mains is. A small speaker plays only the higher ones. */
export const HUM = [1, 0.7, 0.45, 0.2, 0.08] as const;
/** When a streetlight that comes on is lit, s: it stutters before it stays. */
const STUTTER = [
  [0.01, 0.06],
  [0.14, 0.18],
  [0.38, 0.32],
] as const;
/** The neighbors who say it, by the pitch of their voice and the size of their mouth. */
const STREETS = [
  [
    [118, 1],
    [146, 1.02],
    [205, 1.15],
    [238, 1.18],
    [310, 1.32],
  ],
  // More children.
  [
    [128, 1],
    [218, 1.16],
    [262, 1.2],
    [325, 1.32],
    [352, 1.36],
  ],
] as const;

export const POWER_SHOTS = {
  // A switch: its spring lets go, and it lands.
  lampSwitch(rand) {
    const out = buffer(0.2);
    for (const [time, f, decay, level] of [
      [0.01, 2400, 0.002, 0.8],
      [0.045, 1100, 0.004, 1],
      [0.045, 310, 0.008, 0.5],
    ] as const)
      strike(out, time, f * between(rand, 0.98, 1.02), decay, level, false);
    return out;
  },

  // The lamp's ballast: it buzzes each time the light catches, and settles once it stays.
  ballast() {
    const out = buffer(1.25);
    for (const [time, seconds] of STUTTER)
      tone(out, time, seconds, 120, [0, 0, 0.12, 0.8, 0.85, 0.7, 1, 0], HUM);
    tone(out, 0.78, 0.45, 120, [0, 0, 0.05, 1, 0.3, 0.45, 1, 0], HUM);
    return filter(out, 'low', 700, 0.6, false);
  },

  // A block goes dark: the breaker falls, and everything that hummed runs down.
  clunk(rand) {
    const out = buffer(1.1);
    tone(out, 0.01, 0.3, [0, 60, 1, 45], [0, 0, 0.05, 1, 0.3, 0.5, 1, 0], [1, 0.7, 0.35, 0.12]);
    strike(out, 0.012, 1450 * between(rand, 0.98, 1.02), 0.012, 0.22, false);
    strike(out, 0.012, 690, 0.018, 0.25, false);
    tone(out, 0.05, 0.9, [0, 120, 0.25, 114, 1, 50], [0, 0, 0.06, 0.5, 0.5, 0.35, 1, 0], HUM);
    return filter(out, 'low', 1800, 0.6, false);
  },

  // A line comes down in a storm: a dull bang up the street, and the arc that spits after it.
  bang(rand) {
    const out = buffer(1.3);
    const low = filter(noise(16384, rand), 'low', 380, 0.7);
    strike(out, 0.01, 72, 0.07, 0.5, false);
    strike(out, 0.01, 131, 0.04, 0.45, false);
    puff(out, low, 0.01, 0.002, 0.09, 2.2, rand);
    // It buzzes at twice the mains for as long as it burns, and goes out in ticks.
    tone(out, 0.05, 0.34, 120, [0, 0, 0.1, 0.5, 0.6, 0.3, 1, 0], HUM);
    crackle(out, 0.06, 0.95, 60, [900, 3400], 0.5, rand);
    return filter(out, 'low', 2600, 0.6, false);
  },

  // The line spits: a short buzz, and a few ticks with it.
  arc(rand, take) {
    const out = buffer(0.6);
    const burns = nth([0.16, 0.24, 0.1], take);
    tone(out, 0.01, burns, 120, [0, 0, 0.1, 0.8, 0.5, 0.35, 0.7, 0.7, 1, 0], HUM);
    crackle(out, 0.01, burns + 0.22, 26, [900, 3200], 0.5, rand);
    return filter(out, 'low', 2400, 0.6, false);
  },

  // Most of its arcs are smaller: a tick or a few, and the mains behind them for a moment.
  snap(rand, take) {
    const out = buffer(0.34);
    const [ticks, burns] = nth([[2, 0.06], [4, 0.12], [3, 0.09], [6, 0.17]] as const, take); // prettier-ignore
    tone(out, 0.01, burns, 120, [0, 0, 0.1, 0.55, 0.6, 0.3, 1, 0], HUM);
    for (let k = 0; k < ticks; k++) {
      const time = 0.01 + (burns * (k + 0.6 * rand())) / ticks;
      strike(out, time, between(rand, 850, 1900), 0.0022, between(rand, 0.4, 0.9), false);
      strike(out, time, between(rand, 260, 420), 0.006, 0.4, false);
    }
    return filter(out, 'low', 2200, 0.6, false);
  },

  // And it comes back: the same hum climbs to its note.
  hum() {
    const out = buffer(0.85);
    tone(out, 0.01, 0.75, [0, 50, 0.6, 112, 1, 120], [0, 0, 0.55, 0.8, 0.75, 1, 1, 0], HUM);
    return filter(out, 'low', 900, 0.6, false);
  },

  // "Awww": a few neighbors, not together, each down from their own note.
  aww(rand, take) {
    const out = buffer(1.25);
    nth(STREETS, take).forEach(([pitch, mouth], k) => {
      const who = { pitch, mouth, breath: 0.06, rasp: 0.08, legato: 1 };
      const words = tune(
        `o1.12:0.6 o${between(rand, 0.98, 1.06)} o${between(rand, 0.74, 0.82)}:1.5`,
      );
      const late = 0.01 + (0.25 * ((k * 3) % 5)) / 5 + between(rand, 0, 0.05);
      replay(out, say(rand, between(rand, 0.78, 0.92), who, words), late, between(rand, 0.6, 1));
    });
    return filter(out, 'low', 2200, 0.6, false);
  },
  // The tune of an ad on an LED screen: four notes from a small speaker, up on its post.
  jingle(rand, take) {
    const out = buffer(1.5);
    const notes = nth([[0, 4, 7, 12], [7, 4, 9, 12], [0, 7, 5, 9]] as const, take); // prettier-ignore
    notes.forEach((note, k) => {
      const f = 523.25 * 2 ** (note / 12);
      const at = 0.01 + 0.15 * k + between(rand, 0, 0.004);
      const rings = k === 3 ? 0.9 : 0.3;
      tone(out, at, rings, f, [0, 0, 0.02, 1, 0.2, 0.45, 1, 0], [1, 0.35, 0.18, 0.08]);
    });
    return filter(filter(out, 'low', 3200, 0.6, false), 'high', 320, 0.6, false);
  },
} satisfies Record<string, Build>;

export const POWER_LOOPS = {
  // The wire on the ground: the mains' own hum, low, that swells and sinks and catches now and then.
  buzz(rand) {
    const out = buffer(5);
    tone(out, 0, 5, 120, [0, 1, 1, 1], HUM);
    tone(out, 0, 5, 60, [0, 1, 1, 1], [0.5, 0, 0.3]);
    const [slow, quick] = [swell(out.length, 5, rand), swell(out.length, 46, rand)];
    for (let i = 0; i < out.length; i++) out[i]! *= 0.35 + 0.4 * slow[i]! + 0.45 * quick[i]! ** 3;
    return filter(out, 'low', 520, 0.6);
  },
  /** Several large ones side by side, each a hair off the others' loudness: it breathes, and never catches. */
  transformer(rand) {
    const out = buffer(6);
    // The iron moves twice in a turn of the mains, so there are only even multiples of it.
    for (const [f, level] of [
      [120, 1],
      [240, 0.55],
      [360, 0.22],
      [480, 0.12],
      [600, 0.05],
    ] as const) {
      const breath = swell(out.length, 3, rand);
      const one = new Float32Array(out.length);
      tone(one, 0, 6, f, [0, 1, 1, 1], [level]);
      for (let i = 0; i < out.length; i++) out[i]! += one[i]! * (0.72 + 0.28 * breath[i]!);
    }
    return filter(out, 'low', 700, 0.6);
  },
  /** Large fans side by side: air that their blades cut into, none quite as fast as the next, over the hum of their motors. */
  fans(rand) {
    const out = filter(filter(noise(6 * SOUND_RATE, rand), 'high', 90), 'low', 620, 0.6);
    // Whole turns in the six seconds, so that it never catches.
    const beats = [11.5, 12, 12.5].map((f) => f + Math.round(between(rand, -1, 1)) / 6);
    for (let i = 0; i < out.length; i++) {
      const cut = beats.reduce((sum, f) => sum + Math.sin((2 * Math.PI * f * i) / SOUND_RATE), 0);
      out[i]! *= 0.75 + 0.11 * cut;
    }
    tone(out, 0, 6, 120, [0, 1, 1, 1], [0.05, 0.02]);
    return out;
  },
  /** Water on the wires: a fine dry crackle, twice in every turn of the mains, that comes and goes. */
  corona(rand) {
    const out = filter(filter(noise(5 * SOUND_RATE, rand), 'high', 2200), 'low', 7000);
    const [slow, quick] = [swell(out.length, 6, rand), swell(out.length, 60, rand)];
    for (let i = 0; i < out.length; i++) {
      const beat = Math.abs(Math.sin((2 * Math.PI * 60 * i) / SOUND_RATE)) ** 3;
      out[i]! *= beat * (0.3 + 0.5 * slow[i]! + 0.6 * quick[i]! ** 4);
    }
    return out;
  },
} satisfies Record<string, Build>;
