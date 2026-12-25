import { expect, it } from 'vitest';
import { hillHeights, isHills, packHills, type Hills } from './hills';

const heights = [0, 0, 3, 9, 0, 2, 7, 30, 1, 2, 2, 12];
const hills: Hills = {
  bounds: [0, 0, 1, 1],
  cols: 4,
  rows: 3,
  unit: 5,
  steps: packHills(heights, 4),
};

it('has the heights again that it was given', () => {
  expect(isHills(hills)).toBe(true);
  expect([...hillHeights(hills)]).toEqual(heights.map((height) => height * 5));
});

it('refuses what is no such file, and a cliff that it has no character for', () => {
  expect(isHills({ ...hills, rows: 4 })).toBe(false);
  expect(isHills({ ...hills, steps: hills.steps.replace(/^./, 'é') })).toBe(false);
  expect(isHills({ ...hills, bounds: [1, 0, 0, 1] })).toBe(false);
  expect(isHills(null)).toBe(false);
  expect(() => packHills([0, 60], 2)).toThrow('hills');
});
