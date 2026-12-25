/**
 * Where a light's reflection lies in the water (river/glints.ts): from the bank nearest to it
 * straight out, across the bank and not in the direction the light happens to stand in. So the paths
 * of all the lamps along a straight bank run beside each other. Meters here are east and north.
 */
import { localMetricProjection } from '@atlas/shared';
import type { LngLat } from '../wildlife/scene';
import type { Shore } from '../wildlife/shore';

export type Way = readonly [east: number, north: number];
/** A place on the water at its edge, or below a bridge, and the way out over the water from there. */
export type Outlet = {
  at: LngLat;
  way: Way;
  /** How far from the light it is, m, and how far the water goes on from there, up to `BANK.room`. */
  away: number;
  room: number;
};

export const BANK = {
  /** The first look for water round a light, m, and how much further each next one is. */
  first: 2,
  step: 4,
  /** How far into the water its edge is looked for from, m, or halfway over it. */
  deep: 4,
  /** How far to both sides of there the bank tells which way it runs, m. */
  beside: 9,
  /** How much of the water ahead matters, m. */
  room: 34,
} as const;
const WAYS: readonly Way[] = Array.from({ length: 16 }, (_, i) => [
  Math.cos((i * Math.PI) / 8),
  Math.sin((i * Math.PI) / 8),
]);

type Ground = (way: Way, ahead: number, aside?: number) => LngLat;
/** Places by how far they are from a light, one way and to the left of that. */
function groundAt(light: LngLat): Ground {
  const { from } = localMetricProjection([light[0], light[1]]);
  return ([x, y], ahead, aside = 0) => from([x * ahead - y * aside, y * ahead + x * aside]);
}

/** Roughly which way the nearest water is, and how far off some of it is: at the most `far` m. */
function nearest(shore: Shore, ground: Ground, far: number): { way: Way; off: number } | undefined {
  for (let off: number = BANK.first; off <= far; off += BANK.step) {
    let [x, y] = [0, 0];
    let some: Way | undefined;
    for (const way of WAYS)
      if (shore.wet(ground(way, off))) {
        x += way[0];
        y += way[1];
        some = way;
      }
    if (!some) continue;
    // The middle of all the ways that end in it, unless it is on more than one side.
    const long = Math.hypot(x, y);
    const middle: Way = long > 0.5 ? [x / long, y / long] : some;
    return { way: shore.wet(ground(middle, off)) ? middle : some, off };
  }
  return undefined;
}

/** The outlet of a light on land, if there is water within `far` m of it. */
export function outletFrom(shore: Shore, light: LngLat, far: number): Outlet | undefined {
  const ground = groundAt(light);
  const found = nearest(shore, ground, far);
  if (!found) return undefined;
  /** How far one way the water begins that is there `ahead`, and where it ends. */
  const water = (way: Way, ahead: number, aside = 0): [number, number] | undefined => {
    const reach = shore.reach(ground(way, ahead, aside), way, BANK.room);
    return reach && [ahead + reach[0], ahead + reach[1]];
  };
  const outlet = (way: Way, [from, to]: readonly [number, number]): Outlet | undefined => {
    const away = Math.max(0, from);
    return away > far ? undefined : { at: ground(way, away), way, away, room: to - away };
  };

  const { way, off } = found;
  const here = water(way, off);
  if (!here) return undefined;
  const deep = Math.min(BANK.deep, (here[1] - here[0]) / 2);
  const [left, right] = [BANK.beside, -BANK.beside].map((aside) =>
    water(way, here[0] + deep, aside),
  );
  // How much further away the bank is for each meter to the left; both sides count alike.
  const slopes: number[] = [];
  if (left) slopes.push((left[0] - here[0]) / BANK.beside);
  if (right) slopes.push((here[0] - right[0]) / BANK.beside);
  if (!slopes.length) return outlet(way, here);
  const slope = slopes.reduce((sum, one) => sum + one, 0) / slopes.length;
  // Where it runs round a corner, or away behind the light, it says nothing.
  if (Math.abs(slope) > 1) return outlet(way, here);
  const long = Math.hypot(1, slope);
  const [x, y] = way;
  const across: Way = [(x + y * slope) / long, (y - x * slope) / long];
  const there = water(across, here[0] / long + deep);
  return there ? outlet(across, there) : outlet(way, here);
}

/** The outlet of a light that stands over the water at `foot`, on the other side of it than `middle`. */
export function outletBelow(shore: Shore, foot: LngLat, middle?: LngLat): Outlet | undefined {
  let [x, y] = middle ? localMetricProjection([middle[0], middle[1]]).to(foot) : [0, 0];
  const long = Math.hypot(x, y);
  // What stands in the middle of the water by itself has its reflection right below it on the screen.
  [x, y] = long > 0.01 ? [x / long, y / long] : [0, -1];
  const reach = shore.reach(foot, [x, y], BANK.room);
  return reach && { at: foot, way: [x, y], away: 0, room: reach[1] };
}
