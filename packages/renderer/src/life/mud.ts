/**
 * Mud from the dirt roads (SPEC.md §4 "Muddy tires"): rain softens them, and whoever drives off one
 * then leaves brown tracks on the pavement (wildlife/mud-tracks.ts), which dry, wear off under the
 * others' wheels, and wash away in the next rain. Which roads are dirt is up to the city's pack
 * (`streets.unpaved`). They are drawn by drawings/mud.ts.
 */
import { SHOWERS, type Downpour } from './showers';

export const MUD = {
  /**
   * How long full rain takes to turn a dirt road to mud, and how long that takes to dry, s; and from
   * how hard rain on it does: a drizzle only keeps it as wet as it is.
   */
  rises: 40,
  dries: 480,
  rains: 0.35,
  /** From how deep on it sticks to tires, and from where on as much as it can, 0-1. */
  sticks: [0.12, 0.6],
  /** How far a vehicle goes on it until its tires are full, m. */
  picks: 6,
  /**
   * How far onto the pavement a car's tires leave some, m, and how much further for each m² of a
   * vehicle seen from above: a motorcycle not half as far, a truck twice.
   */
  reach: 24,
  carries: 2.4,
  farthest: 80,
  /** How long a track lies there if nobody drives over it, and how long in full rain, s. */
  lies: 300,
  washes: 40,
  /** How many cars that drive over it take it away. */
  passes: 5.5,
  /** How long it takes to dry until it is pale, s, and how soon the rain has it dark again. */
  sets: 100,
  soaks: 6,
  /** How far from its line a wheel still takes some of it along, m: all it can, and none. */
  under: [0.3, 0.75],
} as const;

/** How deep the mud is, 0-1, and the shower it is from: its slot of time (life/showers.ts). */
export type Mud = { level: number; shower: number };

/** How a page opens at a moment, after those showers: whatever the last one has left has begun to dry. */
export function openMud(showers: readonly Downpour[], now: number): Mud {
  const last = showers.filter(({ to, rain }) => to <= now && rain >= MUD.rains).at(-1);
  if (!last) return { level: 0, shower: 0 };
  const level = Math.max(0, 1 - (now - last.to) / MUD.dries);
  return { level, shower: Math.floor(last.from / SHOWERS.slot) };
}

/**
 * The mud `dt` seconds later, where it rains as hard as `rain` in a `shower`. Without a `was` the map
 * opens as it would be by then: in the rain, on roads already soft.
 */
export function stepMud(was: Mud | undefined, rain: number, dt: number, shower = 0): Mud {
  const rains = rain >= MUD.rains;
  if (!was) return { level: rains ? 1 : 0, shower };
  if (!rains && (!was.level || rain > 0.1)) return was;
  return rains
    ? { level: Math.min(1, was.level + (rain * dt) / MUD.rises), shower }
    : { ...was, level: Math.max(0, was.level - dt / MUD.dries) };
}

/** Numbers that a piece of a track, or what lies at a mouth, has for the shader (shaders/drawings/mud.ts). */
export const MUD_STRIDE = 16;
/** What there is to draw (wildlife/mud-tracks.ts), in meters east and south of a place. */
export type MudView = {
  readonly plane: { lngLat(at: { x: number; y: number }): [number, number] } | undefined;
  /** All that is in the view, `MUD_STRIDE` numbers each. */
  pack(): { records: Float32Array; count: number };
};
