/**
 * Fallen leaves along the curbs in the dry months (SPEC.md §4 "Leaf drifts"): how many lie under a
 * tree on a day, and what the vehicles that go through them leave (wildlife/leaf-wakes.ts). They are
 * drawn by drawings/drifts.ts.
 */
import type { YearNow } from './year';

export const DRIFTS = {
  /** From this share of dry grass on the leaves that fall stay dry and pile up; below it they rot. */
  dry: 0.2,
  /** How bare a tree is once as many lie under it as there can be, 0-1. */
  bare: 0.45,
  /** How far beyond its crown they lie, m, and how much further the wind takes them. */
  spill: 5,
  blown: 4,
  /** How far from the curb they reach into the street at most, m. */
  band: 1.1,
  /** From how many places a vehicle has been through at a time, how long until they lie there again, s. */
  wakes: 32,
  settles: 24,
} as const;

/** How dry the season is for leaves to pile up, 0-1: only a city whose grass dries has them. */
export const driftSeason = ({ dry }: YearNow) => Math.min(1, dry / DRIFTS.dry);

/** How many leaves lie under a tree that has `leaves` of its own left, 0-1. */
export const driftUnder = (season: number, leaves: number) =>
  season * Math.min(1, (1 - leaves) / DRIFTS.bare);

/**
 * Where a vehicle has just been through some, for the shader: column and row of the grid, how long
 * ago, s, and how far to each side, m.
 */
export type WakePoint = readonly [x: number, y: number, age: number, reach: number];
