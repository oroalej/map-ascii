/** People waiting for something look about now and then, rather than stand like statues. */
import { GLANCE } from './config';
import { traitShare } from './gatherer-motion';

/**
 * How far to the side someone waiting looks at `clock`, radians, mostly 0. Read from their `rank`
 * and the world clock, so it needs no state and every tile agrees.
 */
export function glanceAngle(rank: number, clock: number): number {
  const { every, chance, seconds, angle } = GLANCE;
  const spell = every[0] + (every[1] - every[0]) * traitShare(rank, 31);
  const at = clock / spell + traitShare(rank, 32);
  const k = Math.floor(at);
  if (traitShare(rank, 40 + 3 * k) >= chance) return 0;
  const u = traitShare(rank, 41 + 3 * k);
  if ((at - k) * spell > seconds[0] + (seconds[1] - seconds[0]) * u) return 0;
  const side = 2 * traitShare(rank, 42 + 3 * k) - 1;
  return Math.sign(side) * (angle[0] + (angle[1] - angle[0]) * Math.abs(side));
}
