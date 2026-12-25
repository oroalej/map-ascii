/** The way of a procession: where along it its images are, and how those who carry them surge. */
import { localMetricProjection, type StreetRoute } from '@atlas/shared';
import { formationLayout } from '../../life/formation-layout';
import { routePolyline } from '../../life/procession';
import { ProcessionGlyph } from '../../life/procession-glyphs';
import { clamp, ease } from '../../scenes/stage';
import type { LngLat } from '../types';

export type OnWay = {
  at: LngLat;
  /** How far along, m, and which way it goes there, radians clockwise from east. */
  s: number;
  angle: number;
  /** From the middle of the street to where the houses begin, m, left and right. */
  sides: readonly [number, number];
};

function build(route: StreetRoute) {
  const frame = localMetricProjection(route.route[0]!);
  const line = routePolyline(route.route.map(frame.to));
  const length = line.along.at(-1)!;
  const after = (s: number, aside = 0): OnWay => {
    const { x, y, hx, hy, index } = line.at(s);
    const { width_m, verge_m } = route.segments[index]!;
    return {
      at: frame.from([x + hy * aside, y - hx * aside]),
      s,
      angle: Math.atan2(-hy, hx),
      sides: [width_m / 2 + (verge_m?.left ?? 0), width_m / 2 + (verge_m?.right ?? 0)],
    };
  };
  return {
    length,
    /** So many m along it, and `aside` m to the right of its middle. */
    after,
    /** The place on it that is nearest to another, and how far that is off, m; more is to the right. */
    nearest([lng, lat]: LngLat) {
      const [x, y] = frame.to([lng, lat]);
      let [least, s, off] = [Infinity, 0, 0];
      for (let i = 1; i < line.points.length; i++) {
        const [a, b] = [line.points[i - 1]!, line.points[i]!];
        const long = line.along[i]! - line.along[i - 1]!;
        if (!long) continue;
        const [hx, hy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
        const on = clamp((x - a[0]) * hx + (y - a[1]) * hy, 0, long);
        const apart = Math.hypot(x - a[0] - hx * on, y - a[1] - hy * on);
        if (apart >= least) continue;
        least = apart;
        s = line.along[i - 1]! + on;
        off = apart * ((x - a[0]) * hy - (y - a[1]) * hx < 0 ? -1 : 1);
      }
      return { s, off };
    },
  };
}
const ways = new WeakMap<StreetRoute, ReturnType<typeof build>>();
export type Way = ReturnType<typeof build>;
export function wayOf(route: StreetRoute): Way {
  let way = ways.get(route);
  if (!way) ways.set(route, (way = build(route)));
  return way;
}

/** An image on its way; or how much farther it would have got, m, had it not come to its church. */
export type Carried = OnWay & { past: number };
/** How far apart those stand that have been set down there, m. */
const ASIDE = 9;
/** Where the images of a procession are at a point of it, the first one first; those that arrived wait. */
export function imagesOf(route: StreetRoute, progress: number): Carried[] {
  const layout = formationLayout(route);
  const way = wayOf(route);
  const front = layout.head(progress);
  const all = layout.actors.filter(({ glyph }) => glyph === ProcessionGlyph.andas);
  return all.flatMap(({ back }, n) => {
    const s = front - back;
    if (s < 0) return [];
    const past = Math.max(0, s - way.length);
    const aside = past ? (n - (all.length - 1) / 2) * ASIDE : 0;
    return [{ ...way.after(Math.min(s, way.length), aside), past }];
  });
}

/** A push, s: they throw themselves forward, stand, and are pressed back; and how far, m. */
const PUSH = { every: 7.5, rush: 1.3, stands: 3.2, far: 2.6 } as const;
/**
 * How the `n`th image is thrown about, m along and to the right of its way, and radians it is turned;
 * less in the rain, 0-1, on a wet street.
 */
export function shoved(time: number, n: number, rain = 0) {
  const at = (((time + n * 3.1) % PUSH.every) + PUSH.every) % PUSH.every;
  const along = (1 - 0.35 * rain) * PUSH.far * (ease(0, PUSH.rush, at) - ease(PUSH.stands, PUSH.every, at)) - ((1 - 0.35 * rain) * PUSH.far) / 2; // prettier-ignore
  const aside = 0.75 * Math.sin(time * 0.83 + n * 2) + 0.35 * Math.sin(time * 1.9 + n);
  return { along, aside, turned: 0.13 * Math.sin(time * 0.83 + n * 2 + 0.9) };
}
