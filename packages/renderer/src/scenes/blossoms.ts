/** Trees in bloom from above, for the scenes whose petals come from one. */
import { clamp, mix, type Ink, type Stage } from './stage';

/** Yellow blossoms, lit and less so, and the leaves between them. */
export const PETALS: readonly Ink[] = [0xffd834, 0xffc21f, 0xffe873, 0xf7ac22];
const LEAVES: readonly Ink[] = [0x4f9a3c, 0x3f8436, 0x68ad45];
const SHADE: Ink = 0x14300f;
/** How far to its sides a crown reaches, in columns: a large old tree. */
export const CROWN = 7;

/** How far the edge of a crown is out there, 1 on the whole: it grows in lobes. */
const lobes = (turn: number, own: number) =>
  0.92 + 0.08 * Math.sin(turn * 5 + own * 40) + 0.04 * Math.sin(turn * 8 + own * 90);

/** A tree in full bloom, the `n`th, its trunk at a place. The breeze goes over its crown. */
export function bloomingTree(stage: Stage, x: number, y: number, n: number) {
  const { wide, tall } = stage;
  const own = stage.dice(n, 60);
  const size = CROWN * (0.85 + 0.35 * stage.dice(n, 61));
  if (!stage.sees(x, y, size * 1.4 * wide)) return;
  const [middle, center] = [Math.floor(x / wide), Math.floor(y / tall)];
  const high = Math.ceil((size * wide) / tall) + 1;
  for (let row = -high; row <= high; row++)
    for (let col = -Math.ceil(size) - 2; col <= size + 2; col++) {
      const [dx, dy] = [col, (row * tall) / wide];
      const edge = size * lobes(Math.atan2(dy, dx), own);
      const out = Math.hypot(dx, dy) / edge;
      const [c, r] = [middle + col, center + row];
      if (out >= 1) {
        // Dark ground round it, so that the crown stands apart, and its shadow to the lower right.
        if (out < 1 + 1.6 / size) stage.clear(c, r);
        continue;
      }
      // Clumps of blossom, each lit from the upper left like the crown as a whole.
      const lit = clamp(0.62 - (dx + dy) / (2.6 * size) - 0.25 * out);
      const clump = Math.sin(dx * 1.1 + own * 50) + Math.sin(dy * 1.4 + own * 80 + dx * 0.4);
      const breeze = 0.08 * Math.sin(stage.time * 1.8 - dx * 0.5 - dy * 0.3 + own * 9);
      const grain = stage.grain(c, r, 62);
      const blossom = grain < 0.72 + 0.15 * clump;
      const color = blossom
        ? PETALS[Math.floor(stage.grain(c, r, 63) * PETALS.length)]!
        : LEAVES[Math.floor(stage.grain(c, r, 64) * LEAVES.length)]!;
      const glyph = blossom ? '@8&%'[Math.floor(grain * 6) & 3]! : out > 0.8 ? '%' : '#';
      stage.set(c, r, glyph, mix(SHADE, color, clamp(0.35 + lit * 0.95 + breeze)));
    }
}
