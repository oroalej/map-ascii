/**
 * Where people come out of their houses when somebody on the street calls: a doorstep for each house
 * from which the open ground leads there, whether or not a mapped walk passes it.
 */
import { homely } from './errands';
import type { FreeGround } from './free-ground';
import type { LifeGeometry } from './geometry';
import type { Point } from './occupancy';

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const scaled = ({ x, y }: Point, by: number): Point => ({ x: x * by, y: y * by });

/**
 * The doorsteps of the houses and the larger buildings that can be reached, the nearest first: each
 * where it is nearest to the middle of `ground`. Places are in meters of the tile, and `open` says
 * whether someone could stand there.
 */
export function doorsNear(
  geo: LifeGeometry,
  perMeter: number,
  ground: FreeGround,
  open: (at: Point) => boolean,
): Point[] {
  const doors: { at: Point; way: number }[] = [];
  const { middle, reach } = ground;
  for (const { kind, rings, water, seating } of geo.areas ?? []) {
    const ring = rings[0];
    if (kind !== 'blocked' || water || seating || !ring || ring.length < 3) continue;
    if (!ring.some((p) => dist(scaled(p, 1 / perMeter), middle) < reach)) continue;
    if (!homely(ring, perMeter, Infinity)) continue;
    let best: { at: Point; way: number } | undefined;
    ring.forEach((p, i) => {
      const a = scaled(p, 1 / perMeter),
        b = scaled(ring[(i + 1) % ring.length]!, 1 / perMeter);
      const length = dist(a, b);
      if (length < 2) return;
      for (const side of [-1.1, 1.1]) {
        const at = {
          x: (a.x + b.x) / 2 - (side * (b.y - a.y)) / length,
          y: (a.y + b.y) / 2 + (side * (b.x - a.x)) / length,
        };
        const way = ground.way(at);
        if (way < (best?.way ?? Infinity) && open(at)) best = { at, way };
      }
    });
    // A wall between two houses has one door.
    if (best && !doors.some(({ at }) => dist(at, best!.at) < 2)) doors.push(best);
  }
  return doors.sort((a, b) => a.way - b.way).map(({ at }) => at);
}
