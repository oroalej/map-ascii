/**
 * Trees that stand together are mostly of one kind, as whoever planted a street or a yard chose it:
 * `share` of 256 take the dice for their look and their kind (species.ts) from the grove they stand
 * in, a patch of ground `side` units of a tile at `zoom` wide, some 90 m. The patches lie like bricks
 * over the whole world, so a tree is in the same one in every tile that has it.
 */
import { cellHash } from '../glyphs/select';
import type { TileId } from '../tiles';
import { EXTENT, type TilePoint } from './tile-space';

export const GROVE = { side: 646, zoom: 16, share: 172 } as const;
/** The dice for a look: the low bits of a seed. All its others are the tree's own. */
const LOOK = 0x3ff;

/**
 * A tree's seed, 24 bits, from the hash of its id and where in its tile it stands. That hash is much
 * the same for ids that follow each other, as those of a row of trees do, so it is hashed once more.
 */
export function plantedSeed(hash: number, tile: TileId, { x, y }: TilePoint): number {
  const own = cellHash(hash & 0xffff, hash >>> 16);
  const seed = own & 0xffffff & ~LOOK;
  if (own >>> 24 >= GROVE.share) return seed | (hash & LOOK);
  const scale = 2 ** (GROVE.zoom - tile.z) / GROVE.side;
  const row = Math.floor((tile.y * EXTENT + y) * scale);
  const column = Math.floor((tile.x * EXTENT + x) * scale + (row & 1) / 2);
  return seed | (cellHash(column, row) & LOOK);
}
