import { expect, it } from 'vitest';
import { KITE_FORMS, kiteArt, kiteTail, stringMarks } from './kites';
import { artStamp } from './stamps';

const glyphs = (points: [number, number][]) => stringMarks(points).map(({ glyph }) => glyph);

it('has a kite smaller the further off it is, down to two characters', () => {
  const sizes = KITE_FORMS.map((form) => {
    const { cols, rows } = artStamp(kiteArt(form));
    // With the margin that keeps the ground clear of it.
    return cols * rows;
  });
  expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  expect(new Set(sizes).size).toBe(sizes.length);
  expect(KITE_FORMS.at(-1)).toEqual(['<>']);
  // It is as wide to either side, and its spars have a color of their own.
  for (const form of KITE_FORMS) expect(new Set(form.map((row) => row.length)).size).toBe(1);
  expect(kiteArt(KITE_FORMS[2])).toEqual([['/^\\', 'ppp'], ['<+>', 'pap'], ['\\v/', 'ppp']]); // prettier-ignore
});

it('runs a string through every column or row between its ends, once', () => {
  const marks = stringMarks([
    [0.5, 0.5],
    [10.5, 3.5],
    [14.5, 14.5],
  ]);
  const cells = marks.map(({ col, row }) => `${col}/${row}`);
  expect(new Set(cells).size).toBe(cells.length);
  expect(cells[0]).toBe('0/0');
  expect(cells.at(-1)).toBe('14/14');
  marks.slice(1).forEach(({ col, row }, i) => {
    const before = marks[i]!;
    expect(Math.max(Math.abs(col - before.col), Math.abs(row - before.row))).toBe(1);
  });
  expect(stringMarks([[2.2, 2.2], [2.4, 2.3]])).toHaveLength(1); // prettier-ignore
});

it('leans with its string, and shows how high a level one is in its character', () => {
  expect(new Set(glyphs([[0, 0.5], [9, 0.5]]))).toEqual(new Set(['-'])); // prettier-ignore
  expect(new Set(glyphs([[0.5, 9], [0.5, 0]]))).toEqual(new Set(['|'])); // prettier-ignore
  expect(new Set(glyphs([[0.5, 0.5], [9.5, 9.5]]))).toEqual(new Set(['\\'])); // prettier-ignore
  expect(new Set(glyphs([[9.5, 0.5], [0.5, 9.5]]))).toEqual(new Set(['/'])); // prettier-ignore
  expect(glyphs([[0, 0], [8.9, 0.99]]).join('')).toMatch(/^'+-+\.+$/); // prettier-ignore
});

it('trails a tail downwind of the kite, clear of it, that wags', () => {
  KITE_FORMS.forEach((form, size) => {
    const tail = kiteTail(size, [3, 0], 0);
    expect(tail.map(({ glyph }) => glyph).join('')).toMatch(/^[~']+\.$/);
    expect(tail[0]!.col).toBeGreaterThan(form[0].length / 2);
    tail.slice(1).forEach(({ col }, i) => expect(col - tail[i]!.col).toBeCloseTo(1));
  });
  const end = (time: number) => kiteTail(1, [0, -2], time).at(-1)!;
  expect(end(0).row).toBeLessThan(-5);
  const across = Array.from({ length: 12 }, (_, i) => end(i / 10).col);
  expect(Math.min(...across)).toBeLessThan(-0.7);
  expect(Math.max(...across)).toBeGreaterThan(0.7);
});
