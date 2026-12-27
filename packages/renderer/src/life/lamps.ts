import { daylight } from './sun';
import { blinkOn, hasTurnSignals, type VehicleRouting } from './turn-signals';
import type { CraftType } from './vehicles';
import type { VisibleAgent } from './visible-agent';

/** Acceleration/velocity in SI units; hold in simulation seconds. */
export const BRAKE = { on: 0.8, against: 2.5, hold: 0.3, stopped: 0.3 } as const;
/** A lit brake lamp, whatever the paint round it, and the light it throws at night. */
export const BRAKE_COLOR = { lamp: [1, 0.07, 0.06], night: [1, 0.32, 0.2], glow: 1.4 } as const;
/** A headlight, and what an emergency vehicle flashes, in the order of `Beacon`: red, blue, white. */
export const HEAD_COLOR = [1, 0.95, 0.74] as const;
export const BEACON_COLORS = [
  [1, 0.25, 0.2],
  [0.35, 0.5, 1],
  [1, 1, 1],
] as const;
/** Rear road glow in metres; seed 1 distinguishes it from ordinary headlight beams. */
export const BRAKE_GLOW = {
  length: 2.5,
  spread: 0.5,
  strength: 0.3,
  minCells: 1,
  seed: 1,
} as const;
/**
 * Headlights that blink instead of a horn at night (overtaking-moods.ts): `times` over, lit for `on`
 * seconds `every` so many. No light may brighten more than twice in a second (SPEC.md §4
 * "Lightning"), so no shorter and no more often. Then an answer still says so for `tail` seconds, as
 * the picture may be that long between two of them (glide.ts) and has to see it end.
 */
export const FLASH = { times: 2, on: 0.2, every: 0.4, tail: 0.3 } as const;
/** The lamps meanwhile, and their light on the road, m, which is whiter than usual and goes further. */
export const FLASH_COLOR = { lamp: [1, 0.98, 0.9], road: [1, 0.9, 0.7] } as const;
/** How far ahead of the lamps the road glares in characters of its own, m, and how it widens. */
export const GLARE = { length: 10, spread: 0.3 } as const;
export const FLASH_BEAM = { length: 22, spread: 0.35, strength: 1, seed: 3 } as const;

/** Whether vehicles have their headlights on, by how high the sun is, degrees: halfway through dusk. */
export const headlightsOn = (sunAltitude: number | undefined) =>
  sunAltitude !== undefined && daylight(sunAltitude) <= 0.5;
/** How long the lights have been blinking, s, of those that began at `from`; nothing once it is over. */
export function flashAt(from: number | undefined, clock: number): number | undefined {
  if (from === undefined) return;
  const since = clock - from;
  return since >= 0 && since < FLASH.times * FLASH.every + FLASH.tail ? since : undefined;
}
/** Whether they shine right then (`VisibleAgent.flash`). */
export const flashLit = (since: number | undefined) =>
  since !== undefined && since < FLASH.times * FLASH.every && since % FLASH.every < FLASH.on;

export type VehicleLamps = Readonly<
  { kind: 'brake' } | { kind: 'reverse' } | { kind: 'hazard'; on: boolean }
>;
/** White at the back while it reverses (lots/). */
export const REVERSING: VehicleLamps = Object.freeze({ kind: 'reverse' });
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
/** The same with every blinking light dark: nothing may brighten with it while lightning does. */
export const doused = (agents: readonly VisibleAgent[]): VisibleAgent[] =>
  agents.map((agent) =>
    agent.lamps?.kind === 'hazard' && agent.lamps.on ? { ...agent, lamps: HAZARD_OFF } : agent,
  );
export const hazard = (clock: number, seed = 0): VehicleLamps =>
  blinkOn(seed, clock) ? HAZARD_ON : HAZARD_OFF;
