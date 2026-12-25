/**
 * What a bridge's record is: the layout the tile worker writes (raster/bridges.ts) and the drawing
 * reads (drawings/bridges.ts). As long as a street's, for the same vertex array (gpu.ts `roadRecords`):
 * from x, y, to x, y (tile units); half the deck and half of what is driven on, m, and the code; how far
 * east on the map it starts, m, or south where it goes more that way, for whatever repeats; and how far it is from either end of the bridge to
 * the record's own, m, or `FAR_END` where the bridge goes on in another record's line or tile.
 */
export const DeckKind = { road: 0, foot: 1, rail: 2 } as const;
export type DeckKind = (typeof DeckKind)[keyof typeof DeckKind];
/** Bits of a record's code over its kind: over a creek it is only a slab with a wall on either side. */
export const DECK_CODE = { kinds: 3, slab: 4 } as const;
export const FAR_END = 1000;

export const DECK = {
  /** How far a street's deck goes past its kerb on either side, m: a walk and the railing; or a slab's. */
  walk: 1.5,
  slab: 0.6,
  /** Half as wide as these are, m, where the map doesn't say. */
  foot: 0.9,
  rail: 2.4,
  /** How high over the water it lies, m, for its shadow. */
  high: 4.5,
  low: 1.4,
} as const;
