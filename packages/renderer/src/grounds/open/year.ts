/** What a large field looks like on a day (`OpenField.year`), and how far it has turned into that. */
import { OPEN_LOOKS, type OpenField, type OpenLook } from '@atlas/shared';

/** So many days a field takes from one look to the next, which goes over it from one end to the other. */
export const TURNS = 12;
/** Where cattle find something to eat. */
const GRAZED: ReadonlySet<OpenLook> = new Set(['meadow', 'lush', 'ripe', 'straw']);
export const isGrazed = (look: OpenLook) => GRAZED.has(look);

/** `aged`: how far along it is in the look it has now, 0-1, which is how high corn has grown. */
export type OpenNow = { before: OpenLook; now: OpenLook; turned: number; aged: number };

/** On a zero-based day of a year (atlas/day.ts `cropCalendar`). */
export function lookOn({ year }: Pick<OpenField, 'year'>, day: number): OpenNow {
  const at = year.filter(([from]) => from <= day + 1).length - 1;
  // Before the first of a year it is as the last one left it.
  const [from, now] = year.at(at)!;
  const before = (year.at(at - 1) ?? year[0]!)[1];
  const since = day + 1 - from + (at < 0 ? 365 : 0);
  const next = year[at + 1]?.[0] ?? year[0]![0] + 365;
  const lasts = next - from + (at < 0 ? 365 : 0);
  return {
    before,
    now,
    turned: Math.min(1, (since + 1) / TURNS),
    aged: Math.min(1, since / lasts),
  };
}
export const numberOf = (look: OpenLook) => OPEN_LOOKS.indexOf(look);
