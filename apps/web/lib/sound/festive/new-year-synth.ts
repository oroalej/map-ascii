import {
  at,
  between,
  buffer,
  echo,
  filter,
  mix,
  noise,
  nth,
  puff,
  strike,
  voice,
  type Build,
  type Curve,
} from '../dsp';
import type { NEW_YEAR_LOOPS, NEW_YEAR_SHOTS } from './new-year';

export const NEW_YEAR_LOOP_BUILDS: Record<keyof typeof NEW_YEAR_LOOPS, Build> = {
  // Shells all over the city, too far off for a crack: each a soft thud and its roll off the houses.
  cityBooms(rand) {
    const seconds = 6;
    const out = buffer(seconds);
    const low = filter(noise(32768, rand), 'low', 330, 0.7);
    const deep = filter(noise(32768, rand), 'low', 150, 0.8);
    for (let k = 0; k < 19; k++) {
      const time = ((k + between(rand, 0.1, 0.9)) / 19) * seconds;
      const near = rand() ** 2.2;
      const g = 0.25 + near;
      strike(out, time, between(rand, 74, 128), between(rand, 0.05, 0.09), 0.55 * g);
      puff(out, k % 3 ? low : deep, time, 0.006 + 0.02 * (1 - near), between(rand, 0.09, 0.2), 2.4 * g, rand); // prettier-ignore
      puff(out, deep, time + 0.12, 0.1, between(rand, 0.25, 0.4), 1.1 * g, rand);
    }
    return echo(out, [[0.21, 0.3], [0.47, 0.2]], 130); // prettier-ignore
  },

  // One small bang after another, uneven, some of them on top of each other; the second is farther along.
  crackers(rand, take) {
    const seconds = 4;
    const out = buffer(seconds);
    const snap = filter(noise(16384, rand), 'band', take ? 1150 : 1500, 0.6);
    const thud = filter(noise(16384, rand), 'low', 420, 0.7);
    for (
      let time = 0;
      time < seconds;
      time += between(rand, 0.018, 0.13) * (rand() < 0.12 ? 2.4 : 1)
    ) {
      const g = 0.25 + 0.75 * rand() ** 2;
      puff(out, snap, time, 0.0006, between(rand, 0.004, 0.009), 1.5 * g, rand);
      puff(out, thud, time, 0.001, 0.02, 1.1 * g, rand);
      strike(out, time, between(rand, 210, 340), 0.012, 0.3 * g);
    }
    // The walls of the street answer.
    return echo(out, [[0.045, 0.34], [0.093, 0.2]], 900); // prettier-ignore
  },

  // Sparks that leave a fountain, tick by tick: thick and thin by turns.
  fizz(rand) {
    const seconds = 5;
    const out = buffer(seconds);
    const ticks = [1900, 2700, 3600].map((f) => filter(noise(8192, rand), 'band', f, 1.6));
    const air = filter(noise(16384, rand), 'band', 700, 0.6);
    const count = 900;
    for (let k = 0; k < count; k++) {
      const time = (k / count) * seconds + 0.02 * rand();
      const flow = 0.55 + 0.45 * Math.sin((2 * Math.PI * 7 * time) / seconds) * Math.sin((2 * Math.PI * 3 * time) / seconds + 1); // prettier-ignore
      const g = flow * rand() ** 2.5;
      puff(out, ticks[k % 3]!, time % seconds, 0.0004, between(rand, 0.0012, 0.004), 1.4 * g, rand);
      if (k % 6 === 0) puff(out, air, time % seconds, 0.02, 0.05, 0.16 * flow, rand);
    }
    return out;
  },
};

/** A paper horn has a reed: a flat, tinny buzz. When it is blown, how long, and how it bends. */
const TOOTS: readonly {
  pitch: number;
  toots: readonly (readonly [number, number])[];
  bend: number;
}[] = [
  { pitch: 415, toots: [[0.01, 0.95]], bend: 1.04 },
  { pitch: 520, toots: [[0.01, 0.16], [0.24, 0.16], [0.47, 0.62]], bend: 1.02 }, // prettier-ignore
  { pitch: 311, toots: [[0.01, 1.25]], bend: 1.08 },
  { pitch: 466, toots: [[0.01, 0.3], [0.4, 0.75]], bend: 0.95 }, // prettier-ignore
  { pitch: 622, toots: [[0.01, 0.2], [0.27, 0.2], [0.53, 0.2], [0.8, 0.34]], bend: 1.05 }, // prettier-ignore
];

