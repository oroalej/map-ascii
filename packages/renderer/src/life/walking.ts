import { WALK_LANE, WALK_PACE, WALK_TURN } from './config';
import { LifeLine } from './geometry';
import type { Mover } from './simulate';

/**
 * How walkers carry themselves along a line: where on its width they keep, how they pick up and
 * lose speed, and how their facing follows a bend. Every trait is derived from values a walker
 * already has, so none of this draws from a random stream.
 */

/** A walker's own number in 0–1 for one purpose, stable for life. */
const trait = (m: Mover, scale: number): number =>
  (((m.group?.[0]?.umbrella ?? 0) + m.rank * 1.6180339) * scale) % 1;

/**
 * Where a walker likes to keep on a line `width` m wide, m right of its middle: mostly to the
 * right, some to the left, drifting a little as they go. A group keeps all its members on the
 * line, side by side about its middle when there is only just room.
 */
export function homeOffset(m: Mover, width: number): number {
  let left = 0,
    right = 0;
  if (m.group)
    for (const w of m.group) {
      left = Math.min(left, w.lateral);
      right = Math.max(right, w.lateral);
    }
  const room = Math.max(0, width / 2 - WALK_LANE.margin);
  const middle = -(left + right) / 2;
  const half = Math.min(WALK_LANE.reach, room - (right - left) / 2);
  if (half <= 0) return Math.max(-room, Math.min(room, middle));
  const u = trait(m, 5557.31);
  const { rightShare } = WALK_LANE;
  const side =
    u < rightShare
      ? 0.15 + (0.75 * u) / rightShare
      : -(0.1 + (0.5 * (u - rightShare)) / (1 - rightShare));
  const drift =
    WALK_LANE.drift * Math.sin((m.walked ?? 0) / WALK_LANE.driftM + trait(m, 911.7) * 2 * Math.PI);
  return middle + half * Math.max(-1, Math.min(1, side + drift));
}

/** Sideways metres toward `target` while walking `forward` m: gently, never as a side step. */
export function lateralStep(
  offset: number,
  target: number,
  forward: number,
  restore: number = WALK_LANE.restore,
): number {
  const gap = target - offset;
  const most = WALK_LANE.slope * forward;
  return Math.max(-most, Math.min(most, gap * Math.min(1, restore * forward)));
}

/** A person's pace just now, as a share of their own: it wavers slowly as they walk. */
export const paceShare = (m: Mover): number =>
  1 -
  WALK_PACE.waver *
    (0.5 + 0.5 * Math.sin((m.walked ?? 0) / WALK_PACE.waverM + trait(m, 3571.9) * 2 * Math.PI));

/** The next speed, m/s, on the way from `v` to `target`. */
export const easeSpeed = (
  v: number,
  target: number,
  dt: number,
  accel: number = WALK_PACE.accel,
) => (v < target ? Math.min(target, v + accel * dt) : Math.max(target, v - WALK_PACE.brake * dt));

/** The signed angle from one heading to another, radians, clockwise on screen. */
export const headingTurn = (fx: number, fy: number, tx: number, ty: number): number =>
  Math.atan2(fx * ty - fy * tx, fx * tx + fy * ty);

/** An angle within half a turn either way. */
export const wrapTurn = (a: number): number =>
  a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a;

/** What is left of a bend after walking `forward` m: a step or two brings a walker round. */
export function easeBend(m: Mover, forward: number): number | undefined {
  const bend = m.bend;
  if (!bend || forward <= 0) return bend || undefined;
  // Companions swing round their leader no faster than they could walk it.
  const most = ((m.group?.length ?? 1) > 1 ? WALK_TURN.groupRadPerM : Infinity) * forward;
  const next = bend - Math.max(-most, Math.min(most, bend * Math.min(1, WALK_TURN.perM * forward)));
  return Math.abs(next) < WALK_TURN.done ? undefined : next;
}

/** The way a walker and their company face: held by a moment, or still coming round a bend. */
export function walkerFacing(m: Mover): { hx: number; hy: number } {
  if (m.momentFacing || !m.bend) return m.momentFacing ?? m;
  const c = Math.cos(m.bend),
    s = Math.sin(m.bend);
  return { hx: m.hx * c - m.hy * s, hy: m.hx * s + m.hy * c };
}

/**
 * How likely a walker is to take a way on whose heading makes this cosine with theirs: mostly
 * straight ahead, often a turn, and rarely sharply back.
 */
export const exitWeight = (cos: number): number =>
  cos >= 0 ? 0.3 + 0.7 * cos * cos : 0.02 + 0.28 * (1 + cos) * (1 + cos);

/** Whether a line is somewhere to linger rather than a way through. */
export const strolling = (kind: number | undefined): boolean => kind === LifeLine.plaza;

/** A copy of `walkerFacing`, for keeping while the walker's own heading changes. */
export const facingNow = (m: Mover): { hx: number; hy: number } => {
  const { hx, hy } = walkerFacing(m);
  return { hx, hy };
};
