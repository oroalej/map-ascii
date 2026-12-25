/**
 * What is heard of streets that stand under water after long rain (SPEC.md §4 "Storms"): the feet and
 * the wheels that go through it, and the water itself.
 */
import type { SoundingAgent, Surroundings, Underfoot } from '@atlas/renderer';
import { between, bubble, buffer, type Build, filter, noise, nth, puff, swell, tone } from './dsp';
import { clamp, metersBetween, ramp } from './view';

/** From how deep on it is more than a wet street, and how much higher the ground beside a street lies, m (`WADE` and `FLOOD` in life/flood.ts). */
const DEEP = { wet: 0.04, kerb: 0.12 } as const;
const STREETS: readonly Underfoot['cls'][] = ['road_major', 'road_mid', 'road_minor'];
/** Whether ground lies beside the streets, a kerb higher; and whether it is a floor or a footbridge, over it all. */
export const beside = (cls: Underfoot['cls']) => !STREETS.includes(cls);
export const above = (cls: Underfoot['cls']) => /^(building|water)/.test(cls ?? '');

/** Whether whoever walks on this ground wades, where the water stands `depth` deep on a street, m. */
export const wades = (cls: Underfoot['cls'], depth: number) =>
  depth - (beside(cls) ? DEEP.kerb : 0) > DEEP.wet && !above(cls);

/** A vehicle in water whose speed nobody tells goes about this fast, m/s. */
const CREEPS = 1.5;
/** How hard a vehicle pushes through the flood where it is, 0-1: 0 while it stands, or is on dry ground. */
export function pushes(
  { lng, lat, speed = CREEPS }: Pick<SoundingAgent, 'lng' | 'lat' | 'speed'>,
  { flooded }: Pick<Surroundings, 'flooded'>,
): number {
  const depth = flooded(lng, lat);
  if (depth <= DEEP.wet || speed < 0.3) return 0;
  return ramp(0, 4, speed) * (0.4 + 0.6 * ramp(DEEP.wet, 0.3, depth));
}

/** Where the water is looked for around the middle of the view: so many places on a ring so wide, m. */
const AROUND = { places: 8, meters: 22 } as const;
const METERS_PER_DEGREE = metersBetween({ lng: 0, lat: 0 }, { lng: 0, lat: 1 });
/** How much of the ground around the visitor is under water, 0-1, and on which side, -1 to 1. */
export function floodAbout({
  bounds: [west, south, east, north],
  flooded,
}: Pick<Surroundings, 'bounds' | 'flooded'>) {
  const [lng, lat] = [(west + east) / 2, (south + north) / 2];
  const step = AROUND.meters / METERS_PER_DEGREE;
  let share = 0,
    pan = 0;
  for (let i = 0; i <= AROUND.places; i++) {
    const turn = (2 * Math.PI * i) / AROUND.places;
    const [x, y] = i ? [Math.cos(turn), Math.sin(turn)] : [0, 0];
    const deep = ramp(DEEP.wet, 0.25, flooded(lng + (x * step) / Math.cos((lat * Math.PI) / 180), lat + y * step)); // prettier-ignore
    share += deep / (AROUND.places + 1);
    pan += deep * x;
  }
  return { share, pan: share && clamp(pan / share / (AROUND.places + 1), -1, 1) };
}

