import { isRelief, VALLEY_STEP, type BBox } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { Heights } from './runoff-heights';
import { VALLEYS, valleysOf } from './valleys';

/** About 30 m to a cell, as the elevation model has it. */
const STEP = 0.0003;
/**
 * A slope that falls from 700 m in the east to nothing in the west, with a groove down its middle row
 * and `hollow`s in the bed of that.
 */
function slope(groove: number, hollow = 0): Heights {
  const [across, down] = [160, 61];
  const values = Float64Array.from({ length: across * down }, (_, i) => {
    const [x, y] = [i % across, Math.floor(i / across)];
    const side = Math.min(groove, Math.abs(y - 30) * 4);
    return (x / across) * 700 + side - (y === 30 && x > 80 && x < 84 ? hollow : 0);
  });
  return { values, across, down, west: 123, north: 13.7, step: [STEP, STEP] };
}
const all: BBox = [123, 13.7 - 61 * STEP, 123 + 160 * STEP, 13.7];

/** The points of a valley, in cells of the grid. */
const points = ({ line }: { line: number[] }) => {
  let [x, y] = [0, 0];
  return line.flatMap((_, i) => {
    if (i % 2) return [];
    x += line[i]! * VALLEY_STEP;
    y += line[i + 1]! * VALLEY_STEP;
    return [[(x - 123) / STEP, (13.7 - y) / STEP] as const];
  });
};

describe('valleysOf', () => {
  it('finds the groove down a slope, and goes down it', () => {
    const valleys = valleysOf(slope(40), all);
    const [main] = [...valleys].sort((a, b) => b.half.length - a.half.length);
    const way = valleys.flatMap(points).filter(([x]) => x < 60);
    expect(way.length).toBeGreaterThan(0);
    for (const [, y] of way) expect(Math.abs(y - 30)).toBeLessThan(2);
    const [first, last] = [points(main!)[0]!, points(main!).at(-1)!];
    expect(first[0]).toBeGreaterThan(last[0]);
    // It ends where the plain begins.
    const lowest = Math.min(...valleys.flatMap(points).map(([x]) => x));
    expect((lowest / 160) * 700).toBeGreaterThan(VALLEYS.plain - 5);
    expect((lowest / 160) * 700).toBeLessThan(VALLEYS.plain + 25);
  });
  it('is as wide as the low ground beside its bed', () => {
    // 4 m up to a cell of 33 m: `deep` is reached after two.
    for (const { half } of valleysOf(slope(40), all))
      for (const tens of half) {
        expect(tens * 10).toBeGreaterThanOrEqual(30);
        expect(tens * 10).toBeLessThanOrEqual(110);
      }
  });
  it('starts later down the way the lower its head lies', () => {
    const [high, low] = [700, 120].map((top) => {
      const grid = slope(40);
      grid.values = grid.values.map((v) => (v * top) / 700);
      return Math.min(...valleysOf(grid, all).map(({ from }) => from));
    });
    expect(low).toBeGreaterThan(high! + 3000);
  });
  it('goes on through a hollow', () => {
    const [plain, holed] = [0, 30].map((hollow) =>
      Math.min(
        ...valleysOf(slope(40, hollow), all)
          .flatMap(points)
          .map(([x]) => x),
      ),
    );
    expect(holed).toBeCloseTo(plain!, 0);
  });
  it('leaves out ditches in the plain, and what lies beyond the bounds', () => {
    const low = slope(40);
    low.values = low.values.map((v) => v * 0.08);
    expect(valleysOf(low, all)).toEqual([]);
    const west: BBox = [all[0], all[1], 123 + 60 * STEP, all[3]];
    const xs = valleysOf(slope(40), west)
      .flatMap(points)
      .map(([x]) => x);
    expect(xs.length).toBeGreaterThan(0);
    expect(Math.max(...xs)).toBeLessThan(90);
  });
  it('gives the file what its check takes', () => {
    const heights = { bounds: all, cols: 2, rows: 2, unit: 1, heights: [0, 1, 0, 1] };
    expect(isRelief({ ...heights, valleys: valleysOf(slope(40), all) })).toBe(true);
  });
});
