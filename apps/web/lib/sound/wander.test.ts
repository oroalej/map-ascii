// @vitest-environment node
import { expect, it } from 'vitest';
import { Wander } from './wander';

it('strays slowly, both ways, and never far', () => {
  const wander = new Wander(0.1, 6);
  expect(wander.step(5)).toBe(0);
  const values = Array.from({ length: 20_000 }, (_, i) => wander.step(5 + i / 4));
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const spread = Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
  expect(Math.abs(mean)).toBeLessThan(0.03);
  expect(spread).toBeGreaterThan(0.06);
  expect(spread).toBeLessThan(0.13);
  expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(0.2);
  // No step anyone would hear as one.
  const steps = values.slice(1).map((v, i) => Math.abs(v - values[i]!));
  expect(Math.max(...steps)).toBeLessThan(0.1);
});
