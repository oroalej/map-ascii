import { lngLatToTile } from '@atlas/shared';
import type { TileId } from '../tiles';
/** Geographic cursor gust; direction is east/south and radius is in physical metres. */
export type CursorGust = {
  lngLat: readonly [number, number];
  dir: readonly [number, number];
  strength: number;
  radiusM: number;
  /** One that rolls on by itself (touch/gust.ts), a front and not a round: a new number for each. */
  roll?: number;
};
/** How many times as wide as deep the front of a rolling one is. */
export const FRONT = 1.8;
export type MetricGust = Pick<CursorGust, 'dir' | 'strength' | 'roll'> & {
  x: number;
  y: number;
  radius: number;
};
export function metricGust(
  gust: CursorGust | undefined,
  tile: TileId,
  perMeter: number,
): MetricGust | undefined {
  if (!gust) return;
  return {
    ...lngLatToTile(tile, ...gust.lngLat),
    radius: gust.radiusM * perMeter,
    dir: gust.dir,
    strength: gust.strength,
    ...(gust.roll !== undefined && { roll: gust.roll }),
  };
}
/** How hard it blows at a place; a rolling one as the drawings have it (life/gusts.ts `pressAt`). */
export function gustStrength(gust: MetricGust | undefined, x: number, y: number) {
  if (!gust || gust.radius <= 0) return 0;
  const [dx, dy] = [x - gust.x, y - gust.y];
  if (gust.roll === undefined)
    return gust.strength * Math.max(0, 1 - Math.hypot(dx, dy) / gust.radius);
  const along = (dx * gust.dir[0] + dy * gust.dir[1]) * FRONT,
    aside = dy * gust.dir[0] - dx * gust.dir[1];
  return gust.strength * Math.max(0, 1 - (along ** 2 + aside ** 2) / gust.radius ** 2);
}
