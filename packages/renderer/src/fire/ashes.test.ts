import { expect, it } from 'vitest';
import { drawAshes } from './ashes';
import type { Blaze } from './blaze';
import { blazeOf, luminance, seenOf } from './testing';
import type { View } from './view';

const ashes = (more: Partial<Blaze>, view: Partial<View> = {}) =>
  seenOf([drawAshes], blazeOf({ heat: 0, ...more }), view).all;
const keyed = (all: ReturnType<typeof ashes>) =>
  new Map(all.map(({ col, row, glyph, color }) => [`${col} ${row}`, `${glyph} ${color}`]));

it.each([18, 19.5, 21])('spreads from where the fire began until all is gone, at z%s', (zoom) => {
  expect(ashes({ burnt: 0 }, { zoom })).toEqual([]);
  let last = new Map<string, string>();
  for (const burnt of [0.1, 0.25, 0.4, 0.6, 0.8, 1]) {
    const all = ashes({ burnt }, { zoom });
    const now = keyed(all);
    expect(now.size).toBeGreaterThanOrEqual(last.size + (burnt < 0.7 ? 1 : 0));
    for (const place of last.keys()) expect(now.has(place)).toBe(true);
    // None of it is beside the house, nor shines.
    for (const { glyph, glows, x, y } of all) {
      expect(glyph).toMatch(/^[!-~]$/);
      expect([glows, Math.abs(x) <= 6, Math.abs(y) <= 4.5]).toEqual([false, true, true]);
    }
    last = now;
  }
  const near = ashes({ burnt: 0.12 }, { zoom }).map(({ x, y }) => Math.hypot(x + 2, y - 1));
  expect(near.reduce((sum, off) => sum + off, 0) / near.length).toBeLessThan(3.5);
});

it('leaves a corner until the last', () => {
  const corner = ({ x, y }: { x: number; y: number }) => x > 4.6 && y < -3;
  expect(ashes({ burnt: 0.7 }).filter(corner)).toEqual([]);
  expect(ashes({ burnt: 1 }).filter(corner).length).toBeGreaterThan(1);
});

it('has rust at its rim, charred beams, and holes the roof does not show through', () => {
  const all = ashes({ burnt: 0.6 }, { zoom: 21 });
  const count = (glyphs: string) => all.filter(({ glyph }) => glyphs.includes(glyph)).length;
  for (const glyphs of ['~w^', '=|', '%&', '.:,']) expect(count(glyphs), glyphs).toBeGreaterThan(20); // prettier-ignore
  expect(all.filter(({ color }) => luminance(color) < 0.02).length).toBeGreaterThan(100);
  for (const { color } of all) expect(luminance(color)).toBeLessThan(0.36);
});

it('stays as it is, but for being dark while it is wet', () => {
  const dry = ashes({ burnt: 0.6 });
  expect(ashes({ burnt: 0.6, age: 300, out: 60 }, { time: 900 })).toEqual(dry);
  const light = (all: ReturnType<typeof ashes>) =>
    all.reduce((sum, { color }) => sum + luminance(color), 0);
  expect(light(ashes({ burnt: 0.6, wet: 1 }))).toBeLessThan(0.7 * light(dry));
});

it('gives the roof back a character here and there, and none of them half', () => {
  const dry = ashes({ burnt: 1 });
  let last = keyed(dry);
  const all = last.size;
  for (const faded of [0.25, 0.5, 0.75, 1]) {
    const now = keyed(ashes({ burnt: 1, faded }));
    for (const [place, look] of now) expect(last.get(place)).toBe(look);
    expect(Math.abs(now.size / all - (1 - faded))).toBeLessThan(0.12);
    last = now;
  }
  expect(last.size).toBe(0);
});
