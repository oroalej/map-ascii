import { expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import { ROAD_TREE_STRIDE, roadTrees } from './road-trees';
import type { TreeRecord } from './tree-records';

/** Half a meter a unit. */
const UNIT = 0.5;
const tree = (x: number, y: number, radius = 8, kind = 0): TreeRecord => [x, y, radius, 8, 7, kind];
/** Two streets that run north and south, 6 m and 10 m wide, and a path between them. */
const streets = {
  coords: [1000, -100, 1000, 5000, 1100, 5000, 1100, -100, 1050, -100, 1050, 5000],
  starts: [0, 2, 4, 6],
  kinds: [LifeLine.roadMinor, LifeLine.roadMid, LifeLine.path],
  widths: [0, 10, 2],
};
const found = (trees: TreeRecord[], lines: Partial<typeof streets> = {}) => {
  const all = [...(roadTrees(trees, { ...streets, ...lines }, UNIT, 4096) ?? [])];
  return Array.from({ length: all.length / ROAD_TREE_STRIDE }, (_, i) =>
    all.slice(i * ROAD_TREE_STRIDE, (i + 1) * ROAD_TREE_STRIDE).map((n) => n || 0),
  );
};

it('keeps the trees whose crown is by a street, with the street beside each', () => {
  // A crown of 4 m, not quite 12 m from the curb of a street 6 m wide. Down the street, the west is right.
  expect(found([tree(963, 2000), tree(962, 2000)])).toEqual([
    [963, 2000, 4, 7, 1000, 2000, 0, 1, 3],
  ]);
  expect(found([tree(1012, 2000)])).toEqual([[1012, 2000, 4, 7, 1000, 2000, 0, -1, 3]]);
  // The nearer curb counts, and not the nearer middle.
  expect(found([tree(1049, 2000, 20)])[0]!.slice(4)).toEqual([1100, 2000, 0, 1, 5]);
});

it('leaves out palms, small crowns, those of other tiles, and those by a path only', () => {
  expect(found([tree(1012, 2000, 8, 1), tree(1012, 2000, 3), tree(1012, 4096)])).toEqual([]);
  const paths = { kinds: [LifeLine.path, LifeLine.path, LifeLine.path] };
  expect(roadTrees([tree(1012, 2000)], { ...streets, ...paths }, UNIT, 4096)).toBeUndefined();
});
