/** The voices of the animals of the wild (wild.ts): frogs after rain, egrets, and bats. */
import {
  at,
  between,
  buffer,
  type Build,
  type Curve,
  filter,
  noise,
  nth,
  puff,
  type Rand,
  SOUND_RATE,
  STEP,
  strike,
  tone,
  voice,
} from './dsp';

/** A frog's croak: one note, let out of its throat in pulses. */
interface Croak {
  /** The note of its throat sac, Hz, as it fills and empties. */
  note: Curve;
  /** Pulses a second: slow enough at first to be told apart, "krr". */
  pulses: Curve;
  /** How far each one closes the throat again, 1 all the way: least at the end, "ok". */
  shut: Curve;
  amp: Curve;
}

/** Adds a croak. Every pulse swells and sinks like the crest of a wave, so that none of them clicks. */
function croak(out: Float32Array, time: number, seconds: number, c: Croak, rand: Rand) {
  const n = Math.floor(seconds * SOUND_RATE);
  const start = Math.floor(time * SOUND_RATE);
  const uneven = between(rand, 0.96, 1.04);
  let [phase, pulse] = [0, 0];
  let [step, beat, shut, amp] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const u = i / n;
    if (i % STEP === 0) {
      step = (2 * Math.PI * at(c.note, u)) / SOUND_RATE;
      beat = (at(c.pulses, u) * uneven) / SOUND_RATE;
      shut = at(c.shut, u);
    }
    amp = at(c.amp, u);
    phase += step;
    pulse += beat;
    const open = 1 - shut * (0.5 + 0.5 * Math.cos(2 * Math.PI * pulse)) ** 0.8;
    const sac = Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase);
    out[start + i]! += amp * open * sac;
  }
}

/** How a howl goes, by its take: its notes, Hz, and when it yips before it, s. */
const HOWLS: readonly { seconds: number; notes: Curve; yips: readonly number[] }[] = [
  { seconds: 2.4, notes: [0, 310, 0.16, 560, 0.3, 610, 0.7, 585, 1, 380], yips: [] },
  { seconds: 2.2, notes: [0, 340, 0.2, 505, 0.6, 520, 0.72, 470, 1, 330], yips: [0.02, 0.22] },
  { seconds: 2.35, notes: [0, 270, 0.2, 470, 0.45, 455, 0.5, 530, 0.8, 515, 1, 300], yips: [] },
];
const MUZZLE: Parameters<typeof voice>[4]['formants'] = [
  [[0, 420, 0.2, 620, 1, 460], 3.5, 1],
  [[0, 1050, 1, 900], 4, 0.35],
];

/** Bees round a tree in flower: how many come close at most, and how long it lasts, s. */
const HUMS = [
  { seconds: 2.4, bees: 5 },
  { seconds: 2, bees: 3 },
  { seconds: 2.5, bees: 6 },
] as const;

