/**
 * Vines (SPEC.md §4): they creep over fences, the walls of empty lots and houses that nobody lives in,
 * farther through the rainy months, and draw back to their stems when it is dry (life/year.ts
 * `overgrown`). Where they are is by the ground, so they hold still. Which houses are empty is by the
 * house's own dice alone: nothing is known of any real one.
 */
export const VINES = {
  /** Patches of about 7 m and 2 m: lattice cells to the meter wrap (sky.ts). */
  cells: [1171, 4096],
  /** What of a wall they never reach, and how much farther in from their roots they need more luck. */
  least: 0.6,
  room: 0.3,
  /** How much of that they lose from the wettest month to the driest. */
  loses: 0.3,
  /** Of so many houses one is empty; not where the quarter is well kept (drawings/homes.ts). */
  empty: 45,
  /** How far in from its eaves they have crept over the roof of one, m. */
  creeps: 4.5,
} as const;
