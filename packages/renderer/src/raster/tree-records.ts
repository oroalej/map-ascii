/**
 * What a tree record is: the layout the tile worker writes (raster/geometry.ts) and the tree layer
 * reads (trees.ts). One per crown: its trunk and mean radius in tile units, its height in meters,
 * a 24-bit seed, the same in every tile, and its mapped kind (classes.ts `TREE_KINDS` + 1, or 0),
 * which also says how dusty it is (`dustyKind`).
 */
export const TREE_STRIDE = 6;

/** The part of a kind's number that dust takes at most: less than half, for a kind to round to itself. */
const DUSTY = 0.4;
/** A tree's kind with how much dust of a dirt road lies on it, 0-1 (life/dust.ts `dustAt`). */
export const dustyKind = (kind: number, dust: number): number => kind + DUSTY * dust;
/** The two again. The shaders have the kind as `int(a_kind.y + 0.5)`, and its dust by `treeDustGlsl`. */
export const mappedKind = (stored: number): number => Math.floor(stored + 0.5);
export const treeDust = (stored: number): number =>
  Math.min(1, Math.max(0, (stored - mappedKind(stored)) / DUSTY));
export const treeDustGlsl = /* glsl */ `
float treeDust(float stored) { return clamp((stored - floor(stored + 0.5)) / ${DUSTY}, 0.0, 1.0); }
`;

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
 * says is a palm or a conifer has dice that are none of the city's kinds'; a broadleaf may be of any; and
 * bamboo and the old giants have some past all of those (`ownDice`).
 */
export const crownTree = (tint: number, seed: number, kind: number): number =>
  tint +
  4 * (kind === 1 || kind === 2 ? 0x7ff : kind > 3 ? ownDice(kind) + 4 : seed & 0x3ff) +
  0x2000 * ((seed >>> 14) & 0x3ff);
/** The first of the eight dice of what is told by its mapped kind alone. */
export const ownDice = (kind: number): number => 0x400 + 8 * kind;

/** Records in one array, lower trees first, so that taller ones are drawn over them. */
export function packTrees(trees: TreeRecord[]): Float32Array {
  return Float32Array.from([...trees].sort((a, b) => a[3] - b[3] || a[4] - b[4]).flat());
}
