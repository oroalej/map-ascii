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
  /** How much of that lies under one whose pods are open: its leaves went months before its fluff does. */
  fluff: 0.3,
  /** Fewer than this are no drift, 0-1. */
  least: 0.1,
  /** How far beyond its crown they lie, m, and how much further the wind takes them. */
  spill: 9,
  blown: 7,
  /** Between which shares of that way they thin out, from all of them to none. */
  thins: [0.3, 1],
  /** How much of a drift lies at the curb that the wind blows away from. */
  upwind: 0.3,
  /** How far from the curb they reach into the street at most, m. */
  band: 1.1,
  /** From how many places a vehicle has been through at a time, how long until they lie there again, s. */
  wakes: 32,
  settles: 24,
} as const;

/** How dry the season is for leaves to pile up, 0-1: only a city whose grass dries has them. */
export const driftSeason = ({ dry }: YearNow) => Math.min(1, dry / DRIFTS.dry);

/** How many leaves lie under a tree that has `leaves` of its own left, 0-1. */
export const driftUnder = (season: number, leaves: number, fluff = false) =>
  season * Math.min(1, (1 - leaves) / DRIFTS.bare) * (fluff ? DRIFTS.fluff : 1);

const eased = (from: number, to: number, at: number) => {
  const t = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/** How many of a tree's leaves lie so far past its crown, or past where the wind has taken them, m: 0-1. */
export const driftThins = (past: number) =>
  1 - eased(DRIFTS.thins[0], DRIFTS.thins[1], past / DRIFTS.spill);
/** How deep they are at a curb, 0-1, by how much of the wind blows against it: -1 away, 1 right at it. */
export const driftLee = (against: number) =>
  DRIFTS.upwind + (1 - DRIFTS.upwind) * eased(-0.35, 0.6, against);
/** The same two, for shaders. */
export const driftGlsl = /* glsl */ `
float driftThins(float past) { return 1.0 - smoothstep(${DRIFTS.thins[0].toFixed(2)}, ${DRIFTS.thins[1].toFixed(2)}, past / ${DRIFTS.spill.toFixed(1)}); }
float driftLee(float against) { return mix(${DRIFTS.upwind.toFixed(2)}, 1.0, smoothstep(-0.35, 0.6, against)); }
`;

/**
 * Where a vehicle has just been through some, for the shader: column and row of the grid, how long
 * ago, s, and how far to each side, m.
 */
export type WakePoint = readonly [x: number, y: number, age: number, reach: number];
