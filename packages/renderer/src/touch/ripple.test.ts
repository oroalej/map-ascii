import { expect, it } from 'vitest';
import { letter } from '../shaders/drawings';
import { ripple } from './ripple';
import { marksAt, type Mark } from './testing';

/** Ground meters in a character of `marksAt`. */
const [WIDE, TALL] = [0.7, 1.26];
const CLICK = [123.19, 13.62] as const;
const street = { slope: 10, half: 3.5, aside: 0 };
const middle = (marks: readonly Mark[]) => ({
  across: marks.reduce((sum, mark) => sum + mark.across, 0) / marks.length,
  down: marks.reduce((sum, mark) => sum + mark.down, 0) / marks.length,
});

it('opens rings that the water carries off, the farther the steeper its street', () => {
  const east = ripple(CLICK, { ...street, way: [1, 0] });
  const at = (age: number, touch = east) => middle(marksAt([touch], age));
  expect(at(0.5).across).toBeGreaterThan(0);
  expect(at(1.5).across).toBeGreaterThan(at(0.7).across + 1);
  expect(Math.abs(at(1.5).down)).toBeLessThan(0.5);
  const steep = ripple(CLICK, { ...street, slope: 80, way: [1, 0] });
  expect(at(1.5, steep).across).toBeGreaterThan(at(1.5).across + 1);
  const south = ripple(CLICK, { ...street, way: [0, 1] });
  expect(at(1.5, south).down).toBeGreaterThan(1);
  expect(Math.abs(at(1.5, south).across)).toBeLessThan(0.5);
});

it('stays in its street, on the ground, in characters the map can print, and is over in its time', () => {
  // Two meters right of the middle of a street that runs east.
  const touch = ripple(CLICK, { ...street, half: 2.5, aside: 2, way: [1, 0] });
  expect(touch.layer).toBe('ground');
  const ages = Array.from({ length: 24 }, (_, i) => 0.4 + i * 0.1);
  const marks = ages.flatMap((age) => marksAt([touch], age));
  expect(Math.max(...marks.map(({ down }) => down * TALL))).toBeLessThanOrEqual(0.5 + TALL / 2);
  expect(Math.min(...marks.map(({ down }) => down * TALL))).toBeLessThan(-WIDE);
  for (const glyph of new Set(marks.map(({ glyph }) => glyph)))
    expect(() => letter(glyph)).not.toThrow();
  expect(marksAt([{ ...touch, seconds: 99 }], touch.seconds)).toEqual([]);
});
