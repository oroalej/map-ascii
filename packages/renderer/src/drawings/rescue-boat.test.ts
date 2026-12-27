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
  stroke: 0,
};
const view = { time: 0, own: 0, dark: false, paintOf: (n: number) => n };
const text = (look: RescueLook, more: Partial<typeof view> = {}, angle = 0) =>
  aboardMarks(look, { ...view, ...more, angle, cell: cell(0.5) })
    .map(({ glyph }) => glyph)
    .join('');

describe('the hull', () => {
  it('is solid from side to side, darker inside, whichever way it heads', () => {
    for (const angle of WAYS)
      for (const wide of [0.3, 0.5, 0.75]) {
        const { cols, rows, cells } = hullStamp(angle, cell(wide));
        let inside = 0;
        for (let row = 1; row < rows - 1; row++) {
          const roles = Array.from(
            { length: cols },
            (_, col) => cells[(row * cols + col) * 2 + 1]!,
          );
          const there = roles.flatMap((role, col) => (role > Role.clear ? [col] : []));
          if (there.length) expect(there.length).toBe(1 + there.at(-1)! - there[0]!);
          inside += roles.filter((role) => role === Role.shade).length;
        }
        expect(inside).toBeGreaterThan(4);
      }
  });

  it('comes and goes by characters, that stay once they are there', () => {
    const at = (shown: number) => hullStamp(0.3, cell(0.5), shown).cells;
    const count = (cells: Uint8Array) => cells.filter((v, i) => i % 2 && v > Role.clear).length;
    const [some, more, all] = [at(0.3), at(0.7), at(1)];
    expect(count(at(0))).toBe(0);
    expect(count(some)).toBeLessThan(count(more));
    expect(count(more)).toBeLessThan(count(all));
    some.forEach((v, i) => i % 2 && v > Role.clear && expect(more[i]).toBe(v));
  });

  it('has its tip where it heads, and is orange and white', () => {
    const { cols, cells } = hullStamp(0, cell(0.5));
    const glyphs = String.fromCharCode(...cells.filter((_, i) => !(i % 2)));
    expect(glyphs.match(/[<>^v]/g)).toEqual(['>']);
    expect(glyphs.indexOf('>') % cols).toBeGreaterThan(cols - 4);
    const roles = cells.filter((_, i) => i % 2);
    const count = (role: Role) => roles.filter((one) => one === role).length;
    expect(count(Role.paint)).toBeGreaterThan(count(Role.accent));
    expect(count(Role.accent)).toBeGreaterThan(2);
  });

  it('is never smaller than it is, nor much larger than the characters need', () => {
    for (const angle of WAYS) {
      const close = hullOf(angle, cell(0.1));
      expect(close.length).toBeCloseTo(VEHICLES.rescueboat.length, 5);
      expect(close.width).toBeCloseTo(VEHICLES.rescueboat.width, 5);
      const { length, width, seats } = hullOf(angle, cell(0.72));
      expect(length).toBeLessThan(10.4);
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
    expect(text({ seats: [], stroke: 0 })).not.toMatch(/[o{]/);
    // Across the screen they have a shoulder on both sides, and along it above and below the head.
    const beside = (angle: number, col: number, row: number) => {
      const marks = aboardMarks(full, { ...view, angle, cell: cell(0.5) });
      const heads = marks.filter(({ glyph }) => glyph === '@');
      return heads.every((head) => [-1, 1].every((side) => marks.some((mark) => mark.glyph === '8' && mark.col === head.col + side * col && mark.row === head.row + side * row))); // prettier-ignore
    };
    expect(beside(Math.PI / 2, 1, 0)).toBe(true);
    expect(beside(0, 0, 1)).toBe(true);
    // They have their umbrellas up only while it rains.
    const dry = text({ seats: full.seats, stroke: 0 });
    expect(dry).not.toContain('{');
    expect(dry.match(/o/g)).toHaveLength(4);
  });

  it("is nowhere in the others' way", () => {
    for (const angle of WAYS)
      for (const wide of [0.35, 0.55, 0.75]) {
        const marks = aboardMarks(full, { ...view, angle, cell: cell(wide) });
        const people = marks.filter(({ glyph }) => 'o{}*+@'.includes(glyph));
        const heads = people.filter(({ glyph, color }) => 'o@'.includes(glyph) || color === 2);
        const places = heads.map(({ col, row }) => `${col}/${row}`);
        expect(new Set(places).size).toBe(heads.length);
        // Nor is the light at the stern.
        const light = marks.filter(({ glyph }) => glyph === '*').at(-1)!;
        expect(places).not.toContain(`${light.col}/${light.row}`);
      }
  });

  it('waves, and pushes the poles, one side after the other and never by leaps', () => {
    const waving = { ...full, waves: true } as const;
    const looks = new Set([0, 0.4, 0.7, 1.1].map((time) => text(waving, { time }, Math.PI / 2)));
    expect([...looks].some((look) => look.includes('\\/'))).toBe(true);
    const tips = Array.from({ length: 61 }, (_, i) => {
      const look = { ...full, stroke: (i / 60) % 1 };
      const poles = aboardMarks(look, { ...view, angle: 0, cell: cell(0.5) }).filter(
        ({ color }) => color === RESCUE_COLORS.pole,
      );
      const [above, below] = [-1, 1].map((side) => poles.filter(({ row }) => row * side > 0));
      return [Math.min(...above!.map(({ col }) => col)), Math.max(...below!.map(({ col }) => col))];
    });
    for (const i of [0, 1]) {
      const cols = tips.map((both) => both[i]!);
      expect(Math.max(...cols) - Math.min(...cols)).toBeGreaterThan(2);
      cols.slice(1).forEach((col, n) => expect(Math.abs(col - cols[n]!)).toBeLessThan(2));
    }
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
  expect(rows(3, 0, { seats: [], stroke: 0 })).toEqual(['#=@#>']);
  expect(rows(3, -Math.PI / 2)).toEqual(['^', '#*#', '#o#', '###']);
  expect(rows(4, 0)).toEqual(['#>']);
  // In the dark its lamps are its ends.
  expect(rows(3, 0, full, true)).toEqual(['*o*#*']);
  expect(rows(4, 0, full, true)).toEqual(['#*']);
});