export const NEW_YEAR_SHOT_BUILDS: Record<keyof typeof NEW_YEAR_SHOTS, Build> = {
  torotot(rand, take) {
    const { pitch, toots, bend } = nth(TOOTS, take);
    const [last, long] = toots.at(-1)!;
    const out = buffer(last + long + 0.12);
    for (const [time, seconds] of toots) {
      const amp: Curve = [0, 0, 0.05, 0.85, 0.3, 1, 0.85, 0.8, 1, 0];
      voice(out, time, seconds, rand, {
        // Breath runs short toward the end.
        pitch: [0, pitch * 0.94, 0.08, pitch, 0.7, pitch * bend, 1, pitch * 0.93],
        amp,
        formants: [
          [pitch * 2.1, 2.2, 1],
          [1450, 3, 0.75],
          [2500, 4, 0.22],
        ],
        breath: 0.05,
        rasp: 0.12,
      });
    }
    return filter(out, 'low', 3400, 0.6, false);
  },

  // Two of them, a pot and a lid, never quite together.
  potBang(rand, take) {
    const { pot, lid, beats } = nth(
      [
        { pot: 392, lid: 910, beats: [0, 0.2, 0.4, 0.5, 0.6, 0.82, 1.02, 1.22] },
        { pot: 330, lid: 1040, beats: [0, 0.15, 0.3, 0.6, 0.75, 0.9, 1.2] },
        { pot: 466, lid: 820, beats: [0, 0.24, 0.36, 0.48, 0.72, 0.96, 1.08] },
      ] as const,
      take,
    );
    const out = buffer(1.9);
    const clank = filter(noise(8192, rand), 'band', 1700, 0.8);
    for (const [k, beat] of beats.entries()) {
      const time = 0.01 + beat + 0.012 * rand();
      const f = k % 3 === 1 ? lid : pot;
      const g = between(rand, 0.6, 1);
      for (const [ratio, decay, gain] of [
        [1, 0.09, 0.6],
        [2.32, 0.06, 0.45],
        [3.76, 0.035, 0.22],
        [5.1, 0.02, 0.1],
      ] as const)
        // prettier-ignore
        strike(out, time, f * ratio * between(rand, 0.99, 1.01), decay, gain * g, false);
      puff(out, clank, time, 0.0005, 0.004, 0.7 * g, rand);
      strike(out, time, 170, 0.03, 0.4 * g, false);
    }
    return out;
  },

  // Many mouths, one short word, a little apart.
  countdown(rand, take) {
    const { vowel, high } = nth([{ vowel: 560, high: 1.0 }, { vowel: 700, high: 1.06 }, { vowel: 430, high: 1.12 }], take); // prettier-ignore
    const out = buffer(0.95);
    for (let k = 0; k < 17; k++) {
      const f = (k % 3 ? between(rand, 190, 390) : between(rand, 105, 170)) * high;
      const g = between(rand, 0.3, 0.7);
      const open = vowel * between(rand, 0.9, 1.15);
      voice(out, 0.01 + 0.09 * rand(), between(rand, 0.42, 0.62), rand, {
        pitch: [0, f * 0.95, 0.2, f * 1.1, 0.7, f, 1, f * 0.8],
        amp: [0, 0, 0.12, g, 0.55, g * 0.7, 1, 0],
        formants: [[open, 4, 1], [open * 2, 5, 0.5], [2700, 5, 0.18]], // prettier-ignore
        breath: 0.15,
        rasp: 0.2,
      });
    }
    return out;
  },

  // Stiff ribs over concrete: a run of dry ticks that swells and falls, not a rush of air.
  twigs(rand, take) {
    const seconds = nth([0.36, 0.44, 0.3], take);
    const out = buffer(seconds + 0.08);
    const rib = filter(noise(8192, rand), 'band', nth([1250, 1050, 1450], take), 0.9);
    const swell: Curve = [0, 0, 0.35, 1, 0.7, 0.6, 1, 0];
    for (let k = 0; k < 90; k++) {
      const t = rand();
      puff(out, rib, 0.005 + t * seconds * 0.94, 0.002, 0.004, at(swell, t) * between(rand, 0.3, 1), rand); // prettier-ignore
    }
    return mix(buffer(seconds + 0.08), out);
  },
};
