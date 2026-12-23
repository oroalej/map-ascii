import { expect, it } from 'vitest';
import { shoreTrees, SHORE_M, SHORE_STRIDE, type Shore } from './shore-trees';
import type { TilePoint } from './tile-space';
import type { TreeRecord } from './tree-records';

/** Half a meter a unit. */
const UNIT = 0.5;
const tree = (x: number, y: number, radius = 8): TreeRecord => [x, y, radius, 8, 1, 0];
const down = (x: number): TilePoint[] => [
  { x, y: -100 },
  { x, y: 5000 },
];
const found = (
  trees: TreeRecord[],
  shores: Shore[],
  woods: TilePoint[][][] = [],
): { x: number; y: number; radius: number; water: number[] }[] => {
  const packed = [...(shoreTrees(trees, woods, shores, UNIT, 4096) ?? [])];
  return Array.from({ length: packed.length / SHORE_STRIDE }, (_, i) => {
    const [x, y, radius, ...water] = packed.slice(i * SHORE_STRIDE, (i + 1) * SHORE_STRIDE);
    return { x: x!, y: y!, radius: radius!, water };
  });
};

it('keeps the crowns whose rim is by the water, and says which way it is', () => {
  const [near, far] = [tree(1058, 2000), tree(1060, 2000)];
  // A crown of 4 m, whose trunk is 29 m from the water, and one of 30 m.
  expect(found([near, far], [{ line: down(1000), half: 0 }])).toEqual([
    { x: 1058, y: 2000, radius: 4, water: [-SHORE_M - 4, 0] },
  ]);
  // The widest a crown gets, 30 m to its rim.
  expect(found([tree(1108, 2000, 60)], [{ line: down(1000), half: 0 }])).toHaveLength(1);
  // The same tree is nearer to a stream that is wider.
  expect(found([near], [{ line: down(1000), half: 6 }])[0]!.water).toEqual([-23, 0]);
  expect(found([tree(1040, 2000)], [{ line: down(1000), half: 0 }])[0]!.water).toEqual([-20, 0]);
});

it('goes by the nearest of several, and has nothing where there is no water', () => {
  const shores = [down(1000), down(1080)].map((line) => ({ line, half: 0 }));
  expect(found([tree(1050, 700)], shores)[0]!.water).toEqual([15, 0]);
  expect(shoreTrees([tree(10, 10)], [], [], UNIT, 4096)).toBeUndefined();
  expect(shoreTrees([tree(3000, 10)], [], shores, UNIT, 4096)).toBeUndefined();
});

it('leaves the trees in its margin to the tile that has them', () => {
  const shores = [{ line: down(0), half: 0 }];
  expect(found([tree(-4, 50), tree(4, 50), tree(4, 4096)], shores).map(({ x }) => x)).toEqual([4]);
});

it('takes places along the edge of a wood by the water, a little way in', () => {
  const wood = [
    [1020, 500],
    [1020, 900],
    [1400, 900],
    [1400, 500],
  ].map(([x, y]) => ({ x: x!, y: y! }));
  for (const ring of [wood, [...wood].reverse()]) {
    const places = found([], [{ line: down(1000), half: 0 }], [[[...ring, ring[0]!]]]);
    const bank = places.filter(({ y }) => y > 510 && y < 890);
    // Some 200 m of it, every 9 m, and nothing of its far side.
    expect(bank.length).toBeGreaterThanOrEqual(20);
    expect(bank.length).toBeLessThanOrEqual(23);
    for (const { x, water } of bank) {
      expect(x).toBe(1027);
      expect(water[0]).toBe(-13.5);
      expect(water[1]).toBeCloseTo(0);
    }
    expect(Math.max(...places.map(({ x }) => x))).toBeLessThan(1100);
  }
});
