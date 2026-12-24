import { expect, it } from 'vitest';
import { KITE_FORMS, kiteTail, stringMarks } from './kites';
import { artStamp } from './stamps';

const glyphs = (points: [number, number][]) => stringMarks(points).map(({ glyph }) => glyph);

const FORMS = Object.entries(KITE_FORMS);
const drawn = (form: keyof typeof KITE_FORMS, size: number, facing = 0) =>
  KITE_FORMS[form].sizes[size]![facing]!.map(([row]) => row);

it('has every kite smaller the further off it is, down to two characters in the hand', () => {
  for (const [name, { sizes }] of FORMS) {
    const areas = sizes.map(([art]) => {
      const { cols, rows } = artStamp(art!);
      // With the margin that keeps the ground clear of it.
      return cols * rows;
    });
    expect(areas, name).toEqual([...areas].sort((a, b) => b - a));
    expect(new Set(areas).size, name).toBe(4);
    expect([sizes[3]!.length, sizes[3]![0]!.length, sizes[3]![0]![0]![0].length]).toEqual([
      1, 1, 2,
    ]);
    // Its pattern has a color of its own at each size in the air.
    for (const arts of sizes.slice(0, 3))
      for (const art of arts) {
        const roles = art.map(([, row]) => row).join('');
        expect(new Set(roles.replaceAll(' ', '')), name).toEqual(new Set('pa'));
      }
  }
  expect(drawn('diamond', 2)).toEqual(['/^\\', '<+>', '\\v/']);
  expect(drawn('diamond', 3)).toEqual(['<>']);
});

it('tells the kinds apart at each size, and only a delta has a nose to turn', () => {
  for (const size of [0, 1, 2, 3])
    expect(new Set(FORMS.map(([, { sizes }]) => sizes[size]![0]!.join())).size).toBe(FORMS.length);
  for (const [name, { sizes }] of FORMS)
    expect(sizes.slice(0, 3).map((arts) => arts.length)).toEqual(Array(3).fill(name === 'delta' ? 3 : 1)); // prettier-ignore
  // Up, its nose is at the top and its wings are as wide to either side.
  for (const size of [0, 1, 2]) {
    const up = drawn('delta', size, 1);
    expect(up[0]!.indexOf('^')).toBe(up[0]!.length >> 1);
    expect(up.at(-1)!.trim()).toHaveLength(up[0]!.length);
  }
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
  [0, 1, 2].forEach((size) => {
    const tail = kiteTail(size, [3, 0], 0);
    expect(tail.map(({ glyph }) => glyph).join('')).toMatch(/^[~']+\.$/);
    expect(tail[0]!.col).toBeGreaterThan(drawn('diamond', size)[0]!.length / 2);
    tail.slice(1).forEach(({ col }, i) => expect(col - tail[i]!.col).toBeCloseTo(1));
  });
  const end = (time: number) => kiteTail(1, [0, -2], time).at(-1)!;
  expect(end(0).row).toBeLessThan(-5);
  const across = Array.from({ length: 12 }, (_, i) => end(i / 10).col);
  expect(Math.min(...across)).toBeLessThan(-0.7);
  expect(Math.max(...across)).toBeGreaterThan(0.7);
});

it('bends its tail after it as it goes round, to the side it turns to', () => {
  const still = kiteTail(0, [1, 0], 0),
    round = kiteTail(0, [1, 0], 0, 0.3);
  expect(round[0]).toEqual(still[0]);
  // Clockwise on the map: down, for one that trails to the right.
  round.slice(1).forEach(({ row }, i) => expect(row - still[i + 1]!.row).toBeGreaterThan(0));
  expect(round.at(-1)!.row).toBeGreaterThan(2);
  const other = kiteTail(0, [1, 0], 0, -0.3).map(({ row }, k) => row - still[k]!.row);
  expect(other.at(-1)).toBeLessThan(-2);
});
