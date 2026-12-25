/**
 * What tires do with mud (life/mud.ts): how much of it sticks to them, where the wheels of a vehicle
 * are, and how much each takes along of what lies there already.
 */
import { MUD } from '../life/mud';
import { VEHICLES, type VehicleSpec } from '../life/vehicles';

const share = (at: number, [from, to]: readonly [number, number]) =>
  Math.min(1, Math.max(0, (at - from) / (to - from)));
/** How much of it tires pick up, 0-1. */
export const mudSticks = (level: number) => share(level, MUD.sticks);
/** How much of what lies there a wheel takes along that goes so far from its line, m, 0-1. */
export const mudTaken = (off: number) => 1 - share(Math.abs(off), MUD.under);

/** The wheels of a vehicle from above, m. */
export type Wheels = {
  /** From its left ones to its right ones, 0 if they are all in one line. */
  gauge: number;
  /** How wide a tire is, or two of them side by side. */
  tire: number;
  /** How much mud those on the right have beside the left ones, 0-1. */
  right: number;
  /** How far its rear ones are behind its middle. */
  back: number;
  /** How far they leave tracks. */
  reach: number;
  /** How much they take along of what lies there, a car's as 1. */
  takes: number;
};
const wheels = new Map<string, Wheels>();
export function wheelsOf(vehicle: keyof typeof VEHICLES): Wheels {
  let known = wheels.get(vehicle);
  if (known) return known;
  const { length, width }: VehicleSpec = VEHICLES[vehicle];
  const single = width < 1;
  // The wheel of a sidecar is alone out there, and carries little.
  const sidecar = vehicle === 'tricycle';
  known = {
    gauge: single ? 0 : 0.83 * width - (sidecar ? 0.15 : 0),
    tire: single || sidecar ? 0.12 : 0.2 + 0.5 * share(width, [2, 2.5]),
    right: sidecar ? 0.6 : 1,
    back: 0.3 * length,
    reach: Math.min(MUD.farthest, MUD.reach + MUD.carries * length * width),
    takes: 0.2 + 0.8 * share(width, [0.6, 1.8]) + 0.4 * share(width, [1.8, 2.5]),
  };
  wheels.set(vehicle, known);
  return known;
}
