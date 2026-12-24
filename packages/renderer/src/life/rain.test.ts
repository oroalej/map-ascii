import { expect, it } from 'vitest';
import { feltRain, soaksTo, stepWetness, WETNESS, type Wetness } from './rain';
import { RAINS } from './showers';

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

it('opens in the rain on streets already wet, and dry without', () => {
  expect(stepWetness(undefined, 1, 0)).toEqual({ rain: 1, wet: 1 });
  expect(stepWetness(undefined, 0, 0)).toEqual({ rain: 0, wet: 0 });
});

it('leaves the streets the wetter the harder it rains, and takes its time with little too', () => {
  const dry = { rain: 0, wet: 0 };
  const [drizzle, sunshower, steady, downpour] = Object.values(RAINS).map(({ rain }) => rain[1]);
  const wet = [drizzle, sunshower, steady, downpour].map((rain) => after(600, rain!, dry).wet);
  expect(wet).toEqual([...wet].sort());
  // Too little for a puddle or a wheel's spray in a drizzle, and all of it in a downpour.
  expect(wet[0]).toBeLessThan(0.35);
  expect(wet[3]).toBe(1);
  expect(after(WETNESS.start / 2, drizzle!, dry).rain).toBeCloseTo(drizzle! / 2, 1);
  // What a downpour left dries while it only drizzles, down to what that leaves.
  expect(after(600, drizzle!, { rain: 1, wet: 1 }).wet).toBeCloseTo(soaksTo(drizzle!));
});

it('is felt in steps, so that thresholds say what they mean', () => {
  const felt = Object.values(RAINS).map(({ rain }) => rain.map(feltRain));
  expect(felt).toEqual([[0.3, 0.3], [0.3, 0.3], [0.6, 0.6], [1, 1]]); // prettier-ignore
  expect(feltRain(0.05)).toBe(0);
});
