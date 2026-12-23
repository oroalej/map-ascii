/**
 * Vehicles and boats coming about where their road or water ends. Their place in the traffic is the
 * far side from the moment they turn, as it is checked and kept clear, and they pull away from
 * there. Only the drawing takes its time: it swings them round in an arc to wherever they are.
 */
import { SWING } from './config';
import type { Pose } from './curves';

export type Swing = Pose & {
  /** Seconds left, of how many. */
  left: number;
  seconds: number;
  /** The way round: -1 by the left, 1 by the right. */
  side: 1 | -1;
};

/** The angle a turn from one pose to another takes by a side, radians. */
function angleBy(from: Pose, to: Pose, side: 1 | -1): number {
  const angle =
    side * Math.atan2(from.hx * to.hy - from.hy * to.hx, from.hx * to.hx + from.hy * to.hy);
  return angle < 0 ? angle + 2 * Math.PI : angle;
}

/** The swing between two poses a body can't just take, or undefined for an ordinary step. */
export function swingFrom(
  from: Pose,
  to: Pose,
  lengthM: number,
  perMeter: number,
): Swing | undefined {
  if (from.hx * to.hx + from.hy * to.hy > SWING.cos) return;
  // Farther than a body comes about in, it was moved.
  if (Math.hypot(to.x - from.x, to.y - from.y) > SWING.reach * perMeter) return;
  // Across to the other side of the road; on a lane of one track, by the left.
  const right = (to.y - from.y) * from.hx - (to.x - from.x) * from.hy;
  const ahead = angleBy(from, to, 1);
  const side =
    Math.abs(ahead - Math.PI) > SWING.about ? (ahead < Math.PI ? 1 : -1) : right > 0 ? 1 : -1;
  const seconds = ((SWING.seconds + SWING.perMeter * lengthM) * angleBy(from, to, side)) / Math.PI;
  const { x, y, hx, hy } = from;
  return { x, y, hx, hy, left: seconds, seconds, side };
}

/** Where a body partway through a swing is drawn on its way to `to`. */
export function swingPose(swing: Swing, to: Pose): Pose {
  const done = 1 - Math.max(0, swing.left) / swing.seconds;
  const u = done * done * (3 - 2 * done);
  const { x, y, hx, hy, side } = swing;
  const whole = angleBy(swing, to, side);
  const across = side * ((to.y - y) * hx - (to.x - x) * hy);
  const radius = Math.max(0, across) / 2;
  const at = (angle: number) => {
    const ahead = radius * Math.sin(angle),
      aside = side * radius * (1 - Math.cos(angle));
    return { x: x + hx * ahead - hy * aside, y: y + hy * ahead + hx * aside };
  };
  const now = at(whole * u),
    end = at(whole);
  const c = Math.cos(whole * u),
    s = side * Math.sin(whole * u);
  return {
    x: now.x + (to.x - end.x) * u,
    y: now.y + (to.y - end.y) * u,
    hx: hx * c - hy * s,
    hy: hx * s + hy * c,
  };
}
