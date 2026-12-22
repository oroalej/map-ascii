import { describe, expect, it } from 'vitest';
import { offsetUtility, utilitySpanId, type UtilityPole, type UtilityRecord } from '@atlas/shared';
import { packFixtures, type FixtureGrid, type StreetFixture } from './fixtures';
import { clipUtilityLine, createUtilityFixtureCache, utilityFixtures } from './utilities';

const origin: [number, number] = [123.18, 13.62];
const pole = (id: string, x: number, y: number): UtilityPole => ({
  id,
  road: 'r',
  component: 'r/0',
  at: offsetUtility(origin, x, y),
  heading: [1, 0],
  normal: [0, 1],
  transformer: false,
});
const a = pole('a', -20, 0),
  b = pole('b', 20, 0);
const span: UtilityRecord = {
  version: 1,
  kind: 'span',
  span: { id: utilitySpanId(a.id, b.id), kind: 'corridor', from: a, to: b, seed: 7 },
};
const grid: FixtureGrid = {
  cols: 100,
  rows: 60,
  cellWidth: 5,
  cellHeight: 9,
  toCell: (lng, lat) => [
    (lng - origin[0]) * 111319.49 * Math.cos((origin[1] * Math.PI) / 180) + 50.5,
    (lat - origin[1]) * 111319.49 + 30.5,
  ],
};
const glyphs: string[] = [];
const glyph = (s: string) => {
  if (!glyphs.includes(s)) glyphs.push(s);
  return glyphs.indexOf(s) + 300;
};
const pack = (fixtures: StreetFixture[], zoom = 20, g = grid) =>
  packFixtures(new Uint8Array(g.cols * g.rows * 4), g, fixtures, zoom, glyph, 0);

describe('utility fixture composition', () => {
  it('tells whether the network is in view, and leaves its cells alone', () => {
    const fixtures = utilityFixtures([span]);
    for (const [zoom, shown] of [
      [18, false],
      [18.25, true],
      [20, true],
    ] as const) {
      const packed = pack(fixtures, zoom);
      expect(packed.visibility.utilities).toBe(shown);
      expect(packed.texels.every((v) => v === 0)).toBe(true);
    }
    // Only the wires cross this part of the view; its poles are outside.
    const between = { ...grid, visible: (c: number) => c > 45 && c < 55 };
    expect(pack(fixtures, 20, between).visibility.utilities).toBe(true);
    expect(pack(fixtures, 20, { ...grid, visible: () => false }).visibility.utilities).toBe(false);
  });

  it('retains both supports from a span alone, deduplicates buffered copies and invalidates on eviction', () => {
    const cache = createUtilityFixtureCache();
    const group = [span];
    const first = cache([group]);
    expect(first).toHaveLength(3);
    expect(cache([group])).toBe(first);
    expect(cache([group, structuredClone(group)])).toEqual(first);
    expect(cache([])).toEqual([]);
    expect(cache([group])).not.toBe(first);
  });
  it('reuses merged fixtures across reordering but detects reference replacement and duplicate counts', () => {
    const cache = createUtilityFixtureCache();
    const one = [span],
      two = [{ version: 1, kind: 'pole', pole: a } satisfies UtilityRecord];
    const first = cache([one, two, one]);
    expect(cache([one, one, two])).toBe(first);
    const differentCounts = cache([one, two, two]);
    expect(differentCounts).not.toBe(first);
    expect(cache([structuredClone(one), two, two])).not.toBe(differentCounts);
  });
  it('clips large offscreen segments without a fixed step cap or changing direction', () => {
    const wide = clipUtilityLine([-10000, 5], [10000, 5], 2000, 10)!;
    expect(wide[0]).toEqual([0, 5]);
    expect(wide[1][0]).toBeCloseTo(2000, 4);
    expect(clipUtilityLine([-10, -10], [-1, -1], 20, 20)).toBeNull();
    const clipped = clipUtilityLine([10, -100], [10, 100], 20, 20)!;
    expect(clipped[0]).toEqual([10, 0]);
    expect(clipped[1][1]).toBeCloseTo(20, 4);
    expect(clipUtilityLine([1, 1], [1, 1], 20, 20)).toEqual([
      [1, 1],
      [1, 1],
    ]);
  });
});
