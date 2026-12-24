/** The streets round a place, in meters east and south of it, for what a storm lays along them. */
import { LifeLine } from '../life/geometry';
import type { LngLatBounds } from '../life/procession';
import type { StreetTile } from '../power/block';
import { EXTENT, lngLatToTile, metersPerUnit } from '../raster/tile-space';

export type Meters = readonly [east: number, south: number];
export type Stretch = readonly [from: Meters, to: Meters];

/** How the units of a tile come out in meters round a place; undefined for one that is out of `reach` of it. */
export function roundIt(tile: StreetTile['tile'], at: readonly [number, number], reach: number) {
  const unit = metersPerUnit(tile);
  const { x, y } = lngLatToTile(tile, at[0], at[1]);
  const far = reach / unit;
  if (x < -far || y < -far || x > EXTENT + far || y > EXTENT + far) return undefined;
  return { unit, x, y };
}

/** Whether a place is in view, or no more than so many degrees outside it. */
export const inView = (
  [lng, lat]: readonly [number, number],
  [west, south, east, north]: LngLatBounds,
  beside: number,
) => lng > west - beside && lng < east + beside && lat > south - beside && lat < north + beside;

/** The stretches of the streets' middles that come within `reach` m of a place. */
export function stretches(
  at: readonly [number, number],
  reach: number,
  tiles: readonly StreetTile[],
): Stretch[] {
  const out: Stretch[] = [];
  for (const { tile, life } of tiles) {
    const round = roundIt(tile, at, reach);
    if (!round) continue;
    const { unit, x, y } = round;
    const place = (v: number): Meters => [
      (life.coords[v * 2]! - x) * unit,
      (life.coords[v * 2 + 1]! - y) * unit,
    ];
    life.kinds.forEach((kind, line) => {
      if (kind > LifeLine.roadMinor) return;
      for (let v = life.starts[line]! + 1; v < life.starts[line + 1]!; v++) {
        const [a, b] = [place(v - 1), place(v)];
        if (Math.min(a[0], b[0]) > reach || Math.max(a[0], b[0]) < -reach) continue;
        if (Math.min(a[1], b[1]) > reach || Math.max(a[1], b[1]) < -reach) continue;
        out.push([a, b]);
      }
    });
  }
  return out;
}

/** The place on a stretch nearest to `p`, and how far that is, m. */
export function nearestOn([a, b]: Stretch, p: Meters): { at: Meters; away: number } {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const share = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.min(1, Math.max(0, share));
  const at: Meters = [a[0] + dx * t, a[1] + dy * t];
  return { at, away: Math.hypot(p[0] - at[0], p[1] - at[1]) };
}

/**
 * Along the middle of a street from `from`, setting out `way`: a point every meter for `most` m, or as
 * far as it goes on without a sharp bend.
 */
export function along(
  from: Meters,
  way: Meters,
  most: number,
  streets: readonly Stretch[],
): Meters[] {
  const points = [from];
  let [at, heading] = [from, way];
  while (points.length <= most) {
    const ahead: Meters = [at[0] + heading[0], at[1] + heading[1]];
    let best: { at: Meters; away: number; heading: Meters } | undefined;
    for (const stretch of streets) {
      const [a, b] = stretch;
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!long) continue;
      const turn = ((b[0] - a[0]) * heading[0] + (b[1] - a[1]) * heading[1]) / long;
      if (Math.abs(turn) < 0.75) continue;
      const near = nearestOn(stretch, ahead);
      if (near.away > (best?.away ?? 0.8)) continue;
      const sign = Math.sign(turn) / long;
      best = { ...near, heading: [(b[0] - a[0]) * sign, (b[1] - a[1]) * sign] };
    }
    // Past its end the nearest place is that end, again and again.
    if (!best || Math.hypot(best.at[0] - at[0], best.at[1] - at[1]) < 0.4) break;
    ({ at, heading } = best);
    points.push(at);
  }
  return points;
}
