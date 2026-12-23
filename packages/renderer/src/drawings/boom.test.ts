import { expect, it } from 'vitest';
import { arcMarks, armMarks, BASKETS } from './boom';
import { artStamp } from './stamps';

const places = (marks: readonly { col: number; row: number }[]) =>
  marks.map(({ col, row }) => `${col}/${row}`);

it('reaches from its turntable to the line without a gap, wherever that is', () => {
  for (const to of [
    [9, 0],
    [-7, 5],
    [2, -6],
    [0, 4],
  ] as const) {
    const marks = armMarks(to, 3);
    expect(places(marks)[0]).toBe('0/0');
    expect(places(marks).at(-1)).toBe(to.join('/'));
    marks.slice(1).forEach(({ col, row }, i) => {
      const before = marks[i]!;
      expect(Math.max(Math.abs(col - before.col), Math.abs(row - before.row))).toBe(1);
    });
    expect(marks[0]!.joint).toBe(true);
  }
  expect(armMarks([6, 0], 3).map(({ glyph }) => glyph).join('')).toBe('O==O==='); // prettier-ignore
});

it('is twice as thick up close, unless it lies level', () => {
  const upright = (size: number) => armMarks([0, 8], size).length;
  expect(upright(1)).toBeGreaterThan(upright(2) * 1.5);
  expect(armMarks([8, 0], 1)).toHaveLength(9);
});

it('has a basket for every size of the characters, smaller the further off it is', () => {
  const sizes = BASKETS.map((art) => art[0]![0].length * art.length);
  expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  for (const art of BASKETS) expect(() => artStamp(art)).not.toThrow();
});

it('sparks now and then, off the basket and never over who is in it', () => {
  const times = Array.from({ length: 400 }, (_, i) => i / 20);
  for (const basket of BASKETS) {
    const seen = times.map((time) => arcMarks(time, 7, basket));
    const burning = seen.filter((marks) => marks.length).length / times.length;
    expect(burning).toBeGreaterThan(0.2);
    expect(burning).toBeLessThan(0.7);
    const [wide, tall] = [basket[0]![0].length, basket.length];
    for (const { col, row } of seen.flat())
      expect(Math.abs(col) > wide / 2 || Math.abs(row) > tall / 2).toBe(true);
  }
  expect(arcMarks(3.1, 7, BASKETS[2]!)).toEqual(arcMarks(3.1, 7, BASKETS[2]!));
});
