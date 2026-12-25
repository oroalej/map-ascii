/**
 * What wheels do to a road that isn't smooth: a full pothole splashes, a dry one thumps, and the dry
 * leaves along the curb fly up. Recordings are played in their place (recordings.ts).
 */
import {
  between,
  bubble,
  buffer,
  type Build,
  filter,
  noise,
  nth,
  puff,
  strike,
  swell,
} from './dsp';

/** How heavy the wash is, Hz, how long it hangs, s, and how many drops fall back beside the car. */
const WASHES = [
  { body: 760, hangs: 0.13, drops: 16 },
  { body: 900, hangs: 0.1, drops: 12 },
  { body: 640, hangs: 0.17, drops: 20 },
] as const;

/** Where the wheels of a car come down, s, how hard, and how stiff its springs are, Hz. */
const JOLTS = [
  { springs: 74, wheels: [[0.008, 1], [0.3, 0.7]], loose: 3 }, // prettier-ignore
  { springs: 88, wheels: [[0.008, 1]], loose: 2 },
  { springs: 64, wheels: [[0.008, 0.8], [0.36, 1]], loose: 4 }, // prettier-ignore
] as const;
/** What is loose in it: a short dull knock each, Hz. */
const LOOSE = [320, 700] as const;

/** How long the leaves are in the air, s, when most of them are, and how big they are. */
const RUSHES = [
  { seconds: 1.2, peak: 0.2, size: 1 },
  { seconds: 1.05, peak: 0.14, size: 1.12 },
  { seconds: 1.4, peak: 0.26, size: 0.88 },
] as const;

export const ROAD_SHOTS = {
  // The wheel drops in, throws the water aside in one wash, and it patters down beside the car.
  puddle(rand, take) {
    const { body, hangs, drops } = nth(WASHES, take);
    const out = buffer(1.2);
    const water = filter(noise(8192, rand), 'band', body, 0.6);
    const spray = filter(noise(8192, rand), 'band', 2.1 * body, 0.8);
    strike(out, 0.004, 92, 0.03, 0.5, false);
    puff(out, water, 0.006, 0.03, hangs, 1.5, rand);
    puff(out, spray, 0.03, 0.06, 0.9 * hangs, 0.7, rand);
    for (let k = 0; k < drops; k++) {
      const t = 0.16 + 0.6 * rand() ** 1.4;
      bubble(out, t, between(rand, 450, 1500), between(rand, 0.05, 0.22) * (1 - t));
    }
    return filter(out, 'low', 3000, 0.6, false);
  },

  // Rubber and springs take it: a dull thump for each axle, and then the doors and the load.
  jolt(rand, take) {
    const { springs, wheels, loose } = nth(JOLTS, take);
    const out = buffer(0.6);
    const tire = filter(noise(8192, rand), 'low', 420, 0.7);
    for (const [time, hard] of wheels) {
      strike(out, time, springs, 0.022, 0.8 * hard, false);
      strike(out, time + 0.004, 2.3 * springs, 0.012, 0.5 * hard, false);
      puff(out, tire, time, 0.004, 0.034, 3.4 * hard, rand);
      for (let k = 0; k < loose; k++)
        strike(
          out,
          time + 0.02 + 0.09 * rand(),
          between(rand, ...LOOSE),
          0.008,
          between(rand, 0.12, 0.35) * hard,
          false,
        );
    }
    return filter(out, 'low', 900, 0.6, false);
  },

  // The wind of the car lifts them all at once: they rush along with it, tick over the road and settle.
  scatter(rand, take) {
    const { seconds, peak, size } = nth(RUSHES, take);
    const out = buffer(seconds);
    const n = out.length;
    const rush = filter(noise(n, rand), 'band', 1500 * size, 0.7, false);
    const flutter = swell(n, Math.round(24 * seconds), rand);
    const strong = (t: number) => (t < peak ? (t / peak) ** 1.5 : Math.exp((peak - t) / 0.26));
    for (let i = 0; i < n; i++)
      out[i] = rush[i]! * (0.35 + 0.65 * flutter[i]!) * strong((i / n) * seconds);
    const dry = filter(noise(8192, rand), 'band', 2300 * size, 0.9);
    for (let time = 0.04; time < seconds - 0.12;) {
      const g = strong(time);
      puff(out, dry, time, 0.001, between(rand, 0.003, 0.009), between(rand, 0.3, 1.3) * g, rand);
      time += between(rand, 0.4, 1.6) / (22 + 60 * g);
    }
    return filter(out, 'low', 5000, 0.6, false);
  },
} satisfies Record<string, Build>;
