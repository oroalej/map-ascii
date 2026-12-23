import { expect, it } from 'vitest';
import type { Pen } from '../touch/touches';
import { marksAt } from '../touch/testing';
import {
  CATCH,
  drawCatch,
  drawLine,
  drawNet,
  drawSplash,
  flown,
  flying,
  hauled,
  NET,
  netArt,
  sinking,
} from './net';

/** Ground in a character, m, from close up to where nobody could see it any more. */
const ZOOMS = [
  [0.28, 0.46],
  [0.37, 0.62],
  [0.51, 0.87],
  [0.72, 1.2],
  [1, 1.6],
  [1.8, 3.1],
] as const;
const marks = (draw: (pen: Pen) => void, [wide, tall]: readonly [number, number] = ZOOMS[2]) =>
  marksAt([{ at: [0, 0], seconds: Infinity, layer: 'over', draw }], 0, { wide, tall });
const MIRRORED: Record<string, string> = { '/': '\\', '\\': '/', '(': ')', ')': '(' };
const turned = (row: string) => [...row].reverse().map((c) => MIRRORED[c] ?? c).join(''); // prettier-ignore

it('is as round one way as the other, with a weight at the end of each line', () => {
  for (const [cols, rows] of [
    [7, 5],
    [9, 5],
    [13, 7],
    [15, 9],
    [21, 13],
  ] as const)
    // prettier-ignore
    for (const sag of [0, 0.4]) {
      const art = netArt(cols, rows, sag, 'fine').map(([glyphs]) => glyphs);
      expect(art).toHaveLength(rows);
      for (const row of art) {
        expect(row).toHaveLength(cols);
        expect(turned(row)).toBe(row);
      }
      // Its middle is where the lines meet, and it is as wide as it can be there.
      const middle = art[(rows - 1) / 2]!;
      expect(middle[(cols - 1) / 2]).toBe('*');
      expect(middle.trim()).toHaveLength(cols);
    }
  expect(netArt(9, 5, 0, 'fine').map(([glyphs]) => glyphs)).toEqual([
    '  .-o-.  ',
    ' /:\\|/:\\ ',
    'o---*---o',
    ' \\:/|\\:/ ',
    "  '-o-'  ",
  ]);
});

it('is about 9 characters wide at zoom 20 and 15 at 21', () => {
  const wideAt = (zoom: (typeof ZOOMS)[number]) => {
    const across = marks((pen) => drawNet(pen, flying(NET.flies)), zoom).map((m) => m.across);
    return Math.max(...across) - Math.min(...across) + 1;
  };
  expect(wideAt(ZOOMS[2])).toBe(9);
  expect(wideAt(ZOOMS[0])).toBeGreaterThan(14);
  // Further out it would be a blot by its real size: it stays a flower for as long as it can.
  for (const zoom of [ZOOMS[3], ZOOMS[4]]) expect(wideAt(zoom)).toBe(7);
  expect(wideAt(ZOOMS[5])).toBeLessThan(6);
});

it('opens like a flower: a bundle, petals with gaps between them, and all round', () => {
  expect(flying(0).radius).toBeCloseTo(NET.bundle);
  let radius = 0;
  for (let age = 0; age <= NET.flies; age += 0.05) {
    const look = flying(age);
    expect(look.radius).toBeGreaterThanOrEqual(radius);
    radius = look.radius;
  }
  expect(flying(NET.flies)).toEqual({ radius: NET.radius, sag: 0, weave: 'fine', depth: 0 });
  expect(flown(0)).toBe(0);
  expect(flown(NET.flies)).toBe(1);
  const petals = flying(0.3);
  expect(petals.sag).toBeGreaterThan(0.2);
  // Between the two at the top it is open.
  const top = netArt(13, 7, petals.sag, 'fine')[0]![0];
  expect(top[6]).toBe(' ');
  expect(top.trim()).not.toBe('');
});

it('sinks out of sight, and closes as it is hauled in', () => {
  expect(sinking(0)).toMatchObject({ weave: 'fine', depth: 0 });
  expect(sinking(1)!.weave).toBe('thin');
  expect(sinking(2)!.weave).toBe('rim');
  expect(sinking(3)).toBeUndefined();
  // It comes up as it was down there.
  expect(hauled(0).radius).toBeCloseTo(NET.radius * NET.sunk);
  expect(hauled(1).radius).toBeCloseTo(NET.radius * NET.hauled);
  const [dry, deep] = [flying(NET.flies), sinking(2.9)!].map(
    (look) => marks((pen) => drawNet(pen, look))[0]!.color,
  );
  const bright = (color: number) => (color & 255) + ((color >> 8) & 255) + (color >> 16);
  expect(bright(deep!)).toBeLessThan(bright(dry!));
});

it('needs only a few drawings at a zoom', () => {
  for (const [wide, tall] of ZOOMS) {
    const keys = new Set<string>();
    const pen = { wide, tall, art: ({ key }: { key: string }) => keys.add(key) } as unknown as Pen;
    for (let t = 0; t <= 5; t += 0.01) {
      if (t <= NET.flies) drawNet(pen, flying(t));
      const down = sinking(t);
      if (down) drawNet(pen, down);
      drawNet(pen, hauled(t / 5));
    }
    expect(keys.size).toBeLessThan(30);
  }
});

it('pricks the water all round, and leaves a ring that runs out', () => {
  const far = (age: number) => {
    const all = marks((pen) => drawSplash(pen, age, 7)).map(({ across, down }) =>
      Math.hypot(across * ZOOMS[2][0], down * ZOOMS[2][1]),
    );
    return all.length ? all.reduce((a, b) => a + b) / all.length : 0;
  };
  expect(far(0.1)).toBeGreaterThan(NET.radius);
  expect(far(0.5)).toBeGreaterThan(NET.radius);
  expect(far(1.5)).toBeGreaterThan(far(0.5) + 1);
  expect(far(2.6)).toBe(0);
});

it('hangs on a line, and flashes with the fish in it once it is nearly in', () => {
  const line = marks((pen) => drawLine(pen, [4, 0], false));
  expect(new Set(line.map(({ glyph }) => glyph))).toEqual(new Set('-'));
  expect(line).toHaveLength(7);
  expect(marks((pen) => drawLine(pen, [4, 0], true)).length).toBeLessThan(5);
  const fish = (share: number, count: number) => {
    let seen = 0;
    for (let age = 0; age < 2; age += 0.1)
      seen += marks((pen) => drawCatch(pen, share, age, count, 3)).filter(({ glyph }) =>
        '<>^v'.includes(glyph),
      ).length;
    return seen;
  };
  expect(fish(CATCH.shows - 0.1, 4)).toBe(0);
  expect(fish(0.7, 0)).toBe(0);
  expect(fish(0.7, 4)).toBeGreaterThan(20);
});
