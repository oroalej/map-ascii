import { blinkOn, hasTurnSignals, type VehicleRouting } from './turn-signals';
import type { CraftType } from './vehicles';

/** Acceleration/velocity in SI units; hold in simulation seconds. */
export const BRAKE = { on: 0.8, against: 2.5, hold: 0.3, stopped: 0.3 } as const;
/** A lit brake lamp, whatever the paint round it, and the light it throws at night. */
export const BRAKE_COLOR = { lamp: [1, 0.07, 0.06], night: [1, 0.32, 0.2], glow: 1.4 } as const;
/** Rear road glow in metres; seed 1 distinguishes it from ordinary headlight beams. */
export const BRAKE_GLOW = { length: 4, spread: 0.5, strength: 0.3, minCells: 1, seed: 1 } as const;
export type VehicleLamps = Readonly<{ kind: 'brake' } | { kind: 'hazard'; on: boolean }>;
const BRAKING: VehicleLamps = Object.freeze({ kind: 'brake' });
const HAZARD_ON: VehicleLamps = Object.freeze({ kind: 'hazard', on: true });
const HAZARD_OFF: VehicleLamps = Object.freeze({ kind: 'hazard', on: false });

export function brakeHold(
  previous: number,
  before: number,
  after: number,
  dt: number,
  held: boolean,
  /** How fast it wants to go. A bend it steers through takes a hair off that, and isn't braking. */
  wants = 0,
) {
  if (held) return 0;
  return (before - after) / dt >= (wants < before ? BRAKE.on : BRAKE.against) - 1e-9 ||
    (after < BRAKE.stopped && after <= before + 1e-9)
    ? BRAKE.hold
    : Math.max(0, previous - dt);
}

export function visibleLamps(
  vehicle: CraftType | undefined,
  brake: number | undefined,
  held: boolean,
  routing: VehicleRouting | undefined,
  clock: number,
): VehicleLamps | undefined {
  if (!hasTurnSignals(vehicle)) return;
  if (!held) return brake && brake > 1e-9 ? BRAKING : undefined;
  return hazard(clock, routing?.seed);
}
export const hazard = (clock: number, seed = 0): VehicleLamps =>
  blinkOn(seed, clock) ? HAZARD_ON : HAZARD_OFF;
