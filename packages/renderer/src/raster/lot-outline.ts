/** Small geometry of a parking lot's outline: which stretches of a line run inside it. */
import { insidePolygon, type TilePoint } from './tile-space';

type Polygon = readonly (readonly TilePoint[])[];

/** Where `a` to `b` crosses the edges of a polygon: shares of the way along. */
function crossings(a: TilePoint, b: TilePoint, polygon: Polygon): number[] {
  const out: number[] = [];
  const dx = b.x - a.x,
    dy = b.y - a.y;
  for (const ring of polygon)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const p = ring[j]!,
        q = ring[i]!;
      const ex = q.x - p.x,
        ey = q.y - p.y;
      const cross = dx * ey - dy * ex;
      if (!cross) continue;
      const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / cross,
        u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / cross;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) out.push(t);
    }
  return out.sort((p, q) => p - q);
}

/**
 * The stretches of a line that run inside a polygon, as far along it as they start and end. Two of
 * them with no more than `gap` between are one: a line along the outline is in and out of it.
 */
export function stretchesInside(
  points: readonly TilePoint[],
  polygon: Polygon,
  gap = 0,
): [from: number, to: number][] {
  const out: [number, number][] = [];
  let along = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    const cuts = [0, ...crossings(a, b, polygon), 1];
    for (let c = 1; c < cuts.length; c++) {
      const from = cuts[c - 1]!,
        to = cuts[c]!;
      if (to <= from) continue;
      const middle = (from + to) / 2;
      if (
        !insidePolygon(polygon, {
          x: a.x + (b.x - a.x) * middle,
          y: a.y + (b.y - a.y) * middle,
        })
      )
        continue;
      const last = out.at(-1);
      if (last && along + from * length - last[1] <= gap) last[1] = along + to * length;
      else out.push([along + from * length, along + to * length]);
    }
    along += length;
  }
  return out;
}
