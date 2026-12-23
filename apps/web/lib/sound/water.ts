import {
  at,
  between,
  bubble,
  buffer,
  type Build,
  type Curve,
  filter,
  mix,
  noise,
  puff,
  SOUND_RATE,
  STEP,
  strike,
  swell,
  tone,
} from './dsp';

/** Gives `x` the loudness of a curve over its length. */
function shape(x: Float32Array, curve: Curve): Float32Array {
  const n = x.length;
  let level = at(curve, 0);
  let slope = 0;
  for (let i = 0; i < n; i++) {
    if (i % STEP === 0) slope = (at(curve, Math.min(1, (i + STEP) / n)) - level) / STEP;
    x[i]! *= level;
    level += slope;
  }
  return x;
}

/** Water by what holds it; a river bank is in loops.ts. */
export const WATER = {
  // A small clear stream: every gap between the stones swallows air in quick runs at its own pitch,
  // high because the bubbles are small, over the thin bright wash of the riffle.
  stream(rand) {
    const seconds = 6;
    const n = buffer(seconds).length;
    const out = filter(filter(noise(n, rand), 'high', 1000, 0.6), 'low', 4200, 0.6);
    const riffle = swell(n, 24, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.05 + 0.05 * riffle[i]!;
    const stones = 18;
    for (let s = 0; s < stones; s++) {
      const f = 620 * 2 ** ((2.7 * (s + rand())) / stones);
      const near = 0.12 + 0.88 * rand() ** 2;
      const flow = swell(256, 24, rand);
      const gulps = Math.floor(between(rand, 60, 200));
      for (let i = 0; i < gulps; i++) {
        const t = ((i + 0.7 * rand()) / gulps) % 1;
        const g = flow[Math.floor(t * 256)]! ** 3 * near * (0.15 + 0.85 * rand() ** 2);
        const size = between(rand, 0.86, 1.18);
        if (g > 0.01) bubble(out, t * seconds, f * size, g * (900 / f) ** 0.35);
      }
    }
    // Droplets and the smallest bubbles: gone too soon to hear their pitch rise.
    for (let i = 0; i < 2200; i++) {
      const f = 2200 * 2 ** (1.7 * rand());
      strike(out, seconds * rand(), f, 6 / f, 0.03 + 0.3 * rand() ** 5);
    }
    return out;
  },

  // Small surf on a beach, a big wave and a lesser one: each swells up out of a low rumble, falls
  // over along its length, runs up in foam, and drains back hissing through the sand.
  waves(rand) {
    const seconds = 10;
    const n = buffer(seconds).length;
    // The rest of the shore, breaking all the time.
    const out = filter(filter(noise(n, rand), 'low', 420, 0.5), 'high', 70, 0.6);
    const shore = swell(n, 5, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.1 + 0.12 * shore[i]!;
    const body = filter(noise(16384, rand), 'band', 520, 0.5);
    const spray = filter(noise(16384, rand), 'band', 1500, 0.5);
    for (const [start, length, size] of [
      [0, 5.4, 1],
      [5.1, 4.6, 0.55],
    ] as const) {
      const rumble: Curve = [0, 150, 0.22, 330, 0.29, 1500, 0.5, 700, 1, 350];
      const crash: Curve = [0, 0, 0.21, 0.4, 0.28, 0.9, 0.42, 0.34, 0.6, 0.12, 1, 0];
      const roar = filter(noise(Math.floor(length * SOUND_RATE), rand), 'low', rumble, 0.6, false);
      mix(out, shape(roar, crash), size, start * SOUND_RATE);
      const fizz: Curve = [0, 1400, 0.27, 1700, 0.45, 2500, 0.7, 3500, 1, 2800];
      const hiss: Curve = [0, 0, 0.21, 0.02, 0.3, 0.28, 0.42, 0.2, 0.54, 0.08, 0.7, 0.15, 1, 0];
      const foam = filter(noise(roar.length, rand), 'band', fizz, 0.6, false);
      const boil = swell(foam.length, 60, rand);
      for (let i = 0; i < foam.length; i++) foam[i]! *= 0.6 + 0.8 * boil[i]!;
      mix(out, shape(foam, hiss), size, start * SOUND_RATE);
      for (let i = 0; i < 16; i++) {
        const time = start + length * (0.24 + 0.13 * rand());
        const g = size * between(rand, 0.15, 0.6);
        const lump = i % 3 ? body : spray;
        puff(out, lump, time, between(rand, 0.02, 0.07), between(rand, 0.05, 0.14), g, rand);
      }
      // Foam popping and grains of shell dragged down the slope.
      for (let i = 0; i < 800; i++) {
        const t = 0.33 + 0.6 * rand();
        const g = size * at(hiss, t) * (0.2 + 4.5 * rand() ** 6);
        strike(out, start + t * length, between(rand, 1800, 7000), 0.0009, g);
      }
    }
    return out;
  },

  // A fishpond: the still water laps at the bank in ones and twos, and a fish breaks the surface
  // with a plop, a few drops and the ripples that follow.
  pond(rand) {
    const seconds = 6;
    const n = buffer(seconds).length;
    const out = filter(noise(n, rand), 'band', 340, 0.6);
    const calm = swell(n, 7, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.05 + 0.06 * calm[i]!;
    const slosh = filter(filter(noise(16384, rand), 'band', 400, 0.8), 'low', 1100, 0.6);
    const lap = (time: number, g: number) => {
      puff(out, slosh, time, between(rand, 0.06, 0.12), between(rand, 0.05, 0.1), 0.5 * g, rand);
      for (let i = 0; i < 7; i++) {
        const late = time + 0.05 + 0.25 * rand();
        bubble(out, late, 420 * 2 ** (1.4 * rand()), 0.3 * g * rand());
      }
    };
    for (let i = 0; i < 9; i++)
      lap(((i + 0.6 * rand()) / 9) * seconds, between(rand, 0.25, 1) * (i % 3 ? 0.6 : 1));
    const splash = filter(noise(8192, rand), 'band', 1300, 0.6);
    for (const [time, g, f] of [
      [2.3, 1, 330],
      [5.1, 0.4, 520],
    ] as const) {
      puff(out, splash, time, 0.003, 0.022, 0.3 * g, rand);
      // The hole it leaves closes over: the trapped air sings upward as the water squeezes it.
      const plop = [0, f, 0.35, f * 1.15, 1, f * 2.3];
      tone(out, time + 0.035, 0.11, plop, [0, 0, 0.08, 0.38 * g, 0.45, 0.2 * g, 1, 0], [1, 0.12]);
      for (let i = 0; i < 9; i++) {
        const late = time + 0.1 + 0.5 * rand() ** 1.5;
        bubble(out, late, between(rand, 800, 2400), 0.22 * g * rand());
      }
      for (let i = 0; i < 3; i++) lap(time + 0.55 + 0.42 * i, 0.9 * g * 0.7 ** i);
    }
    return out;
  },
} satisfies Record<string, Build>;
