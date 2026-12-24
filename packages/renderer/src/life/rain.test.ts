import { expect, it } from 'vitest';
import { stepWetness, WETNESS, type Wetness } from './rain';

const after = (seconds: number, target: number, from: Wetness) => {
  let now = from;
  for (let t = 0; t < seconds; t += 0.1) now = stepWetness(now, target, 0.1);
  return now;
};

it('starts with a few drops, soaks the streets, and leaves them wet for a while', () => {
  const dry = { rain: 0, wet: 0 };
  expect(after(2, 1, dry).rain).toBeCloseTo(2 / WETNESS.start, 1);
  const soaked = after(WETNESS.start + WETNESS.soak, 1, dry);
  expect(soaked).toEqual({ rain: 1, wet: 1 });
  const stopped = after(WETNESS.stop + 1, 0, soaked);
  expect(stopped.rain).toBe(0);
  expect(stopped.wet).toBeGreaterThan(0.9);
  expect(after(WETNESS.dry + 1, 0, stopped).wet).toBe(0);
});

it('dries in the sun, and takes longer by night', () => {
  const dries = (daylight: number) =>
    1 - stepWetness({ rain: 0, wet: 1 }, 0, WETNESS.dry / 2, daylight).wet;
  expect(dries(1)).toBeCloseTo(0.5);
  expect(dries(0)).toBeCloseTo((0.5 * WETNESS.dry) / WETNESS.night);
  expect(dries(0.5)).toBeLessThan(dries(1));
  // Rain does not wait for the sun.
  const dry = { rain: 1, wet: 0 };
  expect(stepWetness(dry, 1, 1, 0)).toEqual(stepWetness(dry, 1, 1, 1));
});

it('opens in the rain on streets already wet, and dry without', () => {
  expect(stepWetness(undefined, 1, 0)).toEqual({ rain: 1, wet: 1 });
  expect(stepWetness(undefined, 0, 0)).toEqual({ rain: 0, wet: 0 });
});
