import { TURN_AROUND, WALK_TURN } from './config';
import type { Mover } from './simulate';
import { easeBend, facingNow, headingTurn, walkerFacing } from './walking';

/** Detach mutable member slots so a rejected heading trial can restore them exactly. */
export const snapshotMover = (m: Mover): Mover =>
  m.group ? { ...m, group: m.group.map((w) => ({ ...w })) } : { ...m };

/** Preserve the live array/member identities used by inspection and scene ownership. */
export function restoreMover(m: Mover, before: Mover) {
  const group = m.group;
  for (const key in m) if (!(key in before)) (m as Record<string, unknown>)[key] = undefined;
  Object.assign(m, before);
  if (group && before.group) {
    before.group.forEach((w, i) => Object.assign(group[i]!, w));
    m.group = group;
  }
}

/** Change a group's frame without swapping the members' world positions. */
export function faceGroup(m: Mover, hx: number, hy: number, previous = walkerFacing(m)) {
  for (const w of m.group ?? []) {
    const x = -previous.hy * w.lateral - previous.hx * w.back;
    const y = previous.hx * w.lateral - previous.hy * w.back;
    w.lateral = -hy * x + hx * y;
    w.back = -hx * x - hy * y;
  }
  if (m.momentFacing) m.momentFacing = undefined;
  if (m.bend) m.bend = undefined;
  m.hx = hx;
  m.hy = hy;
}

/**
 * The way someone faces partway through turning round (`Mover.turning`): from the facing they
 * turned from to their walking heading, the long way round by their right.
 */
export function turningFacing(
  turning: NonNullable<Mover['turning']>,
  to: { hx: number; hy: number },
): { hx: number; hy: number } {
  const done = 1 - Math.max(0, turning.left) / TURN_AROUND.seconds;
  let angle = Math.atan2(
    turning.hx * to.hy - turning.hy * to.hx,
    turning.hx * to.hx + turning.hy * to.hy,
  );
  if (Math.abs(angle) > Math.PI - 1e-6) angle = Math.PI;
  const a = angle * done;
  const c = Math.cos(a),
    s = Math.sin(a);
  return { hx: turning.hx * c - turning.hy * s, hy: turning.hx * s + turning.hy * c };
}

/** Whether someone turning has too far to go to walk on meanwhile. */
export const turnsSharply = (m: Mover): boolean =>
  !!m.turning && Math.abs(headingTurn(m.turning.hx, m.turning.hy, m.hx, m.hy)) > WALK_TURN.onSpot;

/**
 * Head along `hx, hy` from here, without anyone's facing snapping round to it: what is left of a
 * turn after walking `forward` m stays a bend, for the body as well as the drawing. One too sharp
 * to walk round is made on the spot (`Mover.turning`). A company, who would sweep round their leader
 * in a bend, only look the new way by and by. The guard still admits the pose.
 */
export function headFor(m: Mover, hx: number, hy: number, forward = 0) {
  const { turning } = m;
  const from = turning ? turningFacing(turning, m) : facingNow(m);
  const angle = headingTurn(hx, hy, from.hx, from.hy);
  if (!turning && Math.abs(angle) < WALK_TURN.done) return faceGroup(m, hx, hy);
  if (turning || (m.group?.length ?? 1) > 1 || Math.abs(angle) > WALK_TURN.onSpot) {
    faceGroup(m, hx, hy);
    m.turning = { ...from, left: TURN_AROUND.seconds };
    return;
  }
  m.bend = angle;
  const left = easeBend(m, forward) ?? 0;
  const c = Math.cos(left),
    s = Math.sin(left);
  faceGroup(m, hx * c - hy * s, hx * s + hy * c, from);
  m.hx = hx;
  m.hy = hy;
  m.bend = left || undefined;
}
