import { expect, it } from 'vitest';
import { marksAt } from '../touch/testing';
import type { Pen, Touch } from '../touch/touches';
import { clumpArt, drawClump, SHAPES, turnsOf, type Kind, type Washed } from './hyacinth-look';

/** The characters of one by where they are from its middle, and what each is. */
const cellsOf = (kind: Kind, shape: number, cols: number, turn: number, step = 0) => {
  const art = clumpArt({ kind, shape, cols, turn: turn % turnsOf(cols), step });
  const cells = new Map<string, string>();
  art.forEach(([glyphs, roles], row) =>
    [...glyphs].forEach((glyph, col) => {
      if (roles[col] !== ' ') cells.set(`${col - glyphs.length / 2},${row - art.length / 2}`, glyph + roles[col]!); // prettier-ignore
    }),
  );
  return cells;
};
/** The share of its characters that are not the same in both; `all`: or there in only one. */
const differs = (a: ReadonlyMap<string, string>, b: typeof a, all: boolean) =>
  [...new Set([...a.keys(), ...b.keys()])].filter((at) =>
    all ? a.get(at) !== b.get(at) : a.has(at) !== b.has(at),
  ).length / a.size;

it('turns and bobs a few leaves at a time, never all of it at once', () => {
  for (const [kind, cols] of [
    [1, 9],
    [2, 12],
    [2, 21],
    [2, 26],
  ] as const) {
    let [most, rim, turns] = [0, 0, 0];
    for (let shape = 0; shape < SHAPES; shape++)
      for (let turn = shape; turn < turnsOf(cols); turn += 47) {
        const [now, next] = [turn, turn + 1].map((at) => cellsOf(kind, shape, cols, at));
        most += differs(now!, next!, true);
        rim += differs(now!, next!, false);
        turns++;
        // As it bobs it keeps its outline.
        const bobbed = cellsOf(kind, shape, cols, turn, 1);
        expect([...bobbed.keys()]).toEqual([...now!.keys()]);
        expect(differs(now!, bobbed, true)).toBeLessThan(0.3);
      }
    expect(most / turns).toBeLessThan(0.36);
    expect(rim / turns).toBeLessThan(0.1);
  }
});

it('is dense leaves in one piece, with a flower or two at most on a small one', () => {
  // As long as each kind is from the closest to the farthest.
  for (const [kind, sizes] of [
    [0, [2, 3, 4, 5, 6, 8, 10]],
    [1, [3, 4, 5, 7, 9, 12, 14]],
    [2, [3, 4, 6, 8, 12, 16, 21, 26]],
  ] as const)
    for (let shape = 0; shape < SHAPES; shape++)
      for (const cols of sizes) {
        const cells = cellsOf(kind, shape, cols, 3);
        const all = [...cells.values()].map(([glyph]) => glyph);
        const leaves = all.filter((glyph) => '&%*'.includes(glyph!)).length;
        expect(leaves / all.length).toBeGreaterThanOrEqual(cols > 5 ? 0.5 : 0.4);
        expect(all.filter((glyph) => glyph === '*').length).toBeLessThanOrEqual(cols / 3);
        // Whatever is thin hangs on a leaf.
        const alone = [...cells.keys()].filter((at) => {
          const [x, y] = at.split(',').map(Number) as [number, number];
          return ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => cells.has(`${x + dx!},${y + dy!}`)); // prettier-ignore
        });
        expect(alone).toEqual([]);
      }
});

it('draws a branch the way it lies and foam along the river, with characters of their own', () => {
  const drawn = (washed: Washed, way: number, flow = { x: 1, y: 0 }, size = 4) => {
    const marks: { glyph: string; col: number; row: number }[] = [];
    const mark = (glyph: string, col: number, row: number) => marks.push({ glyph, col, row });
    const pen = { wide: 0.7, tall: 1.2, mark } as unknown as Pen;
    const spot = { x: 0, y: 0, seed: 5, kind: 1 as const, size, grown: 1, torn: undefined };
    drawClump(pen, { ...spot, flow, way, washed } as Parameters<typeof drawClump>[1], 0);
    return marks;
  };
  const glyphs = (...of: Parameters<typeof drawn>) => new Set(drawn(...of).map((m) => m.glyph));
  expect(glyphs('branch', 0)).toContain('=');
  expect(glyphs('branch', Math.PI / 2)).toContain('|');
  expect(glyphs('foam', 1)).toContain('~');
  // A long straight row of `=` would be a roof: it stays short, and ends thin.
  const long = drawn('branch', 0, undefined, 7.5).filter(({ row }) => row === 0);
  expect(long.map(({ glyph }) => glyph).join('')).toBe('-====-');
  // Foam lies along the river whichever way it has turned.
  const rows = (of: readonly { row: number }[]) => new Set(of.map(({ row }) => row)).size;
  expect(rows(drawn('foam', 1))).toBe(1);
  expect(rows(drawn('foam', 0, { x: 0, y: 1 }))).toBeGreaterThan(3);
});

it('opens more flowers the farther the bloom is, on its leaves only and always the same ones', () => {
  const clump = { x: 0, y: 0, seed: 77, kind: 2, size: 6, grown: 1, way: 0, bobs: 0, flow: { x: 1, y: 0 }, course: { speed: 0 }, vx: 0, vy: 0 }; // prettier-ignore
  const flowers = (bloom: number) => {
    const draw = (pen: Pen) =>
      drawClump(pen, clump as unknown as Parameters<typeof drawClump>[1], 0, bloom);
    const marks = marksAt([{ at: [0, 0], seconds: 1, draw } as unknown as Touch], 0, { wide: 0.3, tall: 0.5 }); // prettier-ignore
    return marks.flatMap(({ glyph, across, down }) => (glyph === '*' ? [`${across},${down}`] : []));
  };
  const [none, some, full] = [flowers(0), flowers(0.5), flowers(1)];
  expect(some!.length).toBeGreaterThan(none!.length);
  expect(full!.length).toBeGreaterThan(1.5 * some!.length);
  for (const at of some!) expect(full).toContain(at);
});
