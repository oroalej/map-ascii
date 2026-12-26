import type { Source } from './schemas';
import type { StallRow } from './stall-rows';

/** [hour 12–36, share 0–1] points through an evening and the night after it; before and after them it is 0. */
export type NightCurve = readonly (readonly [hour: number, share: number])[];

/** The share of the tables that are taken, on most evenings and on `busy` ones (0 = Sunday, and the night after it). */
export type NightHours = {
  tables: NightCurve;
  busy?: { weekdays: number[]; tables: NightCurve };
};

/** A street where people eat and drink outside in the evening (SPEC.md §4 "Streets at night"). */
export type NightStreet = NightHours & {
  id: string;
  /** The OSM ways it is made of; the tables stand on both sides, where there is room before the buildings. */
  roads: string[];
  /**
   * Where most of its places are: beyond `radius_m` only a share `elsewhere` of the fronts have tables.
   * Without it, they all have as many.
   */
  heart?: { at: [lng: number, lat: number]; radius_m: number; elsewhere: number };
  /**
   * How many people stroll along 100 m of it while all tables are taken, and how fast traffic gets
   * through them then, m/s; without it, nobody strolls and traffic goes as usual.
   */
  strollers?: { per_100m: number; pace_mps: number };
};
export type NightStreetConfig = NightStreet & { source: Source | Source[] };

/** What the map needs of them; the sources stay in the pack. */
export const runtimeNightStreets = (streets: readonly NightStreetConfig[]): NightStreet[] =>
  streets.map(({ id, roads, tables, busy, heart, strollers }) => ({
    ...{ id, roads, tables },
    ...(busy && { busy }),
    ...(heart && { heart }),
    ...(strollers && { strollers }),
  }));

/** The same streets for whoever strolls and drives there, among those with stalls (stall-rows.ts). */
export const strollerRows = (streets: readonly NightStreet[]): StallRow[] =>
  streets.flatMap(({ id, roads, tables, busy, strollers }) =>
    strollers
      ? {
          ...{ id, roads, hours: { from: 0, to: 24 } },
          shoppers: {
            per_100m: strollers.per_100m,
            evening: { tables, ...(busy && { busy }) },
            stroll: { pace_mps: strollers.pace_mps },
          },
        }
      : [],
  );

/** Until this hour it still is the evening before. */
const NIGHT_ENDS = 12;

/** How many of a street's tables are taken at a time of the city's day, 0–1. */
export function tablesTaken(
  { tables, busy }: NightHours,
  { minutes, weekday }: { minutes: number; weekday: number },
): number {
  const late = minutes < NIGHT_ENDS * 60;
  const hour = minutes / 60 + (late ? 24 : 0);
  const evening = late ? (weekday + 6) % 7 : weekday;
  const curve = busy?.weekdays.includes(evening) ? busy.tables : tables;
  const next = curve.findIndex(([at]) => at > hour);
  if (next < 1) return 0;
  const [[from, before], [to, after]] = [curve[next - 1]!, curve[next]!];
  return before + ((after - before) * (hour - from)) / (to - from);
}
