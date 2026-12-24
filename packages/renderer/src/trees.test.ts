import { describe, expect, it } from 'vitest';
import { classId, type RenderClass } from './classes';
import { SKY } from './life/sky';
import { packTrees, TREE_STRIDE } from './raster/tree-records';
import { FLOOR, woodsLattice } from './trees';

it('puts lower trees first, so that taller ones cover them', () => {
  const packed = packTrees([
    [1, 1, 5, 12, 7, 0],
    [2, 2, 5, 6, 8, 1],
  ]);
  expect(packed).toHaveLength(2 * TREE_STRIDE);
  expect([packed[3], packed[TREE_STRIDE + 3]]).toEqual([6, 12]);
});

it('lets petals lie on roads, paving, soil and grass, but not on water', () => {
  const lies = (cls: RenderClass) => FLOOR[classId(cls)];
  for (const cls of ['road_major', 'road_minor', 'path', 'terrain', 'grass'] as const)
    expect(lies(cls), cls).toBe(1);
  for (const cls of ['water_river', 'water_area', 'tree_crown', 'water_sea'] as const)
    expect(lies(cls), cls).toBe(0);
});

describe('the woods’ lattice', () => {
  const cells: [number, number] = [500, 300];
  const at = (perMeter: number, origin = [1000, 4000]) =>
    woodsLattice(origin, [4 / perMeter, 6 / perMeter], cells, perMeter, 1);

  it('covers the grid at every zoom, and keeps trees apart', () => {
    for (let perMeter = 0.3; perMeter < 30; perMeter *= 1.03) {
      const { apart, first, size, come } = at(perMeter);
      expect(apart * perMeter).toBeGreaterThanOrEqual(15 - 1e-6);
      expect(come).toBeGreaterThanOrEqual(0);
      expect(come).toBeLessThanOrEqual(1);
      for (const [k, cell] of [4, 6].entries()) {
        const from = [1000, 4000][k]!;
        expect(first[k]! * apart).toBeLessThan(from);
        expect((first[k]! + size[k]! - 1) * apart).toBeGreaterThan(
          from + (cells[k]! * cell) / perMeter,
        );
      }
    }
  });

  it('closes where the meters wrap', () => {
    for (const perMeter of [0.3, 1, 3, 20]) expect(SKY.wrap % at(perMeter).apart).toBe(0);
  });
});
