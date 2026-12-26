import { expect, it } from 'vitest';
import { lineFrom } from './course';
import { grouped } from './ponds';
import { around, insideOf, REACH, Sheet } from './sheet';

const SQUARE = [[0, 0], [20, 0], [20, 20], [0, 20]] as const; // prettier-ignore

it('knows how far every place is from an edge, up to its reach', () => {
  const sheet = new Sheet(around(SQUARE, 30), 0.5);
  sheet.ring(0, SQUARE);
  sheet.line(1, [[0, 10], [20, 10]], 4); // prettier-ignore
  sheet.oval(2, [10, 10, 8, 4, 0]);
  expect(sheet.at(0, [10, 5])).toBeCloseTo(5, 0);
  expect(sheet.at(0, [10, -5])).toBeCloseTo(-5, 0);
  expect(sheet.at(1, [10, 10])).toBeCloseTo(4, 0);
  expect(sheet.at(1, [10, 17])).toBeCloseTo(-3, 0);
  expect(sheet.at(2, [10, 13])).toBeGreaterThan(0);
  expect(sheet.at(2, [10, 15])).toBeLessThan(0);
  // Far from all of them, and off the sheet.
  expect(sheet.at(0, [-29, -29])).toBeCloseTo(-REACH);
  expect(sheet.at(3, [10, 10])).toBeCloseTo(-REACH);
  expect(sheet.at(0, [900, 900])).toBe(-REACH);
  expect(insideOf(SQUARE, 18, 10)).toBeCloseTo(2);
});

it('puts ponds that lie side by side on one sheet, and those far apart on two', () => {
  const at = (x: number) => SQUARE.map(([u, v]) => [u + x, v] as const);
  expect(grouped([at(0), at(500), at(30), at(60)]).map((all) => all.length)).toEqual([1, 3]);
});

it('starts a line farther along', () => {
  expect(lineFrom([[0, 0], [10, 0], [10, 10]], 14)).toEqual([[10, 4], [10, 10]]); // prettier-ignore
  expect(lineFrom([[0, 0], [10, 0]], 40)).toEqual([[10, 0]]); // prettier-ignore
});
