/** Who in the streets needs a truck from the roads department's yard (life/depot/index.ts). */
import type { Haul } from './haul';

export type Call = {
  /** The same for as long as it is the same work. */
  id: string;
  /** Where it is, [lng, lat]. */
  at: readonly [number, number];
  /** Whether the truck brings it or takes it away. */
  hauls: Haul;
  takes: boolean;
  /**
   * The way it goes there, x east and y south, if it is to stop in the lane that is left open, beside
   * the crew; else it stops at the curb.
   */
  beside?: readonly [number, number];
};
