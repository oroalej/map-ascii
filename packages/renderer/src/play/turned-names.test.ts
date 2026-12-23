import { expect, it } from 'vitest';
import { layoutLabels } from '../label-layout';
import { createOverlay, type LabelCandidate } from '../labels';
import { NAME_STRIDE, touching, TurnedNames, type NamesView } from './turned-names';

const CELL = { w: 10, h: 20 };
/** A board of 60 by 30 characters, and the canvas round the 30th of the 15th row. */
const view = (bearing = 0, now = 0): NamesView => ({
  cell: CELL,
  shift: [0, 0],
  center: [305, 310],
  canvas: [400, 300],
  bearing,
  now,
});
const layouts = (...labels: Partial<LabelCandidate>[]) =>
  labels.flatMap((label, i) => [
    ...layoutLabels(
      createOverlay(60, 30),
      [{ id: i + 1, text: 'Plaza', rank: 0, col: 30, row: 15, mode: 'beside', ...label }],
      { left: 0, top: 0, right: 60, bottom: 30 },
      CELL.h / CELL.w,
      {},
      () => Infinity,
    ),
  ]);
const street = (angle: number, over: Partial<LabelCandidate> = {}) =>
  layouts({ text: 'Elias', mode: 'rotated', angle, ...over });
/** Where a letter is and which way it runs, from the corners of its quad. */
const letters = (names: TurnedNames) => {
  const data = names.vertices(view(), (char) => char.charCodeAt(0));
  const all = new Map<string, { x: number; y: number; angle: number }>();
  for (let at = 0; at < data.length; at += 6 * NAME_STRIDE) {
    const corner = (i: number) => [data[at + i * NAME_STRIDE]!, data[at + i * NAME_STRIDE + 1]!];
    const [[left, top], [right, over], , , , [x, y]] = [0, 1, 2, 3, 4, 5].map(corner) as [
      number[], number[], number[], number[], number[], number[],
    ]; // prettier-ignore
    const code = data[at + 4]!;
    if (code)
      all.set(String.fromCharCode(code), {
        x: (left! + x!) / 2,
        y: (top! + y!) / 2,
        angle: Math.atan2(over! - top!, right! - left!),
      });
  }
  return all;
};
const QUARTER = Math.PI / 2;

it('keeps a name level where its place turns to', () => {
  const names = new TurnedNames();
  // Its place is 100 px north of the camera.
  const all = layouts({ row: 10 });
  const at = (bearing: number) => {
    names.place(all, view(bearing));
    return letters(names).get('P')!;
  };
  const north = at(0),
    east = at(QUARTER);
  expect([north.angle, east.angle]).toEqual([0, 0]);
  // East is up, so north is to the left: the name is as far from that as it was from there.
  expect(east.x - north.x).toBeCloseTo(-100, 5);
  expect(east.y - north.y).toBeCloseTo(100, 5);
  for (const bearing of [0.3, 2, -1.2]) {
    const { x, y, angle } = at(bearing);
    expect([x % 1, y % 1, angle]).toEqual([0, 0, 0]);
  }
});

it('runs the name of a street along it, never upside down', () => {
  for (const angle of [0, 0.4, 1.2, -0.9])
    for (let bearing = -3; bearing <= 3; bearing += 0.25) {
      const names = new TurnedNames();
      names.place(street(angle), view(bearing));
      const [first, last] = ['E', 's'].map((char) => letters(names).get(char)!);
      expect(last!.x).toBeGreaterThan(first!.x - 1e-6);
      expect(Math.sin(first!.angle - (angle - bearing))).toBeCloseTo(0, 5);
    }
});

it('does not flip the name of a street back and forth as the view sways past upright', () => {
  const names = new TurnedNames();
  const over = (bearing: number) => {
    names.place(street(0), view(bearing));
    return letters(names).get('E')!.angle;
  };
  expect(over(QUARTER - 0.1)).toBeCloseTo(0.1 - QUARTER);
  // A little past upright it goes on, and then it is the other way round, which holds as well.
  expect(over(QUARTER + 0.2)).toBeCloseTo(-0.2 - QUARTER);
  expect(over(QUARTER + 0.5)).toBeCloseTo(QUARTER - 0.5);
  expect(over(QUARTER - 0.2)).toBeCloseTo(QUARTER + 0.2);
});

it('shows one of two names that come to lie over each other, and lets it stay', () => {
  const names = new TurnedNames();
  // One above the other with north up; with east up they are side by side, and too long for that.
  const all = layouts({ text: 'Plaza', row: 13 }, { text: 'Quince', row: 16 });
  const shown = (bearing: number, now: number, some = all) => {
    names.place(some, view(bearing, now));
    return names.boxes(1).length;
  };
  expect(shown(0, 0)).toBe(2);
  expect(shown(QUARTER, 1000)).toBe(1);
  expect(shown(QUARTER, 1300)).toBe(1);
  expect([...letters(names).keys()].join('')).toBe('Plaz');
  // It stays also once the other is the more important one.
  expect(shown(QUARTER, 1600, [...all].reverse())).toBe(1);
  expect([...letters(names).keys()].join('')).toBe('Plaz');
  expect(shown(0, 2000)).toBe(2);
});

it('fades a name that finds room again, a character at a time', () => {
  const names = new TurnedNames();
  const [twin, same] = [layouts({ id: 5, text: 'AB' })[0]!, layouts({ id: 6, text: 'CDEFGHIJ' })[0]!]; // prettier-ignore
  names.place([twin, same], view(0, 0));
  expect([...letters(names).keys()].sort().join('')).toBe('AB');
  const shows = [50, 100, 150, 200].map((ms) => {
    names.place([same], view(0, ms));
    return letters(names).size;
  });
  expect(shows).toEqual([...shows].sort((a, b) => a - b));
  expect(shows[1]).toBeGreaterThan(0);
  expect(shows[1]).toBeLessThan(8);
  expect(shows.at(-1)).toBe(8);
});

it('knows what of the canvas its names are over, and leaves out who is off it', () => {
  const names = new TurnedNames();
  names.place(street(0), view(QUARTER));
  // Upright, in the middle, of seven characters with the blanks around it.
  expect(names.covers(200, 150 + 34)).toBe(true);
  expect(names.covers(200 + 20, 150)).toBe(false);
  const [box] = names.boxes(2);
  expect(box!.width).toBeCloseTo(14);
  expect(box!.height).toBeCloseTo(35);
  expect(box!.left + box!.width / 2).toBeCloseTo(100);
  names.place(layouts({ col: 5 }), view());
  expect(letters(names).size).toBe(0);
  names.place([], view());
  expect(names.covers(200, 150)).toBe(false);
});

it('tells boxes that touch, turned any way', () => {
  const box = (x: number, y: number, angle: number, w = 20, h = 5) => ({
    x, y, cos: Math.cos(angle), sin: Math.sin(angle), w, h,
  }); // prettier-ignore
  expect(touching(box(0, 0, 0), box(0, 9, 0))).toBe(true);
  expect(touching(box(0, 0, 0), box(0, 11, 0))).toBe(false);
  // Its corner would be in the other's straight box, but its side is not.
  expect(touching(box(0, 0, 0), box(22, 17, -Math.PI / 4))).toBe(false);
  expect(touching(box(0, 0, 0), box(16, 14, Math.PI / 4))).toBe(true);
  expect(touching(box(0, 0, 0), box(0, 20, QUARTER))).toBe(true);
  expect(touching(box(0, 0, 0), box(0, 26, QUARTER))).toBe(false);
});
