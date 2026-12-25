import { expect, it } from 'vitest';
import { GLOOM, lampDayOf } from './lamp-day';

it("takes the lamps' daylight from the sun, and less of it under a dark sky", () => {
  for (const day of [0, 0.3, 1]) expect(lampDayOf(day, false)).toBe(day);
  // At noon in a storm every streetlight is past the light it comes on at (power/lamps.ts).
  expect(1 - lampDayOf(1, true)).toBeGreaterThan(0.64);
  // A shower alone never lights them by day; a storm's dark sky is never the lighter for one.
  expect(1 - lampDayOf(1, false, 1)).toBeLessThan(0.25);
  expect(lampDayOf(1, true, 1)).toBeCloseTo(1 - GLOOM.storm);
});
