import { DRIVER, BOAT_DRIFT } from './config';
import { isUrgent } from './emergency';
import type { Mover } from './simulate';

const HEADWAY_SALT = 5323.271;
const GAP_SALT = 2657.893;
const LAUNCH_SALT = 9241.537;
const BRAKE_SALT = 4507.619;
const REACTION_SALT = 6833.417;
const DRIFT_SALT = 1949.337;
const EAGER_SALT = 7411.283;
const PERIOD_SALT = 8269.451;
const PHASE_SALT = 3089.683;
const UNIT = [0, 1] as const;

/** A stable place in `range`; rank 0, the plain resident, sits in the middle of each. */
function share(m: Mover, range: readonly [number, number], salt: number): number {
  const value = m.rank * salt + 0.5;
  return range[0] + (range[1] - range[0]) * (value - Math.floor(value));
}

/**
 * Drivers are read from `rank`, which already follows a mover through snapshots, seams and
 * adoption, so a temperament needs no state and no random draws. Emergency runs have none.
 */
export const hasTemperament = (m: Mover): boolean =>
  m.kind === 'vehicle' && !!m.vehicle && !isUrgent(m);

/** Extra following time, s, on top of the shared headway. Most drivers keep close to it. */
export const extraHeadway = (m: Mover): number =>
  DRIVER.headway * share(m, UNIT, HEADWAY_SALT) ** 2;
/** Extra standing gap, m, over the physical one. Never none, so a pass always has room to begin. */
export const extraGap = (m: Mover): number =>
  DRIVER.gap[0] + (DRIVER.gap[1] - DRIVER.gap[0]) * share(m, UNIT, GAP_SALT) ** 2;
/** Road that must open ahead of a standing vehicle before its driver moves off, m. */
export const moveOffRoom = (m: Mover): number => share(m, DRIVER.moveOff, REACTION_SALT);
/** Seconds the first driver at a line takes to answer a green light. */
export const greenReaction = (m: Mover): number => share(m, DRIVER.green, REACTION_SALT);
/** Share of the craft's comfortable braking this driver uses. */
export const brakeShare = (m: Mover): number => share(m, DRIVER.brake, BRAKE_SALT);

/** How long this driver puts up with someone slower ahead, as a share of what is usual. */
export const eagerness = (m: Mover): number => share(m, DRIVER.eager, EAGER_SALT);

/** Share of the craft's acceleration this driver uses once moving. */
export const accelShare = (m: Mover): number =>
  share(m, DRIVER.accel[m.vehicle!] ?? DRIVER.accel.default!, LAUNCH_SALT);

/** Acceleration at `v` m/s, m/s²: it builds in from a standstill, up to the driver's own share. */
export function launchAccel(m: Mover, accel: number, v: number): number {
  const built = DRIVER.launch.from + (1 - DRIVER.launch.from) * Math.min(1, v / DRIVER.launch.full);
  return accel * accelShare(m) * built;
}

/**
 * Slow variation of a mover's cruising pace, as a factor just under 1. It is a function of the
 * world clock, so tiles agree on it and it cannot drift apart. A parabola stands in for the sine.
 */
export function paceDrift(m: Mover, clock: number): number {
  const { depth, seconds } = m.kind === 'boat' ? BOAT_DRIFT : DRIVER.drift;
  const at = clock / share(m, seconds, PERIOD_SALT) + share(m, UNIT, PHASE_SALT);
  const turn = 2 * (at - Math.floor(at));
  const half = turn < 1 ? turn : turn - 1;
  const arc = 2 * half * (1 - half);
  return 1 - share(m, depth, DRIFT_SALT) * (turn < 1 ? 0.5 + arc : 0.5 - arc);
}
