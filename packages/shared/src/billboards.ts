/**
 * The big billboards beside a city's streets and on its roofs (the city pack's `billboards`, SPEC.md §3 "Tilt"):
 * where each stands and which way it faces. What is on it is made up by the renderer. Zod-free, like
 * `constants.ts`: `Billboard` in `schemas.ts` validates it.
 */

/** The most billboards a city can have. */
export const MOST_BILLBOARDS = 32;
/** How wide one is, and how high up it begins and ends, m, where the pack doesn't say. */
export const BILLBOARD = { width: 15, low: 6, top: 17 } as const;

/** The most lamps along one edge of a billboard. */
export const MOST_BOARD_LAMPS = 4;
/** Where its lamps are when the pack doesn't say: three on arms at its foot. */
export const BOARD_LAMPS = { foot: [0.15, 0.5, 0.85], reach: 2 } as const;
/**
 * The floodlights of a billboard: where along its upper and its lower edge each is, 0-1 from the left end
 * for whoever stands before it, and how far before it they hang, m. Without any the tarp is dark by night.
 */
export type BoardLamps = {
  top?: readonly number[] | undefined;
  foot?: readonly number[] | undefined;
  reach?: number | undefined;
};

export type BillboardLook = {
  id: string;
  at: readonly [lng: number, lat: number];
  /** Which way its front faces, degrees clockwise from north. */
  facing: number;
  width?: number | undefined;
  /** How high up its lower and its upper edge are, m. */
  low?: number | undefined;
  top?: number | undefined;
  /** How high up its steel begins, m: on that roof, or on the ground. */
  foot?: number | undefined;
  /** Its back is the bare frame, without an ad of its own. */
  single?: boolean | undefined;
  /** Nobody has rented it: it is only its frame. */
  empty?: boolean | undefined;
  lamps?: BoardLamps | undefined;
};

/** The billboards without what only a reader of the pack needs. */
export const runtimeBillboards = (boards: readonly BillboardLook[]): BillboardLook[] =>
  boards.map(({ id, at, facing, width, low, top, foot, single, empty, lamps }) => ({
    id,
    at,
    facing,
    ...(width && { width }),
    ...(low && { low }),
    ...(top && { top }),
    ...(foot && { foot }),
    ...(single && { single }),
    ...(empty && { empty }),
    ...(lamps && { lamps }),
  }));
