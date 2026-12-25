/** The buildings round a lamp, for whoever steps out of them or cheers inside once the power is back. */
import { localMetricProjection } from '@atlas/shared';
import { areasOf } from '../life/areas';
import { homely } from '../life/errands';
import { boundsOf } from '../life/occupancy';
import type { LifeGeometry } from '../life/geometry';
import { EXTENT, lngLatToTile, metersPerUnit, type TilePoint } from '../raster/tile-space';
import type { TileId } from '../tiles';

type LngLat = readonly [number, number];
type Bounds = readonly [west: number, north: number, east: number, south: number];

/** What nobody walks through, and of that the outlines of the homes: all within `reach` m, in meters east and south of the lamp. */
export function homesRound(
  lamp: LngLat,
  tiles: readonly { tile: TileId; life: Pick<LifeGeometry, 'areas' | 'packedAreas'> }[],
  reach: number,
) {
  const solid: { outline: TilePoint[][]; bounds: Bounds }[] = [];
  const homes: TilePoint[][] = [];
  for (const { tile, life } of tiles) {
    const meters = metersPerUnit(tile),
      far = reach / meters,
      { x, y } = lngLatToTile(tile, ...lamp);
    const beyond = ([west, north, east, south]: readonly number[]) =>
      west! > x + far || north! > y + far || east! < x - far || south! < y - far;
    if (beyond([0, 0, EXTENT, EXTENT])) continue;
    for (const { kind, rings, water, seating } of areasOf(life) ?? []) {
      if (kind !== 'blocked' || !rings[0]?.length || beyond(boundsOf(rings[0]))) continue;
      const outline = rings.map((ring) =>
        ring.map((p) => ({ x: (p.x - x) * meters, y: (p.y - y) * meters })),
      );
      solid.push({ outline, bounds: boundsOf(outline[0]!) });
      if (!water && !seating && homely(outline[0]!, 1)) homes.push(outline[0]!);
    }
  }
  const { from } = localMetricProjection(lamp);
  return { solid, homes, lngLat: ({ x, y }: TilePoint) => from([x, -y]) };
}