export const CRITTER_SHOTS = {
  // A dog that howls at a siren: it slides up into its note, holds it with a slight waver and lets it
  // sink. The lips make it round, so little is left of its upper partials.
  howl(rand, take) {
    const { seconds, notes, yips } = nth(HOWLS, take);
    const out = buffer(seconds + 0.1);
    for (const time of yips)
      voice(out, time, 0.13, rand, {
        ...{ pitch: [0, 300, 0.4, 460, 1, 330], amp: [0, 0, 0.2, 0.8, 1, 0], formants: MUZZLE },
        ...{ breath: 0.2, rasp: 0.5 },
      });
    const from = yips.length ? yips.at(-1)! + 0.16 : 0.02;
    const long = seconds - from;
    // It wavers more and more to the end.
    const waver = between(rand, 4.6, 6);
    const pitch = Array.from({ length: 41 }, (_, i) => {
      const u = i / 40;
      return [u, at(notes, u) * (1 + 0.012 * u * Math.sin(2 * Math.PI * waver * long * u))];
    }).flat();
    voice(out, from, long, rand, {
      ...{ pitch, amp: [0, 0, 0.12, 0.7, 0.3, 1, 0.75, 0.75, 1, 0], formants: MUZZLE },
      ...{ breath: 0.05, rasp: 0.12 },
    });
    return filter(out, 'low', 1500, 0.6, false);
  },

  // Each bee comes by, hangs before a flower and goes on: its note, some 230 beats of its wings a
  // second, rises as it nears and sinks again, and is never quite steady.
  bees(rand, take) {
    const { seconds, bees } = nth(HUMS, take);
    const out = buffer(seconds);
    for (let k = 0; k < bees; k++) {
      const lasts = between(rand, 0.9, 1.7);
      const from = (seconds - lasts - 0.05) * (k / Math.max(1, bees - 1));
      const note = between(rand, 195, 262);
      const wobble = () => note * between(rand, 0.96, 1.05);
      const near = between(rand, 0.3, 1);
      tone(
        out,
        from,
        lasts,
        [0, note * 1.05, 0.2, wobble(), 0.4, wobble(), 0.6, wobble(), 0.8, wobble(), 1, note * 0.9],
        [0, 0, 0.35, near, 0.55, near * 0.7, 0.7, near * 0.9, 1, 0],
        [1, 0.62, 0.42, 0.3, 0.2, 0.13, 0.08],
      );
    }
    return filter(out, 'low', 1500, 0.6, false);
  },

  // A grass cutter: a small two-stroke engine that whines, and sinks each time the line bites into the
  // grass, which goes "shh". It swells in and out, so that one runs into the next.
  trimmer(rand) {
    const seconds = 2.45;
    const out = buffer(seconds);
    const whine = between(rand, 118, 128);
    const bites = [0.22, 0.47, 0.72].map((t) => t + between(rand, -0.04, 0.04));
    const pitch = [0, whine, ...bites.flatMap((t) => [t - 0.06, whine * 1.04, t, whine * between(rand, 0.86, 0.92)]), 1, whine]; // prettier-ignore
    const swell = [0, 0, 0.14, 1, 0.86, 1, 1, 0];
    tone(out, 0, seconds, pitch, swell, [0.5, 1, 0.7, 0.85, 0.5, 0.6, 0.35, 0.4, 0.25, 0.3, 0.18]);
    const grass = filter(noise(out.length, rand), 'band', 2600, 0.8, false);
    const shh = [0, 0, ...bites.flatMap((t) => [t - 0.07, 0.1, t, 0.75, t + 0.08, 0.12]), 1, 0];
    for (let i = 0; i < out.length; i++) out[i]! += grass[i]! * at(shh, i / out.length);
    return filter(out, 'low', 3400, 0.6, false);
  },

  // A rice-field frog, "krrok": low and round, a few slow pulses that run together. It is over about
  // when the throat is seen to sink again.
  frogCroak(rand, take) {
    const { seconds, ...call } = nth<Croak & { seconds: number }>(
      [
        {
          seconds: 0.3,
          note: [0, 430, 0.6, 480, 1, 440],
          pulses: [0, 36, 0.6, 48, 1, 64],
          shut: [0, 1, 0.55, 0.95, 0.75, 0.4, 1, 0.3],
          amp: [0, 0, 0.12, 0.5, 0.62, 0.75, 0.78, 1, 1, 0],
        },
        // An old one: deeper, and in no hurry.
        {
          seconds: 0.38,
          note: [0, 320, 0.65, 365, 1, 325],
          pulses: [0, 30, 0.7, 40, 1, 54],
          shut: [0, 1, 0.65, 0.95, 0.8, 0.45, 1, 0.35],
          amp: [0, 0, 0.1, 0.45, 0.68, 0.7, 0.82, 1, 1, 0],
        },
        // A short one, hardly more than "krok".
        {
          seconds: 0.22,
          note: [0, 500, 0.5, 560, 1, 490],
          pulses: [0, 44, 1, 66],
          shut: [0, 1, 0.45, 0.9, 0.7, 0.4, 1, 0.3],
          amp: [0, 0, 0.2, 0.6, 0.6, 1, 1, 0],
        },
        // It swallows the middle of it: "krr-ok".
        {
          seconds: 0.36,
          note: [0, 400, 0.5, 425, 0.62, 385, 0.8, 460, 1, 410],
          pulses: [0, 36, 0.5, 44, 1, 62],
          shut: [0, 1, 0.55, 1, 0.75, 0.4, 1, 0.3],
          amp: [0, 0, 0.1, 0.55, 0.42, 0.65, 0.58, 0.12, 0.78, 1, 1, 0],
        },
      ],
      take,
    );
    const out = buffer(seconds + 0.08);
    croak(out, 0.005, seconds, call, rand);
    // Its own skin and the wet ground take the edge off.
    return filter(out, 'low', 1500, 0.6, false);
  },

  // A little tree frog: a soft round "pip" that slips upward.
  frogPip(rand, take) {
    const pips = nth<readonly (readonly [time: number, seconds: number, f: number, g: number])[]>(
      [
        [[0.005, 0.12, 1330, 1]],
        [[0.005, 0.15, 1180, 1]],
        // Twice, quickly.
        [
          [0.005, 0.085, 1400, 0.7],
          [0.12, 0.1, 1460, 1],
        ],
      ],
      take,
    );
    const out = buffer(0.3);
    for (const [time, seconds, f, g] of pips) {
      const note = f * between(rand, 0.98, 1.02);
      tone(
        out,
        time,
        seconds,
        [0, note * 0.86, 0.5, note, 1, note * 1.1],
        [0, 0, 0.3, g, 0.55, 0.8 * g, 1, 0],
        [1, 0.14, 0.03],
      );
    }
    return out;
  },

  // A frog that comes down on the ground: a small wet pat, hands and belly at once, almost.
  frogHop(rand) {
    const out = buffer(0.2);
    const mud = filter(noise(8192, rand), 'low', 480, 0.6);
    for (const [time, level] of [
      [0.008, 0.6],
      [0.034, 1],
    ] as const) {
      puff(out, mud, time, 0.007, 0.014, level, rand);
      strike(out, time, 165, 0.016, 0.3 * level, false);
    }
    return filter(out, 'low', 700, 0.6, false);
  },

  // An egret that was sent off complains, hoarse and low: "kraak".
  egretCroak(rand, take) {
    const { seconds, caws } = nth(
      [
        { seconds: 0.45, caws: [[0.01, 0.36, 142, 1]] },
        // Twice, the second one half swallowed.
        {
          seconds: 0.6,
          caws: [
            [0.01, 0.24, 150, 1],
            [0.31, 0.2, 132, 0.6],
          ],
        },
        { seconds: 0.55, caws: [[0.01, 0.46, 126, 1]] },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    for (const [time, length, f, level] of caws)
      voice(out, time, length, rand, {
        pitch: [0, f * 0.9, 0.3, f * 1.06, 1, f * 0.8],
        amp: [0, 0, 0.14, level, 0.6, 0.8 * level, 1, 0],
        formants: [
          [[0, 500, 0.3, 740, 1, 540], 4.5, 1],
          [1300, 5, 0.35],
        ],
        breath: 0.1,
        rasp: 0.65,
      });
    return filter(out, 'low', 1900, 0.6, false);
  },

  // A bat, just inside of what an ear can hear: two or three tiny squeaks that fall.
  batChirp(rand, take) {
    const out = buffer(0.26);
    for (let i = 0; i < 2 + (take % 2); i++) {
      const f = between(rand, 4300, 4700);
      const time = 0.005 + i * between(rand, 0.06, 0.075);
      tone(out, time, 0.024, [0, f, 1, f * 0.8], [0, 0, 0.45, 1 - 0.25 * i, 1, 0]);
    }
    return out;
  },

  // One that is shooed scolds: a hurried string of squeaks, lower and hoarser, "tik-ik-ik-ik".
  batScold(rand, take) {
    const { seconds, note, squeaks } = nth(
      [
        {
          seconds: 0.5,
          note: 3500,
          squeaks: [
            [0.01, 0.6],
            [0.085, 0.9],
            [0.15, 1],
            [0.21, 0.8],
            [0.275, 0.55],
            [0.35, 0.3],
          ],
        },
        // Two sharp ones, a breath, and the rest of it.
        {
          seconds: 0.55,
          note: 3800,
          squeaks: [
            [0.01, 1],
            [0.07, 0.8],
            [0.22, 0.9],
            [0.275, 0.7],
            [0.33, 0.5],
            [0.39, 0.3],
          ],
        },
        {
          seconds: 0.35,
          note: 3250,
          squeaks: [
            [0.01, 0.8],
            [0.08, 1],
            [0.155, 0.7],
            [0.24, 0.35],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    for (const [time, level] of squeaks) {
      const f = note * between(rand, 0.95, 1.05);
      // Two notes so close together that they rub: that is what makes it hoarse.
      for (const [by, share] of [
        [1, 0.62],
        [1.045, 0.38],
      ] as const)
        tone(
          out,
          time,
          0.045,
          [0, 0.84 * f * by, 0.3, 1.1 * f * by, 1, 0.72 * f * by],
          [0, 0, 0.22, level * share, 0.6, 0.7 * level * share, 1, 0],
          [1, 0.2],
        );
    }
    return out;
  },
} satisfies Record<string, Build>;
