import { expect, it } from 'vitest';
import { LOT, lotHeight, mowsAt, mowsFor, sinceCut } from './empty-lots';

it('cuts each lot in a round of its own, and never twice within a season', () => {
  for (const seed of [0, 77, 4096, 65535]) {
    const cuts = Array.from({ length: 900 }, (_, day) => 20_000 + day).filter((day) => !sinceCut(seed, day)); // prettier-ignore
    const [least, more] = LOT.every;
    const gaps = cuts.slice(1).map((day, i) => day - cuts[i]!);
    expect(new Set(gaps).size).toBe(1);
    expect(gaps[0]).toBeGreaterThanOrEqual(least);
    expect(gaps[0]).toBeLessThan(least + more);
  }
  expect(sinceCut(9, 20_001)).not.toBe(sinceCut(5000, 20_001));
  // Before 1970, too.
  expect(sinceCut(9, -400)).toBeGreaterThanOrEqual(0);
});

it('has all of it come up after a cut, higher in the rains', () => {
  expect(lotHeight(0, 1)).toBe(0);
  const wet = [5, 15, 30, LOT.grows].map((days) => lotHeight(days, 1));
  expect(wet).toEqual([...wet].sort((a, b) => a - b));
  expect(wet.at(-1)).toBe(1);
  expect(lotHeight(200, 1)).toBe(1);
  expect(lotHeight(200, 0)).toBeCloseTo(LOT.least);
});

it('walks up one lane and down the next, without a leap', () => {
  const [deep, half] = [15, 6];
  const far = mowsFor(deep, half);
  expect(far / deep).toBe(Math.round((2 * half) / LOT.lane));
  const steps = 3000;
  let was = mowsAt(0, deep, half);
  expect(was.y).toBeLessThan(-half + LOT.lane);
  for (let i = 1; i <= steps; i++) {
    const now = mowsAt(i / steps, deep, half);
    // From one lane to the next he is there at once: it is a step to the side.
    expect(Math.hypot(now.x - was.x, now.y - was.y)).toBeLessThan(LOT.lane + 0.2);
    was = now;
  }
  expect(was.y).toBeGreaterThan(half - LOT.lane);
});
