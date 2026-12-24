/** The nights a town stays up for (SPEC.md §4): how much is let off in the streets, and until when homes are lit. */
import { curveAt, type RhythmCurve } from './rhythm';
import { epochDay, type MonthDay } from './seasons';

/** Illustrative fireworks and noise in front of the homes, by no means a record of who lights what. */
export type SeasonRevels = {
  label: string;
  /** The day whose night it is. */
  eve: MonthDay;
  /** How much goes on by the hour, 0-1: hours from noon on are the eve's, those before it the next day's. */
  hours: RhythmCurve;
  /** Where a town comes together that night: open ground this far round a place, m. */
  gathers?: { at: [lng: number, lat: number]; radius_m: number }[];
};
/** A night on which homes stay lit past their bedtime. */
export type SeasonVigil = {
  eve: MonthDay;
  /** Until so many minutes past midnight, */
  until_min: number;
  /** and what share of their windows, as `life.windows` counts them. */
  share: number;
};

const NOON = 720;
const DAY = 1440;
/** Lamps come on, and go out at the end, within so many minutes. */
const DUSK = [17.5 * 60, 19.5 * 60] as const,
  TO_BED = 40;

/** What the city's clock shows. */
export type RevelClock = MonthDay & { minutes: number };

/** How many minutes ago an eve began at midnight, on that day and the next; nothing on any other one. */
export function intoEve(eve: MonthDay, { month, day, minutes }: RevelClock): number | undefined {
  // Any year does: nobody keeps an eve on the last of February.
  const days = epochDay(2001, month, day) - epochDay(2001, eve.month, eve.day);
  const since = ((days + 365) % 365) * DAY + minutes;
  return since < 2 * DAY ? since : undefined;
}
/** Whether it is the night of an eve: from its noon to the next. */
const isNight = (eve: MonthDay, clock: RevelClock) => {
  const since = intoEve(eve, clock) ?? 0;
  return since >= NOON && since < NOON + DAY;
};

/** How much is let off now, 0-1. */
export const revelsAt = (revels: SeasonRevels, clock: RevelClock): number =>
  isNight(revels.eve, clock) ? curveAt(revels.hours, clock.minutes) : 0;

/** The vigil of this night, if any; a season that is only looked at has the first of its own every night. */
export const vigilOf = (
  vigils: readonly SeasonVigil[] | undefined,
  clock: RevelClock,
  preview = false,
): SeasonVigil | undefined =>
  preview ? vigils?.[0] : vigils?.find(({ eve }) => isNight(eve, clock));

/** What share of homes' windows a vigil keeps lit at so many minutes past midnight. */
export function vigilShare({ until_min, share }: SeasonVigil, minutes: number): number {
  const [from, all] = DUSK;
  if (minutes >= NOON) return share * Math.min(1, Math.max(0, (minutes - from) / (all - from)));
  return share * Math.min(1, Math.max(0, (until_min - minutes) / TO_BED));
}
