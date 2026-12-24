import { expect, it } from 'vitest';
import { Role } from './stamps';
import { tarpDraw } from './tarps';

const ROOM = [[7, 5], [6, 4], [5, 3], [3, 2], [2, 1]] as const; // prettier-ignore
type Way = readonly [number, number];
const SOUTH: Way = [0, 1];
const draw = (size: number, open: number, to: Way = SOUTH, how = {}, folds?: true) =>
  tarpDraw({ open, ...(folds && { folds }) }, size, to, ROOM[size]!, 2, how);
/** Its rows as text, without the margin. */
function rows(...from: Parameters<typeof draw>) {
  const { cols, rows, cells } = draw(...from).draw();
  return Array.from({ length: rows }, (_, row) =>
    Array.from(
      { length: cols },
      (_, col) =>
      cells[(row * cols + col) * 2 + 1]! > Role.clear ? String.fromCharCode(cells[(row * cols + col) * 2]!) : ' ', // prettier-ignore
    ).join(''),
  );
}
const cloth = (all: string[]) => all.join('').replace(/[^#%=|-]/g, '').length;

it('is a sheet with a hem, a ridge and ropes, square to its street', () => {
  const all = rows(0, 1).filter((row) => /[#=-]/.test(row));
  expect(all[0]!.trim()).toBe('---------');
  expect(all.at(-1)!.trim()).toBe('---------');
  expect(all.some((row) => row.includes('|=======|'))).toBe(true);
  expect(rows(0, 1).join('')).toContain('/');
  // On a street that goes up the screen it is as deep as it was wide.
  expect(draw(0, 1, [1, 0]).draw().cols).toBeGreaterThan(draw(0, 1).draw().cols);
});

it('goes out from the street over its vendor, with the other side of the sheet at its front', () => {
  for (const size of [0, 1, 2, 3, 4]) {
    const drawn = [0.1, 0.4, 0.7, 1].map((open) => draw(size, open));
    expect(new Set(drawn.map(({ key }) => key)).size).toBe(4);
    const [small, some, most, all] = [0.1, 0.4, 0.7, 1].map((open) => cloth(rows(size, open)));
    expect(small).toBeGreaterThan(0);
    expect(some).toBeGreaterThanOrEqual(small!);
    expect(most).toBeGreaterThanOrEqual(some!);
    expect(all).toBeGreaterThan(small!);
    // It stays where it is on the way: only what is drawn in it grows.
    const stamps = drawn.map(({ draw }) => draw());
    expect(new Set(stamps.map(({ cols, rows }) => `${cols}x${rows}`)).size).toBe(1);
    const has = (at: number, role: number) =>
      stamps[at]!.cells.some((value, i) => i % 2 === 1 && value === role);
    expect([has(1, Role.accent), has(3, Role.accent)]).toEqual([true, false]);
  }
});

it('covers its stall and whoever stands behind it, whichever way the street goes', () => {
  for (const size of [0, 1, 2, 3])
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * 2 * Math.PI;
      const to = [Math.cos(angle), Math.sin(angle)] as const;
      const { off, draw: stamp } = draw(size, 1, to);
      const { cols, rows, cells } = stamp();
      const by = Math.min(ROOM[size]![0] / Math.abs(to[0]), (2 * ROOM[size]![1]) / Math.abs(to[1]));
      const at = (x: number, y: number) => {
        const [col, row] = [Math.round(x - off[0] + (cols - 1) / 2), Math.round((y - off[1]) / 2 + (rows - 1) / 2)]; // prettier-ignore
        return cells[(row * cols + col) * 2 + 1]! > Role.clear;
      };
      expect([at(0, 0), at(to[0] * by, to[1] * by)], `${size} ${i}`).toEqual([true, true]);
    }
});

it('ripples, drips in the rain, and flaps in a strong wind', () => {
  const looks = (how: object[], folds?: true) =>
    new Set(how.map((one) => rows(0, 1, SOUTH, one, folds).join('\n'))).size;
  expect(looks([0, 0.25, 0.5, 0.75].map((ripple) => ({ ripple })))).toBe(4);
  expect(looks([{}, { wind: 0.9 }, { gush: true }, { night: true }])).toBeGreaterThanOrEqual(3);
  const water = (open: number, folds?: true) =>
    [...draw(1, open, SOUTH, {}, folds).draw().cells].filter((v, i) => i % 2 && v === Role.crown).length; // prettier-ignore
  expect(water(1)).toBeGreaterThan(0);
  // What lies on it runs off as it is lifted, and then it is dry.
  expect(water(0.9, true)).toBeGreaterThan(water(1));
  expect(water(0.3, true)).toBe(0);
});
