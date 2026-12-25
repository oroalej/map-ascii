import { isRelief, reliefAt, type BBox } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { reliefOf } from './relief';
import type { DemGrid } from './terrain';

/** Ground over [0, 0, 1, 1] and a little past it, that rises by `rise` m from west to east. */
function slope(rise: number): DemGrid {
  const [width, height, step] = [105, 105, 0.01];
  const values = Float32Array.from(
    { length: width * height },
    (_, i) => ((i % width) + 0.5) * step * rise,
  );
  return { values, width, height, west: 0, north: 1, step };
}

describe('reliefOf', () => {
  it('divides bounds of any size exactly, about as fine as asked', () => {
    const bounds: BBox = [0, 0.25, 0.97, 1];
    const relief = reliefOf(slope(1000), bounds, 10);
    expect(relief).toMatchObject({ bounds, cols: 10, rows: 8, unit: 10 });
    expect(isRelief(relief)).toBe(true);
  });
  it('gives each cell the mean of its ground, where reliefAt looks for it', () => {
    const relief = reliefOf(slope(1000), [0, 0, 1, 1], 10);
    expect(relief.heights.slice(0, 10)).toEqual([5, 15, 25, 35, 45, 55, 65, 75, 85, 95]);
    expect(reliefAt(relief, 0.4, 0.5)).toBeCloseTo(400);
    // Only the west tenth lies high: it is the first column, whatever the row.
    const grid = slope(0);
    for (let i = 0; i < grid.values.length; i++) if (i % grid.width < 10) grid.values[i] = 500;
    const high = reliefOf(grid, [0, 0, 1, 1], 10);
    expect(high.heights.map((h, i) => (h ? i : -1)).filter((i) => i >= 0)).toEqual(
      Array.from({ length: 10 }, (_, row) => row * 10),
    );
  });
  it('keeps the north in the first row', () => {
    const grid = slope(0);
    for (let i = 0; i < grid.width * 10; i++) grid.values[i] = 300;
    const relief = reliefOf(grid, [0, 0, 1, 1], 10);
    expect(relief.heights.map((h, i) => (h ? i : -1)).filter((i) => i >= 0)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
    expect(reliefAt(relief, 0.5, 0.95)).toBeCloseTo(300);
  });
  it('takes wider steps only for ground too high for 255 of them', () => {
    const relief = reliefOf(slope(5000), [0, 0, 1, 1], 10);
    expect(relief.unit).toBe(19);
    expect(isRelief(relief)).toBe(true);
    expect(reliefAt(relief, 0.95, 0.5)).toBeCloseTo(4750, -1.5);
  });
  it('takes no finer steps than asked', () => {
    expect(reliefOf(slope(1000), [0, 0, 1, 1], 10, 20)).toMatchObject({ unit: 20 });
    expect(reliefOf(slope(8000), [0, 0, 1, 1], 10, 20).unit).toBeGreaterThan(20);
  });
  it('fails the check of the file when the model is coarser than the cells', () => {
    expect(isRelief(reliefOf(slope(1000), [0, 0, 1, 1], 200))).toBe(false);
  });
});
