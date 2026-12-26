/**
 * Which lane a driver wants on a street with several going its way (SPEC.md §4): everyone keeps to
 * the right, whoever is held up passes on the left and comes back, and before a turn they get into
 * the lane on that side.
 */
import { LANE } from './config';
import type { CraftType } from './vehicles';

/** The kinds that stay out of the others' way: big, slow, or stopping for passengers. */
const KEEPS_RIGHT: ReadonlySet<CraftType> = new Set([
  'tricycle',
  'jeepney',
  'bus',
  'truck',
  'bicycle',
  'pedicab',
  'garbagetruck',
  'dumptruck',
  'grader',
  'container',
]);

/**
 * Where a vehicle is born across its side of the road, 0 to 1, from an even `draw`: most of them on
 * the right, so few have to cross over where a one-way street begins or ends.
 */
export function bornLane(vehicle: CraftType, draw: number): number {
  const lane = Math.cbrt(draw);
  return KEEPS_RIGHT.has(vehicle) ? 0.8 + 0.2 * lane : lane;
}

/** The lane it drives in while nobody holds it up, of `count`, 0 the leftmost: never that one. */
export function homeLane(vehicle: CraftType, lane: number, count: number): number {
  if (KEEPS_RIGHT.has(vehicle)) return count - 1;
  return Math.max(Math.min(1, count - 1), laneIndex(lane, count));
}
export const laneIndex = (lane: number, count: number) =>
  Math.max(0, Math.min(count - 1, Math.floor(lane * count)));

/** How long a driver puts up with being held up, s. */
export const lanePatience = (vehicle: CraftType): number =>
  LANE.patience[vehicle] ?? LANE.patience.default!;

/** How fast one gets on behind a leader `gap` metres ahead, m/s, of the `wanted` it would do. */
export const laneFlow = (wanted: number, gap: number, lead: number): number =>
  Math.min(wanted, lead + Math.max(0, gap) / LANE.horizon);

/**
 * The lanes to change to now, the best first, from how one gets on in each (`flow`). `turning` is
 * the lane on the side of the turn ahead, once that is near enough to matter.
 */
export function lanesWanted(
  lane: number,
  home: number,
  flow: readonly number[],
  wanted: number,
  turning?: number,
): number[] {
  const here = flow[lane]!;
  const toward = (goal: number, lose: number) => {
    const next = lane + Math.sign(goal - lane);
    return next !== lane && flow[next]! >= here - lose ? [next] : [];
  };
  if (turning !== undefined) return toward(turning, LANE.turnLose);
  // Held up: on the left if there is a lane, on the right only where the left is no better.
  const passing =
    wanted - here < LANE.gain
      ? []
      : [lane - 1, lane + 1].filter((to) => (flow[to] ?? -Infinity) >= here + LANE.gain);
  return passing.length ? passing : lane < home ? toward(home, LANE.lose) : [];
}
