import { RAIN_KINDS } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { windFrom } from '../glyphs/select';
import { DROP_LOOKS, dropOn, dropsOf, sheetAt, sheetScale, strokeOf } from './drops';
import { GUST } from './gusts';
import { RAINS } from './showers';
import { SKY } from './sky';

const cells = Array.from({ length: 64 * 64 }, (_, i) => [i % 64, Math.floor(i / 64)] as const);
const blowing = (from: number, strength: number) => ({ dir: windFrom(from), strength });
const full = (kind: (typeof RAIN_KINDS)[number], strength = 0.7) =>
  dropsOf(kind, RAINS[kind].rain[1], blowing(60, strength));

it('draws a stroke along the wind, and steps down it', () => {
  expect(strokeOf(windFrom(270))).toEqual({ glyph: '-', step: [1, 0] });
  expect(strokeOf(windFrom(90))).toEqual({ glyph: '-', step: [-1, 0] });
  expect(strokeOf(windFrom(60))).toEqual({ glyph: '/', step: [-1, 1] });
  expect(strokeOf(windFrom(225))).toEqual({ glyph: '/', step: [1, -1] });
  expect(strokeOf(windFrom(315))).toEqual({ glyph: '\\', step: [1, 1] });
  expect(strokeOf(windFrom(0)).glyph).toBe('|');
});

describe('drops', () => {
  const shareOf = (drops: Parameters<typeof dropOn>[3], deep = 0) =>
    cells.filter(([x, y]) => dropOn(x, y, 100, drops, deep)).length / cells.length;

  it('are few in a drizzle and in sunshine, and many in a downpour', () => {
    const [drizzle, steady, downpour, sunshower] = RAIN_KINDS.map((kind) => shareOf(full(kind)));
    expect(sunshower).toBeLessThan(drizzle!);
    expect(drizzle).toBeLessThan(steady!);
    expect(steady).toBeLessThan(downpour!);
    expect(sunshower).toBeGreaterThan(0.003);
    expect(downpour).toBeLessThan(0.2);
    expect(shareOf(dropsOf('steady', 0, null))).toBe(0);
  });

  it('thicken under the sheets of a downpour, the more the harder it blows', () => {
    expect(shareOf(full('downpour', 1.5), 1)).toBeGreaterThan(2 * shareOf(full('downpour', 1.5)));
    expect(shareOf(full('downpour', 1.5), 1)).toBeLessThan(0.5);
    expect(shareOf(full('downpour', 0.25), 1)).toBeLessThan(shareOf(full('downpour', 1.5), 1));
    expect(shareOf(full('drizzle'), 1)).toBe(shareOf(full('drizzle')));
  });

  it('come down the wind, and are seen where they land', () => {
    const drops = full('steady');
    const { step, along, lands, stroke, splash } = drops;
    const landed = cells.filter(([x, y]) => dropOn(x, y, 100, drops) === lands);
    // Moments before, one was a character up the wind, but where another has come down there.
    const came = landed.filter(([x, y]) =>
      Array.from({ length: 20 }, (_, i) => 100 - (i * (splash + step)) / 20).some(
        (t) => dropOn(x - along[0], y - along[1], t, drops) === stroke,
      ),
    );
    expect(landed.length).toBeGreaterThan(50);
    expect(came.length).toBeGreaterThan(0.8 * landed.length);
  });

  it('only land in still air, where they come straight down', () => {
    const still = dropsOf('sunshower', 0.36, blowing(60, 0.25));
    const seen = new Set(cells.map(([x, y]) => dropOn(x, y, 100, still)));
    expect(seen).toEqual(new Set([undefined, DROP_LOOKS.sunshower.lands]));
  });
});

it('has its sheets where the gusts are, wider from far up', () => {
  expect(sheetScale(1)).toBe(1);
  expect(sheetScale((2 * SKY.wrap) / GUST.cells / 14)).toBe(2);
  const places = Array.from(
    { length: 900 },
    (_, i) => [17 * (i % 30), 17 * Math.floor(i / 30)] as const,
  );
  const deep = places.map((at) => sheetAt([...at], [0, 0], 1));
  const share = deep.filter((d) => d > 0.5).length / deep.length;
  expect(share).toBeGreaterThan(0.1);
  expect(share).toBeLessThan(0.5);
  expect(sheetAt([100 + 40, 200 + 9], [40, 9], 1)).toBe(sheetAt([100, 200], [0, 0], 1));
});
