/**
 * Where someone stands in a junction while a street drives past them (life/enforcers.ts): as near to
 * its middle as nobody comes too close. No place is right for every junction, as those who turn left
 * cut across the middle, so it goes by the ways its vehicles take. Places are in meters.
 */
import type { Body, Point } from './occupancy';

export const SPOT = {
  /** How near a hull drives past whoever stands there, m: at the very least, and better so far off. */
  least: 0.65,
  better: 1.1,
  /** How far apart the places are that are looked at, m. */
  apart: 0.6,
  /** What it costs to stand a meter off the middle, to walk one, and to have them drive by one closer. */
  off: 0.5,
  walk: 0.3,
  close: 8,
  /** And to be closer than `least`, or to have to walk round a vehicle that stands in between. */
  never: 60,
  round: 12,
  /** Of the ways of a street the last so many are remembered. */
  ways: 24,
} as const;

/** How far it is from someone to a vehicle's hull, m; 0 inside it. */
export function hullGap({ x, y }: Point, b: Body): number {
  const dx = x - b.x,
    dy = y - b.y;
  const along = Math.abs(dx * b.hx + dy * b.hy) - b.length / 2,
    across = Math.abs(dy * b.hx - dx * b.hy) - b.width / 2;
  if (along <= 0 && across <= 0) return 0;
  return Math.hypot(Math.max(0, along), Math.max(0, across));
}
/** And to the nearest of several; `enough`: nobody asks how much closer it is than that. */
export function gapTo(at: Point, bodies: Iterable<Body>, enough = 0): number {
  let least = Infinity;
  for (const body of bodies) {
    const gap = hullGap(at, body);
    if (gap >= least) continue;
    least = gap;
    if (least <= enough) break;
  }
  return least;
}

/** Whether someone who goes straight there would walk into one of them. */
export function runsInto(from: Point, to: Point, bodies: readonly Body[], room: number): boolean {
  const far = Math.hypot(to.x - from.x, to.y - from.y),
    steps = Math.ceil(2 * far);
  for (let i = 1; i <= steps; i++) {
    const at = {
      x: from.x + ((to.x - from.x) * i) / steps,
      y: from.y + ((to.y - from.y) * i) / steps,
    };
    if (bodies.some((body) => hullGap(at, body) < Math.min(room, hullGap(from, body)))) return true;
  }
  return false;
}

/** The ways vehicles were seen to take through a junction, each as the hulls of one after the other. */
export class Ways {
  private readonly known = new Map<string, readonly Body[]>();
  /** The latest way of those that go by `key`; one that isn't settled to its end replaces none. */
  note(key: string, way: readonly Body[]) {
    const before = this.known.get(key);
    if (before && before.length > way.length) return;
    this.known.delete(key);
    this.known.set(key, way);
    if (this.known.size <= SPOT.ways) return;
    const [oldest] = this.known.keys();
    this.known.delete(oldest!);
  }
  *bodies(): Generator<Body> {
    for (const way of this.known.values()) yield* way;
  }
}

/**
 * The best place to stand within `reach` m of the `middle` for whoever is at `from`: clear of the
 * hulls of those who `pass`, and of those who `stand`. `fits` says whether anyone may stand there.
 */
export function spotIn(
  { middle, reach, from }: { middle: Point; reach: number; from: Point },
  pass: readonly Body[],
  stand: readonly Body[],
  fits: (at: Point) => boolean,
): Point {
  const { least, better, apart, off, walk, close, never, round } = SPOT;
  const places: { at: Point; cost: number }[] = [];
  const add = (at: Point, far = Math.hypot(at.x - middle.x, at.y - middle.y)) =>
    places.push({ at, cost: off * far + walk * Math.hypot(at.x - from.x, at.y - from.y) });
  const steps = Math.floor(reach / apart);
  for (let i = -steps; i <= steps; i++)
    for (let j = -steps; j <= steps; j++) {
      const far = apart * Math.hypot(i, j);
      if (far <= reach) add({ x: middle.x + i * apart, y: middle.y + j * apart }, far);
    }
  // Whoever stands well needn't go anywhere.
  if (Math.hypot(from.x - middle.x, from.y - middle.y) <= reach) add({ x: from.x, y: from.y });
  places.sort((a, b) => a.cost - b.cost);
  let best = middle,
    lowest = Infinity;
  for (const { at, cost } of places) {
    // Each of the others is further off than this one is dear.
    if (cost >= lowest) break;
    const gap = Math.min(gapTo(at, pass), gapTo(at, stand));
    let dear = cost + close * Math.max(0, better - gap) + (gap < least ? never : 0);
    if (dear >= lowest) continue;
    if (runsInto(from, at, stand, least)) dear += round;
    if (dear >= lowest || !fits(at)) continue;
    [best, lowest] = [at, dear];
  }
  return best;
}
