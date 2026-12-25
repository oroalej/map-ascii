/**
 * Leaves on roofs (SPEC.md §4 "Leaf drifts"): in the dry months what a large tree sheds also lies on
 * the houses it hangs over, thick along their eaves (shaders/drawings/roof-leaves.ts), until a hard
 * gust sweeps some of it down (wildlife/roof-sweeps.ts).
 */
export const ROOF_LEAVES = {
  /** From how wide a crown on, its radius, m: few of them, and all. */
  crown: [2, 3.6],
  /** So much higher than the tree a roof may be, m: how high either is is mostly a guess. */
  over: 1.5,
  /** How far past its crown they lie, m, and how much farther the wind takes them. */
  spill: 4.5,
  blown: 3,
  /** Along the eaves they lie so deep, m. */
  eaves: 1.3,
} as const;
