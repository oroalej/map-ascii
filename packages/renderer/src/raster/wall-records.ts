/**
 * What a wall record is: the layout the tile worker writes (raster/geometry.ts) and the shadow layer
 * reads (shadows.ts). One per edge of a building's footprint, with the building on the edge's right
 * as the map shows it: from x, y, to x, y (tile units), the height it casts from (m), and whether it
 * is a shop's (raster/tile-marks.ts), with 12 bits over that which are the same for all of a building
 * in every tile, for what its walls look like (shaders/drawings/facades.ts).
 */
import { signedArea, type TilePoint } from './tile-space';

export const WALL_STRIDE = 6;

/** Whether any of a tile's walls is a shop's. */
export function haveShops(records: Int16Array): boolean {
  for (let i = WALL_STRIDE - 1; i < records.length; i += WALL_STRIDE)
    if (records[i]! & 1) return true;
  return false;
}

/** A polygon's walls: its outer ring and its courtyards'. */
export function wallRecords(
  polygon: readonly (readonly TilePoint[])[],
  height: number,
  extent: number,
  shop = false,
  dice = 0,
): number[] {
  const out: number[] = [];
  polygon.forEach((ring, r) => {
    const forward = signedArea(ring) > 0 === (r === 0);
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      const [a, b] = (forward ? [p, q] : [q, p]).map(({ x, y }) => [Math.round(x), Math.round(y)]);
      const [ax, ay, bx, by] = [...a!, ...b!] as [number, number, number, number];
      if (ax === bx && ay === by) return;
      // Where the tile's margin cut the building: its neighbour has the wall that is really there.
      const cut = (from: number, to: number) => from === to && (from < 0 || from > extent);
      if (!cut(ax, bx) && !cut(ay, by))
        out.push(ax, ay, bx, by, height, Number(shop) | ((dice & 4095) << 1));
    });
  });
  return out;
}
