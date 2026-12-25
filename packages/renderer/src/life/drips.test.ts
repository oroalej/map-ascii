import { expect, it } from 'vitest';
import { DRIPS, dripping, drippingGlsl, dropsOf } from './drips';
import { scalarGlsl } from './testing/scalar-glsl';

const SHARES = Array.from({ length: 11 }, (_, i) => i / 10);

it('drips once the rain is over, less and less, until the crowns are dry', () => {
  expect(dripping(1, 0)).toBe(1);
  // Under the rain itself nobody would see it.
  expect(dripping(1, 0.5)).toBe(0);
  const drying = SHARES.map((wet) => dripping(wet, 0));
  expect(drying).toEqual([...drying].sort((a, b) => a - b));
  // Not to the last: the streets dry a while longer.
  expect(dripping(DRIPS.wet[0], 0)).toBe(0);
});

it('says the same in the shaders', () => {
  const twin = scalarGlsl(drippingGlsl);
  for (const wet of SHARES)
    for (const rain of SHARES)
      expect(twin.dripping!(wet, rain)).toBeCloseTo(dripping(wet, rain), 6);
});

it('has the more drops the closer it looks, whole sets of them', () => {
  const drops = [0.15, 0.6, 1.2, 2.4, 5].map(dropsOf);
  expect(drops).toEqual([...drops].sort((a, b) => b - a));
  for (const many of drops) expect(many % (1 + DRIPS.gust)).toBe(0);
  expect(drops[0]).toBe((1 + DRIPS.gust) * DRIPS.sets);
  expect(drops.at(-1)).toBeGreaterThan(0);
  expect(drops.at(-1)).toBeLessThan(0.3 * drops[0]!);
});