export const WADING_LOOPS = {
  // What a vehicle pushes along: a soft, heavy wash that surges now and then, all of it low. It goes
  // over an engine, and nobody wants to hear that hiss.
  wade(rand, take) {
    const { seconds, body, surges } = nth(
      [
        { seconds: 5, body: 460, surges: 5 },
        { seconds: 5.6, body: 380, surges: 7 },
      ],
      take,
    );
    const n = buffer(seconds).length;
    const out = filter(filter(filter(noise(n, rand), 'low', body, 0.6), 'low', body, 0.6), 'high', 90, 0.6); // prettier-ignore
    const surge = swell(n, surges, rand);
    const ruffle = swell(n, 40, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.3 + 0.8 * surge[i]! + 0.25 * ruffle[i]!;
    // It laps against the doors, and gulps under the floor.
    const lap = filter(noise(16384, rand), 'band', 0.9 * body, 0.8);
    for (let i = 0; i < 7; i++) {
      const time = ((i + 0.7 * rand()) / 7) * seconds;
      puff(out, lap, time, between(rand, 0.05, 0.1), between(rand, 0.06, 0.12), 0.35, rand);
      for (let k = 0; k < 3; k++)
        bubble(out, time + 0.3 * rand(), between(rand, 220, 560), 0.12 * rand());
    }
    return out;
  },

  // Still water between houses: it laps at steps and gates in ones and twos, and somewhere a drain
  // that is nearly full swallows what it can.
  flood(rand, take) {
    const { seconds, drain } = nth(
      [
        { seconds: 6, drain: 310 },
        { seconds: 5.4, drain: 390 },
      ],
      take,
    );
    const n = buffer(seconds).length;
    const out = filter(noise(n, rand), 'band', 320, 0.6);
    const calm = swell(n, 6, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.04 + 0.06 * calm[i]!;
    const lap = filter(filter(noise(16384, rand), 'band', 420, 0.8), 'low', 1000, 0.6);
    for (let i = 0; i < 8; i++) {
      const time = ((i + 0.7 * rand()) / 8) * seconds;
      const loud = between(rand, 0.2, 0.55);
      puff(out, lap, time, between(rand, 0.06, 0.13), between(rand, 0.06, 0.12), loud, rand);
      for (let k = 0; k < 4; k++)
        bubble(out, time + 0.05 + 0.3 * rand(), between(rand, 420, 1000), 0.25 * loud * rand());
    }
    const gulp = swell(256, 9, rand);
    for (let i = 0; i < 90; i++) {
      const t = ((i + 0.8 * rand()) / 90) % 1;
      const loud = 0.16 * gulp[Math.floor(t * 256)]! ** 2 * (0.3 + 0.7 * rand());
      bubble(out, t * seconds, drain * between(rand, 0.85, 1.6), loud);
    }
    return out;
  },

  // A whirlpool over a storm drain: its arms go by, twice at every turn, and the drain gulps down what
  // each of them brings, with a throaty slurp now and then as air gets in.
  whirl(rand, take) {
    const { gulps, size, slurps } = nth(
      [
        { gulps: 5, size: 1, slurps: [1, 4] },
        { gulps: 6, size: 1.2, slurps: [2] },
      ],
      take,
    );
    // `WHIRLS.turn` in storm/whirls.ts, for two arms.
    const beat = 0.9;
    const seconds = gulps * beat;
    const n = buffer(seconds).length;
    const out = filter(filter(noise(n, rand), 'band', 210 * size, 0.8), 'low', 420, 0.6);
    for (let i = 0; i < n; i++)
      out[i]! *= 0.22 + 0.3 * (0.5 - 0.5 * Math.cos((2 * Math.PI * gulps * i) / n)) ** 2;
    const suck = filter(noise(16384, rand), 'band', 330 * size, 1.2);
    for (let k = 0; k < gulps; k++) {
      const time = (k + 0.38 + 0.12 * rand()) * beat;
      for (let i = 0; i < 9; i++)
        bubble(out, time + 0.42 * rand(), size * between(rand, 120, 330), 0.55 * rand() ** 1.5);
      if (!slurps.includes(k)) continue;
      // The water shuts over the hole: the last of the air goes up in pitch.
      puff(out, suck, time + 0.1, 0.14, 0.05, 0.5, rand);
      tone(out, time + 0.12, 0.26, [0, 130 * size, 0.7, 210 * size, 1, 300 * size], [0, 0, 0.5, 0.22, 0.85, 0.32, 1, 0], [1, 0.4, 0.15]); // prettier-ignore
    }
    return out;
  },
} satisfies Record<string, Build>;

/** One leg and the other: how long each takes, how hard it pushes, and how deep it sounds. */
const LEGS = [
  { pace: 1, push: 1, body: 470 },
  { pace: 1.12, push: 0.85, body: 430 },
  { pace: 0.92, push: 1.1, body: 520 },
  { pace: 1.05, push: 0.92, body: 450 },
] as const;
export const WADING_SHOTS = {
  // Whatever they wear, it is full of water. The shin pushes a small wave ahead, which closes again
  // behind the leg, and a few drops fall off the heel as it comes up.
  stepWade(rand, take) {
    const { pace, push, body } = nth(LEGS, take);
    const out = buffer(0.85);
    const water = filter(filter(noise(16384, rand), 'band', body, 0.6), 'low', 1300, 0.6);
    puff(out, water, 0.005, 0.1 * pace, 0.07, push, rand);
    puff(out, water, 0.22 * pace, 0.06, 0.09, 0.55 * push, rand);
    for (let i = 0; i < 9; i++) {
      const time = (0.08 + 0.4 * rand()) * pace;
      bubble(out, time, between(rand, 260, 800), 0.28 * push * rand());
    }
    for (let i = 0; i < 4; i++)
      bubble(out, (0.35 + 0.3 * rand()) * pace, between(rand, 900, 1700), 0.07 * rand());
    return filter(out, 'low', 1800, 0.55, false);
  },
} satisfies Record<string, Build>;
