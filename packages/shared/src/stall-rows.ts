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
  /** They stand on this side of the street alone. */
  side?: WorldSide;
  /** Where it is a market that fills with shoppers: its stalls then have covers as well. */
  shoppers?: Shoppers;
};
/** How many there are on 100 m of the street at its fullest, and what share of them by the hour. */
export type Shoppers = { per_100m: number; hours: RhythmCurve; stroll?: Stroll } | Strollers;
export type WorldSide = 'north' | 'east' | 'south' | 'west';
/**
 * They are out for a walk rather than to buy: they keep to the edges, and vehicles drive `pace_mps` m/s
 * at its fullest. On the side of the `view`, that of a river say, they stop now and then to look.
 */
export type Stroll = { pace_mps: number; view?: WorldSide };
/** People who are out for the evening on a street with tables (nightlife.ts), along its edges. */
export type Strollers = {
  per_100m: number;
  evening: NightHours;
  /** How fast traffic drives through it at its fullest, m/s. */
  pace: number;
};

/**
 * How full the street of a row is at a time of day, 0-1: there is nobody once its stalls are closed.
 * Only an evening out asks which day it is.
 */
export function shoppersAt(
  { hours, shoppers }: Omit<StallRow, 'id' | 'roads'>,
  minutes: number,
  weekday = 0,
) {
  if (shoppers && 'evening' in shoppers) return tablesTaken(shoppers.evening, { minutes, weekday });
  const { from, to } = hours,
    hour = minutes / 60;
  const open = to < from ? hour >= from || hour < to : hour >= from && hour < to;
  return shoppers && open ? curveAt(shoppers.hours, minutes) : 0;
}
export type StallRowConfig = StallRow & { source: Source | Source[] };
/** What the map needs of them; the sources stay in the pack. */
export const runtimeStallRows = (rows: readonly StallRowConfig[]): StallRow[] =>
  rows.map(({ id, roads, hours, spacing_m, side, shoppers }) => ({
    ...{ id, roads, hours },
    ...(side && { side }),
    ...(spacing_m && { spacing_m }),
    ...(shoppers && { shoppers }),
  }));
