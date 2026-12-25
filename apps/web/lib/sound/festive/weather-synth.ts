import { buffer, filter, mix, SOUND_RATE, swell, type Build, type Rand } from '../dsp';
import type { WEATHER_LOOPS } from './weather';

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
};
