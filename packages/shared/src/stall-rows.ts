import { type NightHours, tablesTaken } from './nightlife';
import { curveAt, type RhythmCurve } from './rhythm';
import type { Source } from './schemas';

/** Streets that are lined with market stalls, and when the vendors are there. */
export type StallRow = {
  id: string;
  /** The OSM ways the stalls stand along, on both sides. */
  roads: string[];
  /** Local hours, wrapping midnight when `to` comes before `from`. */
  hours: { from: number; to: number };
  /** From one stall to the next, m; without it nobody sells there, and people only stroll. */
  spacing_m?: number;
  /** Where it is a market that fills with shoppers: its stalls then have covers as well. */
  shoppers?: Shoppers;
};
/** How many there are on 100 m of the street at its fullest, and what share of them by the hour. */
export type Shoppers = { per_100m: number; hours: RhythmCurve } | Strollers;
/** People who are out for the evening on a street with tables (nightlife.ts), along its edges. */
export type Strollers = {
  per_100m: number;
  evening: NightHours;
  /** How fast traffic drives through it at its fullest, m/s. */
  pace: number;
};
/** How full a street is, 0–1. */
export const shoppersAt = (of: Shoppers, now: { minutes: number; weekday: number }): number =>
  'evening' in of ? tablesTaken(of.evening, now) : curveAt(of.hours, now.minutes);
export type StallRowConfig = StallRow & { source: Source | Source[] };
/** What the map needs of them; the sources stay in the pack. */
export const runtimeStallRows = (rows: readonly StallRowConfig[]): StallRow[] =>
  rows.map(({ id, roads, hours, spacing_m, shoppers }) => ({
    ...{ id, roads, hours },
    ...(spacing_m && { spacing_m }),
    ...(shoppers && { shoppers }),
  }));
