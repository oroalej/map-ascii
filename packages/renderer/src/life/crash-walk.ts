/**
 * The way somebody takes on foot round the vehicles that stand there (life/crash-scene.ts): nobody
 * walks through one. All in meters along the street and to the right of it (life/crash-street.ts).
 */
import type { Spot } from './crash-street';

/** What is walked round: how long and wide it is, and how it stands. */
export type Obstacle = Spot & { turn: number; long: number; wide: number };

const WALK = {
  /** So near to one nobody passes it, m, and so far from its corners they turn. */
  near: 0.24,
  round: 0.34,
  /** What it counts to be on the side of the traffic, by the m beyond `edge`. */
  beyond: 6,
} as const;

/** A place as the obstacle has it: ahead of its middle, and to its right. */
function within(spot: Spot, { along, right, turn }: Obstacle): [number, number] {
  const [x, y] = [spot.along - along, spot.right - right],
    [c, s] = [Math.cos(turn), Math.sin(turn)];
  return [x * c + y * s, y * c - x * s];
}
/** Whether the straight way from one place to another leads through it. */
function blocks(one: Obstacle, a: Spot, b: Spot): boolean {
  const [from, to] = [within(a, one), within(b, one)];
  let [enters, exits] = [0, 1];
  for (const [i, half] of [one.long / 2 + WALK.near, one.wide / 2 + WALK.near].entries()) {
    const by = to[i]! - from[i]!;
    if (Math.abs(by) < 1e-9) {
      if (Math.abs(from[i]!) >= half) return false;
      continue;
    }
    const [p, q] = [(-half - from[i]!) / by, (half - from[i]!) / by];
    enters = Math.max(enters, Math.min(p, q));
    exits = Math.min(exits, Math.max(p, q));
  }
  return exits - enters > 1e-6;
}
const cornersOf = ({ along, right, turn, long, wide }: Obstacle): Spot[] =>
  [1, -1].flatMap((x) =>
    [1, -1].map((y) => {
      const [ahead, aside] = [x * (long / 2 + WALK.round), y * (wide / 2 + WALK.round)],
        [c, s] = [Math.cos(turn), Math.sin(turn)];
      return { along: along + ahead * c - aside * s, right: right + ahead * s + aside * c };
    }),
  );

/**
 * The places to go by from one to another, that one included: round whatever stands between them, and
 * rather not farther to the left than `edge`, where the others drive. Straight on where there is no way.
 */
export function walkRound(from: Spot, to: Spot, all: readonly Obstacle[], edge: number): Spot[] {
  // Whoever starts or ends right beside one, or at it, may do so.
  const free = (a: Spot, b: Spot) => !all.some((one) => blocks(one, a, b));
  if (free(from, to)) return [to];
  const spots = [from, to, ...all.flatMap(cornersOf)];
  const far = spots.map(() => Infinity),
    by = spots.map(() => -1),
    done = new Set<number>();
  far[0] = 0;
  while (done.size < spots.length) {
    let next = -1;
    for (const i of spots.keys()) if (!done.has(i) && (next < 0 || far[i]! < far[next]!)) next = i;
    if (far[next] === Infinity) break;
    if (next === 1) {
      const way: Spot[] = [];
      for (let i = 1; i > 0; i = by[i]!) way.unshift(spots[i]!);
      return way;
    }
    done.add(next);
    const here = spots[next]!;
    for (const [i, there] of spots.entries()) {
      if (done.has(i) || !free(here, there)) continue;
      const long = Math.hypot(there.along - here.along, there.right - here.right),
        cost = far[next]! + long + WALK.beyond * Math.max(0, edge - there.right);
      if (cost < far[i]!) [far[i], by[i]] = [cost, next];
    }
  }
  return [to];
}
