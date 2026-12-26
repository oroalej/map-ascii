// @vitest-environment node
import { expect, it } from 'vitest';
import { blur, tail } from './space';

it('blurs what is far, less over open fields, and nothing that is right here', () => {
  expect(blur()).toBe(0);
  expect(blur(1)).toBe(0);
  expect(blur(0.5)).toBeGreaterThan(blur(0.8));
  expect(blur(0.5, 1)).toBeLessThan(blur(0.5));
  expect(blur(0, 0)).toBeLessThan(1);
});

it('has a tail as loud as what goes in, that is gone before the next sound', () => {
  const RATE = 8000;
  const out = tail(RATE);
  const power = (from: number, to: number) =>
    out.slice(from * RATE, to * RATE).reduce((sum, v) => sum + v ** 2, 0);
  expect(power(0, 2)).toBeCloseTo(1);
  // It comes up at once but not as a click, and is mostly over in a third of a second.
  expect(Math.abs(out[0]!)).toBeLessThan(0.001);
  expect(power(0, 0.35)).toBeGreaterThan(0.9);
  expect(power(0.9, 2)).toBeLessThan(0.001);
});
