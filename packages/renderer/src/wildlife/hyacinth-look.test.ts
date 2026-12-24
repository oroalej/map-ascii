import { expect, it } from 'vitest';
import { clumpArt, SHAPES, turnsOf, type Kind } from './hyacinth-look';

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
