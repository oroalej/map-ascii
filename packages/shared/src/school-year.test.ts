import { expect, it } from 'vitest';
import { ceremonyOn, meetsOn, schoolDay, type SchoolCalendar } from './school-year';
import { epochDay } from './seasons';

const calendar: SchoolCalendar = {
  terms: [
    { from: { month: 6, day: 8 }, to: { month: 12, day: 18 } },
    { from: { month: 1, day: 4 }, to: { month: 4, day: 8 } },
  ],
  holidays: [
    { month: 11, day: 30 },
    { month: 9, weekday: 1, nth: 1, offset_days: -7 },
  ],
};
const on = (year: number, month: number, day: number) => epochDay(year, month, day);

it('has classes on weekdays of a term, and none in a break, at a weekend or on a holiday', () => {
  // A Monday, a Friday, a Saturday and a Sunday of November 2026.
  expect([16, 20, 21, 22].map((day) => schoolDay(calendar, on(2026, 11, day)))).toEqual([true, true, false, false]); // prettier-ignore
  expect(schoolDay(calendar, on(2026, 12, 18))).toBe(true);
  expect(schoolDay(calendar, on(2026, 12, 28))).toBe(false);
  expect(schoolDay(calendar, on(2026, 5, 18))).toBe(false);
  // A holiday with a date, and the last Monday of August.
  expect(schoolDay(calendar, on(2026, 11, 30))).toBe(false);
  expect([24, 31].map((day) => schoolDay(calendar, on(2026, 8, day)))).toEqual([true, false]);
});

it('raises the flag on Mondays with classes only', () => {
  const monday = { weekday: 1 };
  expect(ceremonyOn(calendar, monday, on(2026, 11, 16))).toBe(true);
  expect(ceremonyOn(calendar, monday, on(2026, 11, 17))).toBe(false);
  expect(ceremonyOn(calendar, monday, on(2026, 12, 28))).toBe(false);
});

it('holds a meet on a few days in a row, which are days with classes', () => {
  const meets = { starts: [{ month: 11, weekday: 3, nth: 3, offset_days: 0 }], days: 4 };
  const held = Array.from({ length: 30 }, (_, i) => i + 1).filter((day) => meetsOn(calendar, meets, on(2026, 11, day))); // prettier-ignore
  // From the third Wednesday to the Friday; the fourth day would be a Saturday.
  expect(held).toEqual([18, 19, 20]);
});
