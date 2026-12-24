import {
  between,
  buffer,
  filter,
  mix,
  noise,
  nth,
  puff,
  SOUND_RATE,
  swell,
  type Build,
  type Rand,
} from '../dsp';
import type { WEATHER_LOOPS, WEATHER_SHOTS } from './weather';

/**
 * Drops on stretched cloth, `rate` a second: each a dull knock of the skin, whose note is its own, with
 * the least touch of the drop itself. A few large ones stand out, and all of it comes in squalls.
 */
function drumming(
  { seconds, rate, low, high, long }: Record<'seconds' | 'rate' | 'low' | 'high' | 'long', number>,
  rand: Rand,
) {
  const out = buffer(seconds);
  const n = out.length;
  const squall = swell(n, 5, rand);
  // A few shapes of drop, laid down again and again at other places.
  const drops = Array.from({ length: 24 }, () => {
    const pitch = low * (high / low) ** rand();
    const drop = buffer(long * 5);
    for (let i = 0; i < drop.length; i++) {
      const t = i / SOUND_RATE;
      drop[i] =
        Math.sin(2 * Math.PI * pitch * (1 + 0.25 * Math.exp(-t / 0.006)) * t) *
        Math.exp(-t / long) *
        Math.min(1, t / 0.0015);
    }
    return drop;
  });
  for (let k = 0; k < rate * seconds; k++) {
    const at = Math.floor(rand() * n);
    const loud = (0.12 + 0.88 * rand() ** 6) * (0.7 + 0.5 * squall[at]!);
    mix(out, drops[k % drops.length]!, loud, at);
  }
  return filter(filter(out, 'low', 2600), 'high', 110);
}

export const WEATHER_LOOP_BUILDS: Record<keyof typeof WEATHER_LOOPS, Build> = {
  umbrellaRain: (rand, take) =>
    drumming({ seconds: 5 + take, rate: 150, low: 420, high: 1250, long: 0.012 }, rand),
  tarpRain: (rand, take) =>
    drumming({ seconds: 5 + take, rate: 60, low: 130, high: 420, long: 0.032 }, rand),
};

export const WEATHER_SHOT_BUILDS: Record<keyof typeof WEATHER_SHOTS, Build> = {
  // It fills, snaps, and trembles until it hangs still.
  tarpFlap(rand, take) {
    const seconds = nth([0.9, 1.15, 0.75], take);
    const out = buffer(seconds);
    const cloth = filter(noise(16384, rand), 'band', nth([260, 210, 310], take), 0.9);
    const edge = filter(noise(8192, rand), 'band', 900, 0.8);
    puff(out, cloth, 0.03, 0.05, 0.07, 1.4, rand);
    puff(out, edge, 0.085, 0.002, 0.014, 0.5, rand);
    for (let time = 0.2; time < seconds - 0.2; time += between(rand, 0.06, 0.1))
      puff(out, cloth, time, 0.012, 0.03, 0.8 * (1 - time / seconds), rand);
    return out;
  },
};
