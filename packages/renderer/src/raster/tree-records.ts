/**
 * What a tree record is: the layout the tile worker writes (raster/geometry.ts) and the tree layer
 * reads (trees.ts). One per crown: its trunk and mean radius in tile units, its height in meters,
 * a 24-bit seed, the same in every tile, and its mapped kind (classes.ts `TREE_KINDS` + 1, or 0).
 */
export const TREE_STRIDE = 6;

export type TreeRecord = [
  x: number,
  y: number,
  radius: number,
  height: number,
  seed: number,
  kind: number,
];

/** Records in one array, lower trees first, so that taller ones are drawn over them. */
export function packTrees(trees: TreeRecord[]): Float32Array {
  return Float32Array.from([...trees].sort((a, b) => a[3] - b[3] || a[4] - b[4]).flat());
}
