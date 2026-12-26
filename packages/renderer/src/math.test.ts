import { expect, it } from 'vitest';
import {
  apart,
  between,
  clamp,
  dist,
  lerp,
  mod,
  smooth,
  smoothstep,
  turnFrom,
  easing,
} from './math';

it('keeps shares within 0 to 1, and other values within what is given', () => {
  expect([-2, 0.3, 7].map((value) => clamp(value))).toEqual([0, 0.3, 1]);
  expect(clamp(7, 2, 5)).toBe(5);
  expect([smooth(-1), smooth(0.5), smooth(2)]).toEqual([0, 0.5, 1]);
  expect([smoothstep(10, 20, 5), smoothstep(10, 20, 15), smoothstep(20, 10, 5)]).toEqual([
    0, 0.5, 1,
  ]);
});

it('goes part of the way between two numbers', () => {
  expect(lerp(10, 20, 0.25)).toBe(12.5);
  expect(between([10, 20], 0.25)).toBe(12.5);
});

it('never leaves a rest below 0', () => {
  expect([mod(7, 5), mod(-1, 5), mod(-5, 5)]).toEqual([2, 4, 0]);
});

it('measures how far places are apart, and turns the short way round', () => {
  expect(dist({ x: 1, y: 1 }, { x: 4, y: 5 })).toBe(5);
  expect(apart([1, 1], [4, 5])).toBe(5);
  expect(turnFrom(3, -3)).toBeCloseTo(2 * Math.PI - 6);
});

it('eases to a target from whatever moment it is first asked for', () => {
  for (const start of [-500, 0, 500]) {
    const eased = easing(2);
    expect(eased(1, start)).toBe(1);
    expect(eased(0, start + 2)).toBeCloseTo(Math.exp(-1), 5);
    expect(eased(0, start + 20)).toBe(0);
  }
});
