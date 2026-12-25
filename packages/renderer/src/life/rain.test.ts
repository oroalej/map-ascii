import { expect, it } from 'vitest';
import { feltRain, soaksTo, stepWetness, WETNESS, type Wetness } from './rain';
import { rainFall } from './shelter';
import { RAINS } from './showers';

const at = (rain: number, wet: number, under = wet): Wetness => ({ rain, wet, under, fall: rainFall(null) }); // prettier-ignore

const after = (seconds: number, target: number, from: Wetness) => {
  let now = from;
  for (let t = 0; t < seconds; t += 0.1) now = stepWetness(now, target, 0.1);
  return now;
};

it('starts with a few drops, soaks the streets, and leaves them wet for a while', () => {
  const dry = at(0, 0);
  expect(after(2, 1, dry).rain).toBeCloseTo(2 / WETNESS.start, 1);
  const soaked = after(WETNESS.start + WETNESS.soak, 1, dry);
  expect(soaked).toMatchObject({ rain: 1, wet: 1 });
  const stopped = after(WETNESS.stop + 1, 0, soaked);
  expect(stopped.rain).toBe(0);
  expect(stopped.wet).toBeGreaterThan(0.9);
  expect(after(WETNESS.dry + 1, 0, stopped).wet).toBe(0);
});

it('dries in the sun, and takes longer by night', () => {
  const dries = (daylight: number) => 1 - stepWetness(at(0, 1), 0, WETNESS.dry / 2, daylight).wet;
  expect(dries(1)).toBeCloseTo(0.5);
  expect(dries(0)).toBeCloseTo((0.5 * WETNESS.dry) / WETNESS.night);
  expect(dries(0.5)).toBeLessThan(dries(1));
  // Rain does not wait for the sun.
  const dry = at(1, 0);
  expect(stepWetness(dry, 1, 1, 0)).toEqual(stepWetness(dry, 1, 1, 1));
});

it('opens in the rain on streets already wet, and dry without', () => {
  expect(stepWetness(undefined, 1, 0)).toEqual(at(1, 1));
  expect(stepWetness(undefined, 0, 0)).toEqual(at(0, 0));
});

it('comes through the trees and under the roofs long after the streets are soaked', () => {
  const soaked = after(WETNESS.start + WETNESS.soak, 1, at(0, 0));
  expect(soaked.wet).toBe(1);
  expect(soaked.under).toBeLessThan(0.35);
  expect(after(WETNESS.start + WETNESS.under, 1, at(0, 0)).under).toBe(1);
  // What a short shower has left dry stays so until all of it is.
  const stopped = after(WETNESS.stop, 0, soaked);
  const later = after(WETNESS.dry / 2, 0, stopped);
  expect(later.under).toBeCloseTo(stopped.under);
  expect(after(WETNESS.dry, 0, later)).toMatchObject({ wet: 0, under: 0 });
  // Once all of it was wet, no patch comes back as the streets dry.
  expect(after(WETNESS.dry / 2, 0, at(0, 1))).toMatchObject({ under: 1 });
});

it('keeps the ground dry where the wind had it when the rain began', () => {
  const wind = { from: 270, dir: [1, 0] as [number, number], strength: 1 };
  const turned = { from: 0, dir: [0, 1] as [number, number], strength: 1 };
  const begun = stepWetness(at(0, 0), 1, 2, 1, wind);
  expect(begun.fall).toEqual(rainFall(wind));
  expect(stepWetness(begun, 1, 2, 1, turned).fall).toEqual(rainFall(wind));
  expect(stepWetness(at(0, 0), 0, 2, 1, turned).fall).toEqual(rainFall(turned));
  // Under a visitor's cloud, on dry streets, nothing says how it blows now.
  expect(stepWetness({ ...at(0, 0), fall: begun.fall }, 0, 2).fall).toEqual(begun.fall);
});

it('leaves the streets the wetter the harder it rains, and takes its time with little too', () => {
  const dry = at(0, 0);
  const [drizzle, sunshower, steady, downpour] = Object.values(RAINS).map(({ rain }) => rain[1]);
  const wet = [drizzle, sunshower, steady, downpour].map((rain) => after(600, rain!, dry).wet);
  expect(wet).toEqual([...wet].sort());
  // Too little for a puddle or a wheel's spray in a drizzle, and all of it in a downpour.
  expect(wet[0]).toBeLessThan(0.35);
  expect(wet[3]).toBe(1);
  expect(after(WETNESS.start / 2, drizzle!, dry).rain).toBeCloseTo(drizzle! / 2, 1);
  // What a downpour left dries while it only drizzles, down to what that leaves.
  expect(after(600, drizzle!, at(1, 1)).wet).toBeCloseTo(soaksTo(drizzle!));
});

it('is felt in steps, so that thresholds say what they mean', () => {
  const felt = Object.values(RAINS).map(({ rain }) => rain.map(feltRain));
  expect(felt).toEqual([[0.3, 0.3], [0.3, 0.3], [0.6, 0.6], [1, 1]]); // prettier-ignore
  expect(feltRain(0.05)).toBe(0);
});
