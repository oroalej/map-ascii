import { expect, it } from 'vitest';
import { steamGlsl, steamNow, steamOff } from './steam';
import { scalarGlsl } from './testing/scalar-glsl';

const steam = (over: Partial<Parameters<typeof steamNow>[0]> = {}) =>
  steamNow({ ...{ altitude: 45, daylight: 1, cloudCover: 0, rain: 0, size: 0.4 }, ...over });

it('rises once the rain is over and the sun is out', () => {
  expect(steam()).toBe(1);
  expect(steam({ rain: 1 })).toBe(0);
  expect(steam({ cloudCover: 1 })).toBe(0);
  expect(steam({ altitude: 5 })).toBe(0);
  expect(steam({ altitude: 20 })).toBeLessThan(1);
  expect(steam({ altitude: -20, daylight: 0 })).toBe(0);
});

it('is not there from far up, where it would be specks', () => {
  expect(steam({ size: 3 })).toBe(0);
});

it('is thickest as a street dries, and gone when it has, or while it still rains there', () => {
  expect(steamOff(0.5, 0)).toBe(1);
  expect(steamOff(1, 0)).toBeLessThan(steamOff(0.6, 0));
  expect(steamOff(0.1, 0)).toBeLessThan(steamOff(0.4, 0));
  expect(steamOff(0, 0)).toBe(0);
  // Under a visitor's little cloud, in full sun.
  expect(steamOff(1, 1)).toBe(0);
  const shader = scalarGlsl(steamGlsl);
  for (const wet of [0, 0.1, 0.3, 0.7, 0.85, 1])
    for (const rains of [0, 0.1, 0.5])
      expect(shader.steamOff!(wet, rains)).toBeCloseTo(steamOff(wet, rains));
});
