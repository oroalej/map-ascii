import { expect, it } from 'vitest';
import { mossiness, SHADE, shadedWet } from './moss';

it('keeps the shade wet longest, and dries it with all else at the end', () => {
  expect(shadedWet(0, 1)).toBe(0);
  expect(shadedWet(1, 1)).toBe(1);
  for (const wet of [0.9, 0.5, 0.2]) {
    expect(shadedWet(wet, 0)).toBeCloseTo(wet);
    expect(shadedWet(wet, 0.5)).toBeGreaterThan(wet);
    expect(shadedWet(wet, 1)).toBeGreaterThan(shadedWet(wet, 0.5));
  }
  expect(shadedWet(SHADE.last / 10, 1)).toBeLessThan(0.05);
  // Never wetter as it dries.
  const drying = Array.from({ length: 101 }, (_, i) => shadedWet(1 - i / 100, 1));
  expect(drying.every((wet, i) => !i || wet <= drying[i - 1]!)).toBe(true);
});

it('has moss through the rainy months, close up, in a city that says when', () => {
  expect(mossiness({ overgrown: 1 }, 0.4)).toBe(1);
  expect(mossiness({ overgrown: 0.5 }, 0.4)).toBeGreaterThan(0);
  expect(mossiness({ overgrown: 0 }, 0.4)).toBe(0);
  expect(mossiness({ overgrown: 1 }, 9)).toBe(0);
  expect(mossiness({}, 0.4)).toBe(0);
  expect(mossiness(undefined, 0.4)).toBe(0);
});
