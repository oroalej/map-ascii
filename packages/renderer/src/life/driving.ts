import { isPedalled } from '@atlas/shared';
import { DRIVE } from './config';
import type { Mover } from './simulate';

export const RAIN_PACE_SALT = 7919.123;
export const RUSH_PACE_SALT = 3571.719;
const FOG_PACE_SALT = 6197.531;

/** Stable individual pace, independent of admission and route random streams. */
export function share(m: Mover, range: readonly [number, number], salt: number): number {
  const value = m.rank * salt;
  return range[0] + (range[1] - range[0]) * (value - Math.floor(value));
}

/** How much of its pace a driver keeps who is this blind, 0-1 (sight.ts). */
const foggyPace = (m: Mover, blind: number): number => {
  const { pace, pedalled } = DRIVE.fog;
  return 1 - blind * (1 - share(m, isPedalled(m.vehicle) ? pedalled : pace, FOG_PACE_SALT));
};

/** Seconds behind whoever is ahead for a driver this blind: they grow so that it only eases off. */
export const foggyHeadway = (headway: number, blind: number): number =>
  headway / (1 - blind * (1 - headway / DRIVE.fog.headway));

/** Cruise target in the mover's existing tile units per second; `blind` is `DriverSight.of`. */
export function cruise(m: Mover, wet: boolean, blind = 0): number {
  if (m.kind !== 'vehicle' || !m.vehicle) return m.speed;
  const pace = wet
    ? share(m, DRIVE.rain.pace, RAIN_PACE_SALT)
    : (m.rush ?? 0) > 0
      ? share(m, DRIVE.rush.pace, RUSH_PACE_SALT)
      : 1;
  if (!blind) return m.speed * pace;
  const slow = foggyPace(m, blind);
  // Rain and fog don't add up, and in fog a hurry comes to nothing.
  return m.speed * (wet ? Math.min(pace, slow) : slow * (1 + (pace - 1) * (1 - blind)));
}
