import type { Kinematics } from './config';

/** Target acceleration is bounded; safety caps can require emergency braking. */
export function nextSpeed(
  v: number,
  target: number,
  cap: number,
  k: Kinematics,
  pm: number,
  dt: number,
  accel = k.accel,
): number {
  const next =
    target >= v
      ? Math.min(target, v + accel * pm * dt)
      : Math.max(target, v - k.maxBrake * pm * dt);
  return Math.max(0, Math.min(next, cap));
}

/** Speed from which comfortable braking reaches `lead` within `gap`, in tile units. */
export const approach = (gap: number, lead: number, brake: number): number =>
  // Sub-nanounit cursor residue is a reached stop, not a request to accelerate forever.
  Math.sqrt(lead * lead + 2 * brake * (gap > 1e-9 ? gap : 0));

/** Seconds over which braking lets go at the end of a stop. */
const RELEASE_SECONDS = 0.6;
/** Below this speed, m/s, a stop finishes at a creep instead of trailing off for ever. */
const SETTLE_MPS = 0.05;

/**
 * `approach` with the brake let off towards the end: never faster than it and never braking harder
 * than `brake`, which is why it starts a little earlier. `pm` is the frame's units per metre.
 */
export function settle(gap: number, lead: number, brake: number, pm: number): number {
  const limit = approach(gap, lead, brake),
    soft = brake * RELEASE_SECONDS;
  return Math.min(limit, Math.max(SETTLE_MPS * pm, approach(gap, lead + soft, brake) - soft));
}

/** Stopping reach including clearance and optional integration/selection allowance.
 * All distances, speed and braking must use the same metric or tile frame. */
export const stoppingReach = (
  velocity: number,
  brake: number,
  clearance: number,
  allowance = 0,
): number => (velocity * velocity) / (2 * brake) + clearance + allowance;

/** Approach a stop while retaining its lead speed and caller-specific integration allowance. */
export const stopBefore = (
  distance: number,
  lead: number,
  brake: number,
  clearance = 0,
  allowance = 0,
): number => approach(Math.max(0, distance - clearance - allowance), lead, brake);

export type MotionLimit = { target: number; cap: number };
