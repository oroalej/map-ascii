import { describe, expect, it } from 'vitest';
import type { RescueLook } from '../life/rescue-boat';
import { VEHICLES } from '../life/vehicles';
import { aboardMarks, hullOf, hullStamp, isSmall, RESCUE_COLORS, smallMarks } from './rescue-boat';
import { Role } from './stamps';

const WAYS = Array.from({ length: 32 }, (_, i) => (i / 32) * 2 * Math.PI);
const cell = (wide: number) => [wide, wide * 1.64] as const;
const full: RescueLook = {
  seats: [{ shirt: 1, canopy: 2 }, { shirt: 3 }, { shirt: 1, canopy: 2 }, { shirt: 4 }],
  rains: true,
};
const view = { time: 0, own: 0, goes: true, dark: false, paintOf: (n: number) => n };
const text = (look: RescueLook, more: Partial<typeof view> = {}, angle = 0) =>
  aboardMarks(look, { ...view, ...more, angle, cell: cell(0.5) })
    .map(({ glyph }) => glyph)
    .join('');

describe('the hull', () => {
  it('is closed all round and dark inside, whichever way it heads', () => {
    for (const angle of WAYS)
      for (const wide of [0.3, 0.5, 0.75]) {
        const { cols, rows, cells } = hullStamp(angle, cell(wide));
        const at = (col: number, row: number) => cells[(row * cols + col) * 2 + 1]!;
        // Its middle is inside, and no water finds a way in there.
        const inside = new Set<number>([((rows >> 1) * cols + (cols >> 1)) | 0]);
        for (const place of inside) {
          const [col, row] = [place % cols, Math.floor(place / cols)];
          expect(at(col, row)).toBe(Role.clear);
          expect(Math.min(col, row, cols - 1 - col, rows - 1 - row)).toBeGreaterThan(0);
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const)
            // prettier-ignore
            if (at(col + dx, row + dy) < Role.paint) inside.add(place + dy * cols + dx);
        }
        expect(inside.size).toBeGreaterThan(4);
      }
  });

  it('has its tip where it heads, and is orange and white', () => {
    const { cols, cells } = hullStamp(0, cell(0.5));
    const glyphs = String.fromCharCode(...cells.filter((_, i) => !(i % 2)));
    expect(glyphs.match(/[<>^v]/g)).toEqual(['>']);
    expect(glyphs.indexOf('>') % cols).toBe(cols - 2);
    const roles = cells.filter((_, i) => i % 2);
    const count = (role: Role) => roles.filter((one) => one === role).length;
    expect(count(Role.paint)).toBeGreaterThan(count(Role.accent));
    expect(count(Role.accent)).toBeGreaterThan(5);
  });

  it('is never smaller than it is, nor much larger than the characters need', () => {
    for (const angle of WAYS) {
      const close = hullOf(angle, cell(0.1));
      expect(close.length).toBeCloseTo(VEHICLES.rescueboat.length, 5);
      expect(close.width).toBeCloseTo(VEHICLES.rescueboat.width, 5);
      const { length, width, seats } = hullOf(angle, cell(0.72));
      expect(length).toBeLessThan(10.2);
      expect(width).toBeLessThan(4);
      expect(seats).toEqual([...seats].sort((a, b) => b - a));
      expect(Math.max(...seats.map(Math.abs))).toBeLessThan(length / 2);
    }
  });
});

describe('who is in it', () => {
  it('is one with a hard hat at either end, and whoever they have fetched', () => {
    expect(text(full).match(/@/g)).toHaveLength(2);
    expect(text(full).match(/o/g)).toHaveLength(2);
    expect(text(full).match(/\{[*+]\}/g)).toHaveLength(2);
    expect(text({ seats: [] })).not.toMatch(/[o{]/);
    // They have their umbrellas up only while it rains.
    const dry = text({ seats: full.seats });
    expect(dry).not.toContain('{');
    expect(dry.match(/o/g)).toHaveLength(4);
  });

  it("is nowhere in the others' way", () => {
    for (const angle of WAYS)
      for (const wide of [0.35, 0.55, 0.75]) {
        const marks = aboardMarks(full, { ...view, angle, cell: cell(wide) });
        const people = marks.filter(({ glyph }) => 'o{}*+@'.includes(glyph));
        const heads = people.filter(({ glyph, color }) => 'o@'.includes(glyph) || color === 2);
        expect(new Set(heads.map(({ col, row }) => `${col}/${row}`)).size).toBe(heads.length);
      }
  });

  it('waves, and pushes the poles while it goes', () => {
    const waving = { ...full, waves: true } as const;
    const looks = new Set([0, 0.4, 0.7, 1.1].map((time) => text(waving, { time }, Math.PI / 2)));
    expect([...looks].some((look) => look.includes('\\@/'))).toBe(true);
    const poles = (time: number, goes: boolean) =>
      JSON.stringify(
        aboardMarks(full, { ...view, time, goes, angle: 0, cell: cell(0.5) }).filter(
          ({ color }) => color === RESCUE_COLORS.pole,
        ),
      );
    expect(poles(0.2, true)).not.toBe(poles(1.2, true));
    expect(poles(0.2, false)).toBe(poles(1.2, false));
  });

  it('has a lamp at the bow in the dark, and a light that blinks', () => {
    const lit = (time: number, dark: boolean) =>
      aboardMarks(full, { ...view, time, dark, angle: 0, cell: cell(0.5) }).filter(
        ({ glows }) => glows,
      );
    expect(lit(0, false)).toHaveLength(1);
    expect(lit(0.5, false)).toHaveLength(0);
    const [stern, bow] = lit(0, true);
    expect(bow!.color).toBe(RESCUE_COLORS.lamp);
    expect(bow!.col).toBeGreaterThan(0);
    expect(stern!.col).toBeLessThan(0);
  });
});

it('is an orange boat a few characters long from further off, and two at last', () => {
  expect([0, 1, 2, 3, 4].map(isSmall)).toEqual([false, false, false, true, true]);
  const rows = (size: number, angle: number, look = full, dark = false) => {
    const marks = smallMarks(look, { ...view, dark, angle, cell: cell(1.5), size });
    return [...new Set(marks.map(({ row }) => row))]
      .sort((a, b) => a - b)
      .map((row) =>
        marks
          .filter((mark) => mark.row === row)
          .sort((a, b) => a.col - b.col)
          .map(({ glyph }) => glyph)
          .join(''),
      );
  };
  expect(rows(3, 0)).toEqual(['#o*#>']);
  expect(rows(3, 0, { seats: [] })).toEqual(['#=@#>']);
  expect(rows(3, -Math.PI / 2)).toEqual(['^', '#*#', '#o#', '###']);
  expect(rows(4, 0)).toEqual(['#>']);
  // In the dark its lamps are its ends.
  expect(rows(3, 0, full, true)).toEqual(['*o*#*']);
  expect(rows(4, 0, full, true)).toEqual(['#*']);
});
