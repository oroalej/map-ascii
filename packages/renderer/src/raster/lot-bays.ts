/**
 * Where the bays painted along a parking lot's service streets are (drawings/streets.ts), for whoever
 * parks in them: between the same lines as on the map, however a street bends before it gets there.
 */
import { CURVE_M, roundLine, type Rounding, type RoadPath } from './road-lines';

/**
 * A parking bay's width and depth, m; and how far behind the edge of a street that passes beside its
 * lot a row may start.
 */
export const BAY = { width: 2.6, depth: 4.8, beside: 4.2 } as const;

/** How closely the drawn streets follow their bends' curves (raster/roads.ts): the paint goes by that. */
const SMOOTH: Rounding = { step: Math.PI / 18, off: CURVE_M };

/** `y` at `x` of a line through the points of `xs` and `ys`. */
function level(x: number, xs: readonly number[], ys: readonly number[]): number {
  let i = 1;
  while (i < xs.length - 1 && xs[i]! < x) i++;
  const span = xs[i]! - xs[i - 1]!;
  const t = span ? (x - xs[i - 1]!) / span : 0;
  return ys[i - 1]! + (ys[i]! - ys[i - 1]!) * t;
}

/**
 * The middles of the bays along a street, as far along its mapped line as they are, tile units. The
 * paint counts from the street's start along its curves, a line halfway between any two whole bays;
 * where the street itself curves there is no room for a bay.
 */
export function bayPlaces(path: RoadPath, unitMeters: number): number[] {
  const { points, at } = roundLine(path, unitMeters, SMOOTH);
  if (points.length < 2) return [];
  const drawn = [0];
  for (let i = 1; i < points.length; i++)
    drawn.push(
      drawn[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y),
    );
  const curves: [number, number][] = [];
  let along = 0;
  path.points.forEach((p, i) => {
    if (i > 0) along += Math.hypot(p.x - path.points[i - 1]!.x, p.y - path.points[i - 1]!.y);
    const bend = path.bends[i];
    if (bend && bend.shift > CURVE_M) curves.push([along + bend.from, along + bend.to]);
  });
  const pitch = BAY.width / unitMeters;
  const out: number[] = [];
  for (let k = 1; k * pitch < drawn.at(-1)!; k++) {
    const place = level(k * pitch, drawn, at);
    if (!curves.some(([from, to]) => place > from && place < to)) out.push(place);
  }
  return out;
}
