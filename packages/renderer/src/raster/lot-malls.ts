/** Which of a tile's parking lots are a mall's or a big store's: they keep its hours (life/lots). */
import type { LifeArea } from '../life/geometry';
import { boundsOf } from '../life/occupancy';
import type { TileFeatureLike } from './geometry';
import { onSegment } from './road-lines';
import { insidePolygon, ringCentroid, type TilePoint } from './tile-space';

const MALL = {
  /** From the middle of a market or a store to its farthest corner, m: a smaller one is no mall. */
  radius: 60,
  /** How far off its walls a lot may be, m. */
  beside: 25,
} as const;

/** A feature and its geometry, in tile units. */
type Feature = { feature: TileFeatureLike; rings: readonly (readonly TilePoint[])[] };

/** Whether two outlines come within `reach` of each other, or one is inside the other. */
function near(a: readonly TilePoint[], b: readonly TilePoint[], reach: number): boolean {
  const [ax0, ay0, ax1, ay1] = boundsOf(a),
    [bx0, by0, bx1, by1] = boundsOf(b);
  if (ax0 - reach > bx1 || bx0 - reach > ax1 || ay0 - reach > by1 || by0 - reach > ay1)
    return false;
  if (insidePolygon([a], b[0]!) || insidePolygon([b], a[0]!)) return true;
  const close = (points: readonly TilePoint[], ring: readonly TilePoint[]) =>
    points.some((p) => ring.some((q, i) => onSegment(p, ring.at(i - 1)!, q).off <= reach));
  return close(a, b) || close(b, a);
}

/**
 * Marks the lots beside a mall. A tile may hold only a corner of the building, so how large it is
 * comes from its record, the same in every tile, and from its outline only without one.
 */
export function markMallLots(
  areas: readonly LifeArea[] | undefined,
  features: readonly Feature[],
  unitMeters: number,
): void {
  const lots = (areas ?? []).filter(({ kind }) => kind === 'parking');
  if (!lots.length) return;
  const malls = features.flatMap(({ feature: { type, properties: p }, rings }) => {
    if (type !== 3 || p.class !== 'building_market' || p.region === true) return [];
    return rings.filter((ring) => {
      const middle = ringCentroid(ring);
      const known = Number(p.shop_radius_m);
      const radius =
        known > 0
          ? known
          : Math.max(...ring.map((q) => Math.hypot(q.x - middle.x, q.y - middle.y))) * unitMeters;
      return radius >= MALL.radius;
    });
  });
  for (const lot of lots)
    if (malls.some((ring) => near(lot.rings[0]!, ring, MALL.beside / unitMeters))) lot.mall = true;
}
