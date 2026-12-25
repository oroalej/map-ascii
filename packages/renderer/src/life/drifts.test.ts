import { expect, it } from 'vitest';
import type { ClimateConfig } from '@atlas/shared';
import city from '../../../content/cities/naga/city.json';
import { DRIFTS, driftGlsl, driftLee, driftSeason, driftThins, driftUnder } from './drifts';
import { yearAt } from './year';

const climate = city.climate as unknown as ClimateConfig;
/** The city's year in the middle of a month, 1-12. */
const month = (of: number) => yearAt(climate, 2026, Math.round((of - 0.5) * 30.4));

it('piles leaves up in the months in which the grass dries, and in no others', () => {
  const dry = Array.from({ length: 12 }, (_, i) => driftSeason(month(i + 1)));
  // February to May; the rains that begin in June leave few of them.
  expect(dry.slice(1, 5).every((share) => share > 0.95)).toBe(true);
  expect(dry[5]).toBeLessThan(0.8);
  expect(dry.slice(7, 11).every((share) => share < DRIFTS.least)).toBe(true);
  expect(driftSeason({ dry: 0, river: 0, kinds: [] })).toBe(0);
  expect(driftSeason({ dry: 1, river: 0, kinds: [] })).toBe(1);
});

it('has as many of them under a tree as that has shed, and none under one in full leaf', () => {
  expect(driftUnder(1, 1)).toBe(0);
  expect(driftUnder(0, 0.2)).toBe(0);
  expect(driftUnder(1, 0.8)).toBeCloseTo(0.2 / DRIFTS.bare);
  // Half bare is as many as there can be.
  expect([0.5, 0].map((leaves) => driftUnder(1, leaves))).toEqual([1, 1]);
  expect(driftUnder(0.5, 0)).toBe(0.5);
  // Under a tree that lets its fluff go, most of them are long gone.
  expect(driftUnder(1, 0, true)).toBe(DRIFTS.fluff);
});

it('thins them out with the way from the tree, and piles them at the curb the wind blows against', () => {
  const past = [-3, 0, 0.3, 0.5, 0.8, 1, 2].map((share) => driftThins(share * DRIFTS.spill));
  expect(past.slice(0, 3)).toEqual([1, 1, 1]);
  expect(past.slice(-2)).toEqual([0, 0]);
  expect([...past].sort((a, b) => b - a)).toEqual(past);
  const [away, along, against] = [-1, 0, 1].map(driftLee) as [number, number, number];
  expect([away, against]).toEqual([DRIFTS.upwind, 1]);
  expect(along).toBeGreaterThan(away);
  expect(along).toBeLessThan(0.6);
  // The shaders have the same numbers.
  for (const part of [...DRIFTS.thins, DRIFTS.upwind]) expect(driftGlsl).toContain(part.toFixed(2));
  expect(driftGlsl).toContain(`past / ${DRIFTS.spill.toFixed(1)}`);
});
