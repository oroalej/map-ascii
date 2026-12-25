/**
 * How a long vehicle takes a tight right turn (SPEC.md §4 "Wide turns"). Kept in its lane it would
 * have to spin on the spot, so it first moves over to the left, goes round in a wider curve, and is
 * back in its lane a few metres down the next street.
 */
import { cornerPose, type Corner, type Pose } from './curves';

export const WIDE_TURN = {
  /** Vehicles at least so long do, m. */
  from: 7.5,
  /** They want a turn this wide, as a share of the tightest they drive elsewhere. */
  radius: 0.65,
  /** And one to the left is no tighter than this share of it (`leftReach` in tile/corners.ts). */
  left: 0.9,
  /** So far over at most, m, also where a street has more lanes one way. */
  most: 2.5,
  /** So far over the middle of a street that others come down: in the one it leaves, and the next. */
  over: { in: 0.8, out: 2 },
  /** Tried in so many steps on its own side, and as many over the middle. */
  steps: 4,
  /** It moves over within this many metres at least, and this gently, or a little less so. */
  ease: { least: 8, slope: 0.2, steepest: 0.25 },
  /** Of a street, only so much is for one turn. */
  share: 0.6,
} as const;

/** How far left of its lane one goes round, m, along how much of either street, and how wide. */
export type WideTurn = {
  in: number;
  out: number;
  /** The way it keeps that far over before the corner and after it, and moves over in, m. */
  holdIn: number;
  easeIn: number;
  holdOut: number;
  easeOut: number;
  /** How far its curve runs on the middle of the road, tile units. */
  reach: number;
};

/** How much room there is to move over to the left: on its own side, and over the middle. */
export function roomLeft(base: number, width: number, road: number, oneway: boolean, over: number) {
  const edge = Math.max(0, base + road / 2 - width / 2 - 0.3);
  const own = Math.min(WIDE_TURN.most, oneway ? edge : Math.max(0, base - width / 2));
  return { own, over: oneway ? 0 : Math.max(0, Math.min(WIDE_TURN.most, edge, base - width / 2 + over) - own) }; // prettier-ignore
}

/** In how many metres one moves `by` over, if `room` metres are enough for that. */
export function easeOver(by: number, room: number): number | undefined {
  const { least, slope, steepest } = WIDE_TURN.ease;
  const length = Math.min(room, Math.max(least, (1.5 * by) / slope));
  return by <= 0 ? 0 : length > 0 && (1.5 * by) / length <= steepest ? length : undefined;
}

/**
 * How far left a body reaches over each metre of the street it turns out of, back from the corner,
 * and of the one it turns into, on from there: m right of the middle, its own way. Infinity where it
 * doesn't get, or nobody else waits. `least` is the furthest left of them all.
 */
export type Swept = { left: Float32Array; least: number };
export type TurnSweep = { in: Swept; out: Swept };

/** Metres of either street looked at. */
const SWEPT = 40;
/** Steps of the way round, and of the way there and on. */
const STEPS = 24;

export function sweepOf(
  turn: { x: number; y: number; ux: number; uy: number; wx: number; wy: number; halfIn: number; halfOut: number }, // prettier-ignore
  corner: Corner,
  wide: WideTurn | undefined,
  length: number,
  width: number,
  pm: number,
): TurnSweep {
  const swept = (): Swept => ({ left: new Float32Array(SWEPT).fill(Infinity), least: Infinity });
  const sweep = { in: swept(), out: swept() };
  // Inside the junction itself its own rules hold.
  const nearIn = turn.halfOut + 0.5,
    nearOut = turn.halfIn + 0.5;
  const add = (to: Swept, near: number, along: number, side: number) => {
    const i = Math.round(along);
    if (along < near || i >= SWEPT) return;
    to.left[i] = Math.min(to.left[i]!, side);
    to.least = Math.min(to.least, side);
  };
  const pose: Pose = { x: 0, y: 0, hx: 0, hy: 0 };
  const sample = () => {
    for (const along of [length / 2, length / 4, 0, -length / 4, -length / 2]) {
      const x = (pose.x - turn.x) / pm + pose.hx * along + (pose.hy * width) / 2,
        y = (pose.y - turn.y) / pm + pose.hy * along - (pose.hx * width) / 2;
      add(sweep.in, nearIn, -(x * turn.ux + y * turn.uy), y * turn.ux - x * turn.uy);
      add(sweep.out, nearOut, x * turn.wx + y * turn.wy, y * turn.wx - x * turn.wy);
    }
  };
  for (let i = 0; i <= STEPS; i++) {
    const at = -corner.before + ((corner.before + corner.after) * i) / STEPS;
    cornerPose(corner, at, corner.beside, pose);
    sample();
  }
  // Moving over before the corner, and back after it.
  for (const [ux, uy, way, from, shift, by, ease] of [
    [turn.ux, turn.uy, -1, corner.before, corner.shiftIn, wide?.in ?? 0, wide?.easeIn ?? 0],
    [turn.wx, turn.wy, 1, corner.after, corner.shiftOut, wide?.out ?? 0, wide?.easeOut ?? 0],
  ] as const) {
    const reach = Math.max(length / 2, ease);
    for (let i = 1; i <= STEPS; i++) {
      const far = (reach * i) / STEPS,
        u = ease ? Math.min(1, far / ease) : 1;
      const side = shift + (corner.beside + by * (1 - (1 + 2 * u) * (1 - u) ** 2) * pm);
      const along = way * (from + far * pm);
      pose.x = turn.x + ux * along - uy * side;
      pose.y = turn.y + uy * along + ux * side;
      pose.hx = ux;
      pose.hy = uy;
      sample();
    }
  }
  return sweep;
}
