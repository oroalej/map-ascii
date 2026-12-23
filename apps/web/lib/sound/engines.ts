import {
  at,
  buffer,
  type Build,
  type Curve,
  filter,
  noise,
  nth,
  type Rand,
  SOUND_RATE,
  STEP,
  swell,
} from './dsp';

/**
 * An engine as it is heard from down the street, behind houses and hedges: a hum, not a noise. What
 * makes a real one tiring (its hiss, its clatter, everything over about 700 Hz) stays there.
 */
interface Engine {
  seconds: number;
  /** Its hum, Hz, over the loop. It ends where it starts. */
  hum: number | Curve;
  /** Levels of the hum's harmonics: more of them make it gruffer. */
  harmonics: readonly number[];
  /** How much every other beat is weaker, 0-1: the putter of a small or tired engine. */
  putter?: number;
  /** The same for every fourth, which makes it lope. */
  lope?: number;
  /** Soft air under it: the road, the wake. */
  air?: number;
}

export function engine(rand: Rand, sound: Engine): Float32Array {
  const { seconds, hum, harmonics, putter = 0, lope = 0, air = 0.3 } = sound;
  const out = buffer(seconds);
  const n = out.length;
  // How many times it turns in a lap, made a multiple of four so that every beat meets itself.
  let laps = 0;
  for (let i = 0; i < n; i += STEP) laps += (at(hum, i / n) * Math.min(STEP, n - i)) / SOUND_RATE;
  const fit = (4 * Math.round(laps / 4)) / laps;
  // No driver holds a pedal still.
  const foot = swell(n, 5, rand);
  const load = swell(n, 7, rand);
  // Nor do two beats come out quite alike.
  const tremble = swell(n, 60, rand);
  const mean = foot.reduce((sum, v) => sum + v, 0) / n;
  const road = filter(filter(noise(n, rand), 'low', 420, 0.6), 'low', 420, 0.6);
  let turn = 0;
  let step = 0;
  for (let i = 0; i < n; i++) {
    if (i % STEP === 0) step = (at(hum, i / n) * fit * 2 * Math.PI) / SOUND_RATE;
    let v = 0;
    for (let h = 0; h < harmonics.length; h++) v += harmonics[h]! * Math.sin(turn * (h + 1) + h);
    v *= 1 + putter * Math.sin(turn / 2) + lope * Math.sin(turn / 4);
    out[i] = v * (0.6 + 0.5 * load[i]! + 0.3 * tremble[i]!) + air * road[i]!;
    // The wander adds up to nothing over a lap.
    turn += step * (1 + 0.03 * (foot[i]! - mean));
  }
  return filter(filter(out, 'low', 750, 0.6), 'high', 70, 0.6);
}

/** Vehicles and pump boats, each a few of its kind. */
export const ENGINE_LOOPS = {
  // A tricycle putters: one small cylinder, working hard. An old two-stroke hums higher, a newer
  // and heavier one lower and smoother.
  tricycle: (rand, take) =>
    engine(
      rand,
      nth<Engine>(
        [
          { seconds: 5, hum: 98, harmonics: [0.7, 1, 0.6, 0.4, 0.2, 0.1], putter: 0.45 },
          { seconds: 4.6, hum: 131, harmonics: [0.8, 1, 0.5, 0.2, 0.1], putter: 0.3, lope: 0.12 },
          { seconds: 5.4, hum: 82, harmonics: [0.6, 1, 0.7, 0.35, 0.2, 0.1], putter: 0.3 },
        ],
        take,
      ),
    ),

  // A motorcycle goes up through its gears and eases off. A scooter just hums along, and a big one
  // thumps.
  motorcycle: (rand, take) =>
    engine(
      rand,
      nth<Engine>(
        [
          {
            seconds: 6,
            hum: [0, 110, 0.35, 150, 0.4, 122, 0.75, 164, 1, 110],
            harmonics: [1, 0.8, 0.35, 0.15, 0.08],
            putter: 0.15,
          },
          {
            seconds: 5,
            hum: [0, 139, 0.5, 147, 1, 139],
            harmonics: [1, 0.5, 0.2, 0.08],
            air: 0.6,
          },
          {
            seconds: 5.6,
            hum: [0, 78, 0.6, 98, 1, 78],
            harmonics: [0.7, 1, 0.6, 0.3, 0.15],
            putter: 0.4,
          },
        ],
        take,
      ),
    ),

  // A car hardly hums at all: a breath of air with a low note in it. An older van has more of it.
  car: (rand, take) =>
    engine(
      rand,
      nth<Engine>(
        [
          { seconds: 6, hum: [0, 87, 0.5, 98, 1, 87], harmonics: [1, 0.4, 0.15], air: 2.5 },
          { seconds: 5.6, hum: 73, harmonics: [0.8, 1, 0.45, 0.2], air: 1.4, putter: 0.1 },
        ],
        take,
      ),
    ),

  // A jeepney: a slow diesel that lopes. An old one leans on a weak cylinder, a third pulls harder.
  diesel: (rand, take) =>
    engine(
      rand,
      nth<Engine>(
        [
          {
            seconds: 5,
            hum: 65,
            harmonics: [0.5, 1, 0.8, 0.5, 0.35, 0.2, 0.1],
            putter: 0.35,
            lope: 0.15,
          },
          {
            seconds: 5.6,
            hum: 55,
            harmonics: [0.4, 1, 0.9, 0.6, 0.4, 0.25, 0.15],
            putter: 0.3,
            lope: 0.4,
          },
          {
            seconds: 6,
            hum: [0, 73, 0.6, 92, 1, 73],
            harmonics: [0.6, 1, 0.7, 0.4, 0.2, 0.1],
            putter: 0.2,
          },
        ],
        take,
      ),
    ),

  // A coach pulls through a long gear, six even cylinders. An older one stays in it.
  bus: (rand, take) =>
    engine(
      rand,
      nth<Engine>(
        [
          {
            seconds: 6,
            hum: [0, 62, 0.82, 82, 1, 62],
            harmonics: [0.7, 1, 0.7, 0.4, 0.2, 0.1],
            air: 0.6,
          },
          {
            seconds: 5.4,
            hum: 58,
            harmonics: [0.5, 1, 0.8, 0.5, 0.3, 0.15],
            lope: 0.2,
            air: 0.5,
          },
        ],
        take,
      ),
    ),

  // A loaded truck: the lowest and slowest of them all.
  truck: (rand, take) =>
    engine(
      rand,
      nth<Engine>(
        [
          {
            seconds: 6,
            hum: [0, 49, 0.7, 55, 1, 49],
            harmonics: [0.4, 0.9, 1, 0.7, 0.45, 0.3, 0.15],
            putter: 0.2,
            air: 0.6,
          },
          {
            seconds: 5.2,
            hum: 62,
            harmonics: [0.5, 1, 0.8, 0.45, 0.25, 0.1],
            lope: 0.25,
            air: 0.6,
          },
        ],
        take,
      ),
    ),

  // A pump boat putt-putts over its own wash. A smaller one runs lighter and faster.
  motorboat: (rand, take) =>
    engine(
      rand,
      nth<Engine>(
        [
          {
            seconds: 5,
            hum: 73,
            harmonics: [0.6, 1, 0.7, 0.4, 0.2],
            putter: 0.2,
            lope: 0.6,
            air: 1,
          },
          { seconds: 4.6, hum: 98, harmonics: [0.8, 1, 0.5, 0.25], putter: 0.2, lope: 0.5, air: 1 },
        ],
        take,
      ),
    ),
} satisfies Record<string, Build>;
