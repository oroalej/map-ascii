/** Places on the ground along a parade's route, and how far along it any place is. */
import { localMetricProjection, type StreetRoute } from '@atlas/shared';
import type { FestiveFrame, LngLat } from '../types';
import { lineOf } from './track';

const frames = new WeakMap<StreetRoute, ReturnType<typeof localMetricProjection>>();
function frameOf(route: StreetRoute) {
  let frame = frames.get(route);
  if (!frame) frames.set(route, (frame = localMetricProjection(route.route[0]!)));
  return frame;
}

/** `s` m along a route and `off` m left of its line. */
export function placeOn(route: StreetRoute, s: number, off = 0): LngLat {
  const { x, y, hx, hy } = lineOf(route).at(s);
  return frameOf(route).from([x - hy * off, y + hx * off]);
}

/** How far along a route a place is, how far off its line, and how far its edge is there, m. */
export function nearest(route: StreetRoute, at: LngLat) {
  const [x, y] = frameOf(route).to([at[0], at[1]]);
  const { points, along } = lineOf(route);
  let best = { s: 0, off: Infinity, segment: 0 };
  for (let i = 1; i < points.length; i++) {
    const [[ax, ay], [bx, by]] = [points[i - 1]!, points[i]!];
    const [dx, dy] = [bx - ax, by - ay];
    const long = dx * dx + dy * dy;
    if (!long) continue;
    const share = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long));
    const off = Math.hypot(ax + dx * share - x, ay + dy * share - y);
    if (off < best.off) best = { s: along[i - 1]! + share * Math.sqrt(long), off, segment: i - 1 };
  }
  const { width_m, verge_m } = route.segments[best.segment]!;
  return { ...best, half: width_m / 2, verge: verge_m };
}

/** What of the route is on the screen, more or less: its middle there, and how far that reaches, m. */
export function viewOn(route: StreetRoute, [west, south, east, north]: FestiveFrame['bounds']) {
  const [left, top] = frameOf(route).to([west, north]);
  const [right, bottom] = frameOf(route).to([east, south]);
  const { s, half, verge } = nearest(route, [(west + east) / 2, (south + north) / 2]);
  return { s, half, verge, reach: Math.min(right - left, top - bottom) / 2 };
}
