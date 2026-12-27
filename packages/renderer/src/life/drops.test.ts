import { RAIN_KINDS } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { windFrom } from '../glyphs/select';
import {
  cameBy,
  DEPTH,
  DROP_LOOKS,
  dropOn,
  dropsOf,
  FAINT,
  leaningDropOn,
  sheetAt,
  sheetScale,
  strokeOf,
} from './drops';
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
    const landed = cells.filter(([x, y]) => dropOn(x, y, 100, drops)?.glyph === lands);
    // Moments before, one was a character up the wind, but where another has come down there.
    const came = landed.filter(([x, y]) =>
      Array.from({ length: 20 }, (_, i) => 100 - (i * (splash + step)) / 20).some(
        (t) => dropOn(x - along[0], y - along[1], t, drops)?.glyph === stroke,
      ),
    );
    expect(landed.length).toBeGreaterThan(50);
    expect(came.length).toBeGreaterThan(0.8 * landed.length);
  });

  it('are faint but for a few, so that the city shows through the hardest rain', () => {
    const drops = full('downpour', 1.5);
    const seen = cells.flatMap(([x, y]) => dropOn(x, y, 100, drops, 1) ?? []);
    const share = (test: (bright: number) => boolean) =>
      seen.filter(({ bright }) => test(bright)).length / seen.length;
    expect(share((bright) => bright > 0.7)).toBeLessThan(0.35);
    expect(share((bright) => bright > 0.7)).toBeGreaterThan(0.1);
    expect(share((bright) => bright <= FAINT.to)).toBeGreaterThan(0.6);
    expect(seen.length / cells.length).toBeLessThan(0.4);
  });

  it('are fewer from far up, and still fewer of them bright', () => {
    const from = (meters: number) => {
      const drops = dropsOf('downpour', 1, blowing(60, 1.5), meters);
      const seen = cells.flatMap(([x, y]) => dropOn(x, y, 100, drops) ?? []);
      return [seen.length, seen.filter(({ bright }) => bright > 0.7).length / seen.length] as const;
    };
    const [close, far] = [from(0.4), from(4)];
    expect(far[0]).toBeLessThan(0.75 * close[0]);
    expect(far[1]).toBeLessThan(0.6 * close[1]);
  });

  it('never land as an `o` where people and vehicles are one', () => {
    expect(dropsOf('downpour', 1, null, 0.6).lands).toBe('o');
    expect(dropsOf('downpour', 1, null, 1.2).lands).toBe(DROP_LOOKS.downpour.taps);
    expect(dropsOf('drizzle', 1, null, 1.2).lands).toBe(DROP_LOOKS.drizzle.lands);
  });

  it('come farther one after another as a wind gets up', () => {
    const seen = (strength: number) =>
      cells.map(([x, y]) => dropOn(x, y, 100, full('downpour', strength))?.glyph);
    for (let strength = 0.25; strength < 1.5; strength += 0.05) {
      const [was, now] = [seen(strength), seen(strength + 0.05)];
      expect(was.filter((glyph, i) => glyph !== now[i]).length / cells.length).toBeLessThan(0.05);
    }
  });

  it('only land in still air, where they come straight down', () => {
    const still = dropsOf('sunshower', 0.36, blowing(60, 0.25));
    const seen = new Set(cells.map(([x, y]) => dropOn(x, y, 100, still)?.glyph));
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

describe('drops on a map that leans', () => {
  const MIDDLE = [70, 32] as const;
  const leans = {
    middle: MIDDLE,
    corner: Math.hypot(...MIDDLE),
    steep: 0.5,
    box: [8, 14] as const,
  };
  const drops = (
    wind: ReturnType<typeof blowing> | null,
    kind: 'downpour' | 'drizzle' = 'downpour',
  ) => {
    const all = dropsOf(kind, 1, wind, 1, leans);
    return { ...all, leans: all.leans! };
  };
  /** Which letters are seen round a place in ten seconds, the most frequent first. */
  const lettersAt = ([x, y]: readonly [number, number], all: ReturnType<typeof drops>) => {
    const count = new Map<string, number>();
    for (let t = 100; t < 110; t += 0.05)
      for (let i = -2; i <= 2; i++) {
        const found = leaningDropOn(x + i, y + i, t, all);
        if (found) count.set(found.glyph, (count.get(found.glyph) ?? 0) + 1);
      }
    return [...count].sort((a, b) => b[1] - a[1]).map(([glyph]) => glyph);
  };

  it('fall along lines from the middle, and as dots right in it', () => {
    const calm = drops(null);
    expect(lettersAt([135, 32], calm)[0]).toBe('-');
    expect(lettersAt([70, 2], calm)[0]).toBe('|');
    expect(lettersAt([110, 60], calm)[0]).toBe('\\');
    expect(lettersAt([110, 4], calm)[0]).toBe('/');
    expect(lettersAt(MIDDLE, { ...calm, leans: { ...calm.leans, blown: [0, 0] } })).toEqual(['.']);
  });

  it('come from farther the farther out they are, and with the wind', () => {
    const { leans: calm } = drops(blowing(270, 0));
    const long = (x: number) => Math.hypot(...cameBy(calm, x, 32));
    expect(long(135)).toBeGreaterThan(long(100));
    expect(long(100)).toBeGreaterThan(long(80));
    // Out of the west: the point they come together in lies to the east.
    const { leans: blown } = drops(blowing(270, 1.5));
    const [across] = cameBy(blown, 70, 32);
    expect(across).toBeGreaterThan(0);
    const point = 70 + across / blown.each;
    expect(point).toBeGreaterThan(70);
    expect(point).toBeLessThan(110);
    expect(Math.hypot(...cameBy(blown, point, 32))).toBeCloseTo(0);
  });

  it('are as many as on a flat map, near and dim ones, and hang in a drizzle', () => {
    const share = (count: (x: number, y: number) => unknown) =>
      cells.filter(([x, y]) => count(2 * x, y)).length / cells.length;
    const all = drops(blowing(60, 0.7));
    const [flat, leaning] = [
      share((x, y) => dropOn(x, y, 100, all)),
      share((x, y) => leaningDropOn(x, y, 100, all)),
    ];
    expect(leaning).toBeGreaterThan(0.7 * flat);
    expect(leaning).toBeLessThan(3 * flat);
    const lows = share((x, y) => leaningDropOn(x, y, 100, all)?.bright === DEPTH.below);
    expect(lows).toBeGreaterThan(0.1 * leaning);
    expect(lows).toBeLessThan(0.6 * leaning);
    expect(drops(null, 'drizzle').leans.each).toBeCloseTo(DEPTH.hangs * drops(null).leans.each);
    expect(new Set(lettersAt([130, 50], drops(null, 'drizzle')))).toEqual(new Set([',', '.']));
  });
});
