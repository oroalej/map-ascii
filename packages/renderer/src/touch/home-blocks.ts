/**
 * What stands in a tile, and which of it people live in, with the outline of each: the tile's drawing
 * knows its homes and their middles (raster/homes.ts), and the simulation the outlines. Worked out
 * once a tile, for who comes home (homecoming.ts) and the leaves that a gust takes off a roof
 * (wildlife/roof-sweeps.ts).
 */
import { flatAreasOf } from '../life/areas';
import type { LifeTile } from '../life/simulate';
import { dist } from '../math';
import { HOME_STRIDE } from '../raster/homes';
import { metersPerUnit, ringCentroid, type TilePoint } from '../raster/tile-space';
import type { TileId } from '../tiles';

export type Home = { index: number; seed: number; ring: readonly TilePoint[]; middle: TilePoint };
type Solid = {
  ring: readonly TilePoint[];
  box: readonly [west: number, north: number, east: number, south: number];
};
/** What stands in a tile, and which of it are homes, in its units. */
export type Block = {
  tile: TileId;
  meters: number;
  solid: readonly Solid[];
  homes: readonly Home[];
};
const blocks = new WeakMap<Float32Array, Block>();
export function blockOf(tile: TileId, life: LifeTile['life'], records: Float32Array): Block {
  let block = blocks.get(records);
  if (block) return block;
  // The same building is in both, as its middle tells.
  const spot = (x: number, y: number) => `${Math.round(x / 2)}/${Math.round(y / 2)}`;
  const known = new Map<string, number>();
  for (let i = 0; i < records.length; i += HOME_STRIDE)
    // Nobody comes home to an empty one.
    if (records[i + 3]! >= 0) known.set(spot(records[i + 1]!, records[i + 2]!), i);
  const solid: Solid[] = [],
    homes: Home[] = [];
  const { kinds, rings } = flatAreasOf(life);
  kinds.forEach((kind, n) => {
    if (kind !== 'blocked') return;
    const ring: TilePoint[] = [];
    const outer = rings.polys[n]!;
    for (let i = rings.rings[outer]!; i < rings.rings[outer + 1]!; i++)
      ring.push({ x: rings.coords[2 * i]!, y: rings.coords[2 * i + 1]! });
    if (ring.length < 3) return;
    const [xs, ys] = [ring.map(({ x }) => x), ring.map(({ y }) => y)];
    solid.push({ ring, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
    const middle = ringCentroid(ring);
    const i = known.get(spot(middle.x, middle.y));
    if (i !== undefined) homes.push({ index: records[i]!, seed: records[i + 3]!, ring, middle });
  });
  block = { tile, meters: metersPerUnit(tile), solid, homes };
  blocks.set(records, block);
  return block;
}

/** The homes within so many m of a place, the nearest first. */
export const homesNear = ({ homes, meters }: Block, at: TilePoint, reach: number) =>
  homes
    .filter(({ middle }) => dist(middle, at) * meters < reach)
    .sort((a, b) => dist(a.middle, at) - dist(b.middle, at));
