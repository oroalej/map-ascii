import { expect, it } from 'vitest';
import type { LiveTouch } from '../touch/touches';
import { marksAt } from '../touch/testing';
import { drawGlow, drawLamp, glowArt, GLOW } from './lamp-light';

const touch = (draw: LiveTouch['draw']): LiveTouch => ({
  ...{ id: 0, at: [0, 0], seconds: Infinity, age: 0, layer: 'water', draw: draw! },
});
const mean = (all: readonly number[]) => all.reduce((a, b) => a + b, 0) / Math.max(1, all.length);
const lightOf = (color: number) => (color >> 16) + ((color >> 8) & 255) + (color & 255);
/** The ripples lit by the lamp, and how far from it each is, m. */
const glow = (wide: number, share = 1, clock = 3) =>
  marksAt([touch((pen) => drawGlow(pen, clock, share))], 0, { wide, tall: wide * 1.65 }).map(
    (mark) => ({ ...mark, far: Math.hypot(mark.across * wide, mark.down * wide * 1.65) }),
  );

it('is brightest and thickest at the lamp and falls off all round it, in the characters of water', () => {
  for (const wide of [0.29, 0.51, 1, 1.7]) {
    const marks = glow(wide);
    for (const { glyph } of marks) expect('=~-').toContain(glyph);
    const most = Math.max(...marks.map(({ far }) => far));
    const ring = (from: number, to: number) => {
      const all = marks.filter(({ far }) => far >= from * most && far < to * most);
      const room = Math.PI * (to ** 2 - from ** 2) * most ** 2;
      return { light: mean(all.map(({ color }) => lightOf(color))), full: all.length / room };
    };
    const [near, rim] = [ring(0, 0.4), ring(0.8, 1.01)];
    expect(near.light).toBeGreaterThan(rim.light * 1.2);
    expect(near.full).toBeGreaterThan(rim.full);
  }
});

it('stays wide enough to be seen as the map zooms out, and shrinks with the lamp', () => {
  const across = (wide: number, share = 1) => {
    const all = glow(wide, share).map((mark) => mark.across);
    return Math.max(...all) - Math.min(...all) + 1;
  };
  for (const wide of [1, 1.4, 1.74]) expect(across(wide)).toBeGreaterThanOrEqual(9);
  expect(across(1.7, 0.1)).toBeLessThan(across(1.7) / 2);
  expect(across(0.5) * 0.5).toBeCloseTo(2 * GLOW.reach, 0);
});

it('shimmers: some of its ripples change at a time, never all', () => {
  const all = Array.from({ length: GLOW.turns }, (_, turn) =>
    glowArt(15, 9, turn).flatMap(([glyphs]) => [...glyphs]),
  );
  all.forEach((now, turn) => {
    const next = all[(turn + 1) % GLOW.turns]!;
    const share = now.filter((glyph, i) => glyph !== next[i]).length / now.length;
    expect(share).toBeGreaterThan(0.03);
    expect(share).toBeLessThan(0.3);
  });
});

it('is a star of light from afar, and a lamp close up', () => {
  const lamp = (share: number, wide: number) =>
    marksAt([touch((pen) => drawLamp(pen, share))], 0, { wide });
  expect(lamp(1, 1.7)).toMatchObject([{ glyph: '*', across: 0, down: 0, glows: true }]);
  expect(lamp(1, 0.5).map(({ glyph }) => glyph)).toEqual(['*', '(', ')']);
});
