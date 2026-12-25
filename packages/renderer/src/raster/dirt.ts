/**
 * Dirt roads (the pack's `streets.unpaved`) in a tile, for what stands beside them: their dust lies
 * on the trees near by in the dry months (life/dust.ts).
 */
import { dustAt } from '../life/dust';
import { BUFFER } from './road-lines';
import { EXTENT, type TilePoint } from './tile-space';

/** How wide a farm track is, m, where the map says nothing: a cart or a tractor, and no more. */
export const TRACK_M = 3;

/** One of its ways, and half its width, m. */
export type DirtRoad = { points: readonly TilePoint[]; half: number };

/**
 * How far along an axis every tile sees that has the place `at` in it. Near an edge the tile next
 * door has it too, and what reaches farther than both do counts in neither: a tree is as dusty
 * whichever of the two draws it.
 */
const seen = (at: number): readonly [number, number] =>
  at <= BUFFER
    ? [-BUFFER, BUFFER]
    : at >= EXTENT - BUFFER
      ? [EXTENT - BUFFER, EXTENT + BUFFER]
      : [-BUFFER, EXTENT + BUFFER];

/** How dusty the nearest of the roads makes whatever stands at a place, 0-1. */
export function dustNear(roads: readonly DirtRoad[], p: TilePoint, unitMeters: number): number {
  const windows = [seen(p.x), seen(p.y)] as const;
  let near = Infinity;
  for (const { points, half } of roads)
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!,
        b = points[i]!;
      const dx = b.x - a.x,
        dy = b.y - a.y;
      // The part of it that they all see, as shares of its way.
      let from = 0,
        to = 1;
      for (const [at, d, [least, most]] of [
        [a.x, dx, windows[0]],
        [a.y, dy, windows[1]],
      ] as const) {
        if (d === 0) {
          if (at < least || at > most) to = -1;
          continue;
        }
        from = Math.max(from, Math.min((least - at) / d, (most - at) / d));
        to = Math.min(to, Math.max((least - at) / d, (most - at) / d));
      }
      if (to < from) continue;
      const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
      const t = Math.max(from, Math.min(to, along));
      const off = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y) * unitMeters;
      near = Math.min(near, off - half);
    }
  return dustAt(near);
}
