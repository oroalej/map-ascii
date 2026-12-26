/** The days on which a city's schools have classes, every year alike. */
import {
  nthWeekdayDay,
  occurrence,
  seasonContains,
  type MonthDay,
  type NthWeekday,
} from './seasons';

export type SchoolCalendar = {
  /** From its first to its last day of classes: each stretch between two breaks. */
  terms: { from: MonthDay; to: MonthDay }[];
  /** Days off within them. */
  holidays: (MonthDay | NthWeekday)[];
};

const weekdayOf = (day: number) => (((day + 4) % 7) + 7) % 7;
const yearOf = (day: number) => new Date(day * 86_400_000).getUTCFullYear();

/** Whether there are classes on a day, counted from 1970-01-01: Monday to Friday, in a term, and no holiday. */
export function schoolDay({ terms, holidays }: SchoolCalendar, day: number): boolean {
  const weekday = weekdayOf(day);
  if (weekday === 0 || weekday === 6) return false;
  const year = yearOf(day);
  if (!terms.some((term) => seasonContains(term, year, day))) return false;
  return !holidays.some(
    (rule) => day === ('nth' in rule ? nthWeekdayDay(rule, year) : occurrence(year, rule)),
  );
}

/**
 * Whether one of several runs of days is on, which start on the `nth` weekday of a month and go on for
 * so many school days in a row.
 */
export function meetsOn(
  calendar: SchoolCalendar,
  { starts, days }: { starts: readonly NthWeekday[]; days: number },
  day: number,
): boolean {
  if (!schoolDay(calendar, day)) return false;
  return starts.some((rule) => {
    const first = nthWeekdayDay(rule, yearOf(day));
    return day >= first && day < first + days;
  });
}

/** Whether a day has the ceremony that is held on one weekday. */
export const ceremonyOn = (
  calendar: SchoolCalendar,
  { weekday }: { weekday: number },
  day: number,
): boolean => weekdayOf(day) === weekday && schoolDay(calendar, day);
