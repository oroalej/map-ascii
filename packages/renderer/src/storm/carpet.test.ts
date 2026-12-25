import { expect, it } from 'vitest';
import { CARPET, type Shed, stepShed } from './carpet';

const wind = { from: 270, dir: [1, 0], strength: 1.5 } as const;
const after = (was: Shed | undefined, seconds: number, storm: boolean, lively = true) => {
  let shed = was;
  for (let t = 0; t < seconds; t += 0.5) shed = stepShed(shed, { storm, lively, wind, dt: 0.5 });
  return shed;
};

it('lays a carpet in two minutes of storm, which dries and is gone five minutes after', () => {
  const soon = after(undefined, 30, true)!;
  expect(soon[0]).toBeCloseTo(0.25);
  const full = after(soon, 120, true)!;
  expect(full).toEqual([1, 0, 1, 0]);
  const dry = after(full, CARPET.dries, false)!;
  expect(dry[1]).toBeCloseTo(1);
  expect(dry[0]).toBeGreaterThan(0.5);
  expect(after(full, 300, false)).toBeUndefined();
});

it('is nothing without a storm, or in another time', () => {
  expect(after(undefined, 60, false)).toBeUndefined();
  expect(after(after(undefined, 60, true), 1, true, false)).toBeUndefined();
});
