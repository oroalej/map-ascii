/**
 * The big billboards along a city's highways (the city pack's `billboards`, SPEC.md §4 "Billboards"):
 * where each stands and which way it faces. What is on it is made up by the renderer. Zod-free, like
 * `constants.ts`: `Billboard` in `schemas.ts` validates it.
 */

/** The most billboards a city can have. */
export const MOST_BILLBOARDS = 32;
/** How wide one is, and how high up it begins and ends, m, where the pack doesn't say. */
export const BILLBOARD = { width: 15, low: 6, top: 17 } as const;

export type BillboardLook = {
  id: string;
  at: readonly [lng: number, lat: number];
  /** Which way its front faces, degrees clockwise from north. */
  facing: number;
  width?: number | undefined;
  /** Its back is the bare frame, without an ad of its own. */
  single?: boolean | undefined;
};

/** The billboards without what only a reader of the pack needs. */
export const runtimeBillboards = (boards: readonly BillboardLook[]): BillboardLook[] =>
  boards.map(({ id, at, facing, width, single }) => ({
    id,
    at,
    facing,
    ...(width && { width }),
    ...(single && { single }),
  }));
