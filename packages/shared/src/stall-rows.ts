import type { Source } from './schemas';

/** Streets that are lined with market stalls, and when the vendors are there. */
export type StallRow = {
  id: string;
  /** The OSM ways the stalls stand along, on both sides. */
  roads: string[];
  /** Local hours, wrapping midnight when `to` comes before `from`. */
  hours: { from: number; to: number };
  /** From one stall to the next, m. */
  spacing_m: number;
};
export type StallRowConfig = StallRow & { source: Source | Source[] };
/** What the map needs of them; the sources stay in the pack. */
export const runtimeStallRows = (rows: readonly StallRowConfig[]): StallRow[] =>
  rows.map(({ id, roads, hours, spacing_m }) => ({ id, roads, hours, spacing_m }));
