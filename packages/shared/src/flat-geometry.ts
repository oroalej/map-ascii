import { MERCATOR_METERS } from './tile-space';

export const METERS_PER_DEGREE = MERCATOR_METERS / 360;
/** Existing geographic row identities and route data use this rounded flat scale. */
export const LEGACY_LOCAL_METERS_PER_DEGREE = 111_320;
type Point = readonly [number, number];

/** Local flat approximation; callers can retain legacy scales for existing route data. */
export function localMetricProjection(
  [lng0, lat0]: Point,
  { latitude = lat0, east = METERS_PER_DEGREE, north = METERS_PER_DEGREE } = {},
) {
  const kx = east * Math.cos((latitude * Math.PI) / 180);
  return {
    to: (p: readonly number[]): [number, number] => [(p[0]! - lng0) * kx, (p[1]! - lat0) * north],
    from: ([x, y]: Point): [number, number] => [lng0 + x / kx, lat0 + y / north],
  };
}

/** Even–odd containment of an outer ring and holes; boundary follows the ray crossing rule. */
export function pointInPolygon([x, y]: Point, polygon: readonly (readonly Point[])[]): boolean {
  let hit = false;
  for (const ring of polygon)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i]!,
        [bx, by] = ring[j]!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
    }
  return hit;
}

/** Whether two outlines have ground in common; a side or a corner that they share is none. */
export function ringsOverlap(a: readonly Point[], b: readonly Point[]): boolean {
  const turn = (p: Point, q: Point, r: Point) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  const crossed = a.some((p, i) => {
    const q = a[(i + 1) % a.length]!;
    return b.some((r, j) => {
      const s = b[(j + 1) % b.length]!;
      return turn(p, q, r) * turn(p, q, s) < 0 && turn(r, s, p) * turn(r, s, q) < 0;
    });
  });
  const within = (ring: readonly Point[], other: readonly Point[]) =>
    ring.some(
      (p) => !other.some((q) => q[0] === p[0] && q[1] === p[1]) && pointInPolygon(p, [other]),
    );
  return crossed || within(a, b) || within(b, a);
}
