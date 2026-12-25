import { expect, it } from 'vitest';
import { GIANTS, giantsAmong } from './old-trees';
import { EXTENT, metersPerUnit, type TilePoint } from './tile-space';

const tile = { z: 16, x: 55_247, y: 30_252 };
const unit = metersPerUnit(tile);
const kinds = [0.5, 0.7, 1];
/** Trees all over a tile, each 20 m from the next. */
const step = Math.round(20 / unit);
const trees: TilePoint[] = [];
for (let y = step; y < EXTENT; y += step) for (let x = step; x < EXTENT; x += step) trees.push({ x, y }); // prettier-ignore
const among = (houses: TilePoint[][][] = [], share = 1, at = tile) =>
  giantsAmong(trees, houses, { share, kinds }, at, unit);

it('lets a few trees grow old, far apart and away from the edges of their tile', () => {
  const giants = among();
  expect(giants.length).toBeGreaterThan(1);
  expect(giants.length).toBeLessThanOrEqual(GIANTS.blocks ** 2);
  for (const { index, radius, high, kind } of giants) {
    const { x, y } = trees[index]!;
    expect(radius * unit).toBeGreaterThanOrEqual(GIANTS.least);
    expect(radius * unit).toBeLessThanOrEqual(GIANTS.radius[0] + GIANTS.radius[1]);
    expect(high).toBeGreaterThan(radius * unit);
    expect(kinds[kind]).toBeDefined();
    expect(Math.min(x, y, EXTENT - x, EXTENT - y)).toBeGreaterThan(radius);
    for (const other of giants)
      if (other.index !== index) {
        const far = Math.hypot(trees[other.index]!.x - x, trees[other.index]!.y - y) * unit;
        expect(far).toBeGreaterThanOrEqual(GIANTS.apart);
      }
  }
  // It follows from the place alone.
  expect(among()).toEqual(giants);
});

it('leaves out as many places as the pack says', () => {
  expect(among([], 0)).toEqual([]);
  const count = (share: number) =>
    Array.from({ length: 40 }, (_, i) => among([], share, { ...tile, x: tile.x + i }).length).reduce((a, b) => a + b); // prettier-ignore
  expect(count(0.5) / count(1)).toBeGreaterThan(0.35);
  expect(count(0.5) / count(1)).toBeLessThan(0.65);
});

it('grows none where houses leave no room', () => {
  // A row of houses between all of them, 6 m from each tree.
  const houses: TilePoint[][][] = [];
  const [w, h] = [8 / unit / 2, 8 / unit / 2];
  for (const { x, y } of trees) {
    const [cx, cy] = [x + step / 2, y + step / 2];
    houses.push([[{ x: cx - w, y: cy - h }, { x: cx + w, y: cy - h }, { x: cx + w, y: cy + h }, { x: cx - w, y: cy + h }]]); // prettier-ignore
  }
  const room = Math.hypot(10 - 4, 10 - 4) + GIANTS.over;
  for (const { radius } of among(houses)) expect(radius * unit).toBeLessThanOrEqual(room + 0.1);
  const everywhere = [[[{ x: 0, y: 0 }, { x: EXTENT, y: 0 }, { x: EXTENT, y: EXTENT }, { x: 0, y: EXTENT }]]]; // prettier-ignore
  expect(among(everywhere)).toEqual([]);
});
