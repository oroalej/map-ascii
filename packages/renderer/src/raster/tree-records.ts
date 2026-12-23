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

/**
 * What a crown's cells know of its tree (shaders/cell.ts): its tint (glyphs/select.ts
 * `CROWN_LIGHT`), its dice for a look and its own for the time of its year (species.ts). What the map
 * says is a palm or a conifer has dice that are none of the city's kinds'; a broadleaf may be of any.
 */
export const crownTree = (tint: number, seed: number, kind: number): number =>
  tint + 4 * (kind === 1 || kind === 2 ? 0x7ff : seed & 0x3ff) + 0x2000 * ((seed >>> 14) & 0x3ff);

/** Records in one array, lower trees first, so that taller ones are drawn over them. */
export function packTrees(trees: TreeRecord[]): Float32Array {
  return Float32Array.from([...trees].sort((a, b) => a[3] - b[3] || a[4] - b[4]).flat());
}
