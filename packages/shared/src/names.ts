/**
 * Which names the map shows first and where they keep off (the city pack's `names`, SPEC.md §4
 * "Labels"). Zod-free, like `facades.ts`: `Names` in `schemas.ts` validates it.
 */

/** A box on the ground: west, south, east, north, in degrees. */
export type GroundBox = readonly [number, number, number, number];

export type CityNames = {
  /** The landmarks (`landmark/<slug>`) named as soon as names show; the others wait for a closer look. */
  first: readonly string[];
  /** Plazas and the like that names keep off where they can; `landmark` is whose own ground it is. */
  clear?: readonly { landmark?: string | undefined; area: GroundBox }[] | undefined;
};
