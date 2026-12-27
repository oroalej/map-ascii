import { describe, expect, it } from 'vitest';
import cityPack from '../../content/cities/naga/city.json';
import {
  activeSeason,
  admitsSeasonRecord,
  epochDay,
  expandSeasons,
  nthWeekdayDay,
  resolveSeason,
  daysInMonth,
  monthSeason,
  NO_SEASON,
  seasonContains,
  seasonDay,
  seasonMoment,
  validMonthDay,
  type RuntimeSeasonShow,
  type SeasonWindow,
} from './seasons';

const winter: SeasonWindow = { from: { month: 12, day: 1 }, to: { month: 1, day: 6 } };
const contains = (window: SeasonWindow, year: number, month: number, day: number) =>
  seasonContains(window, year, epochDay(year, month, day));
describe('annual season calendars', () => {
  it('admits authored and explicitly included record seasons only', () => {
    const season = { id: 'new-year', includes: ['christmas'] };
    expect(admitsSeasonRecord(season, 'new-year')).toBe(true);
    expect(admitsSeasonRecord(season, 'christmas')).toBe(true);
    expect(admitsSeasonRecord(season, 'fiesta')).toBe(false);
    expect(admitsSeasonRecord({ id: 'new-year' }, 'christmas')).toBe(false);
  });
  it('takes over the shows of an included season, but for those of certain days', () => {
    const show = (id: string, over = {}): RuntimeSeasonShow => ({ id, kind: 'dance', label: id, path: [[0, 0]], hours: [600, 900], ...over }); // prettier-ignore
    const title = { en: 'Season' };
    const window = { from: { month: 12, day: 31 }, to: { month: 1, day: 1 } };
    const [first, second] = expandSeasons([
      { id: 'new-year', title, window, includes: ['christmas'], shows: [show('own', { days: [0] })] }, // prettier-ignore
      { id: 'christmas', title, window: winter, shows: [show('daily'), show('eve', { days: [-13] })] }, // prettier-ignore
    ]);
    expect(first!.shows!.map(({ id }) => id)).toEqual(['own', 'daily']);
    expect(second!.shows!.map(({ id }) => id)).toEqual(['daily', 'eve']);
  });
  it.each([
    [2024, 13, 22],
    [2026, 11, 20],
    [2030, 13, 22],
  ])(
    'uses the actual city-pack fiesta window in %s, including both boundaries',
    (year, from, to) => {
      const fiesta = cityPack.life.seasons.find((s) => s.id === 'penafrancia-fiesta')!;
      expect(fiesta).toBeDefined();
      for (let day = 1; day <= 30; day++)
        expect(contains(fiesta.window, year, 9, day)).toBe(day >= from && day <= to);
    },
  );
  it('counts the days to a feast, or to the last day of a season that wraps around the year', () => {
    const { window } = cityPack.life.seasons.find((s) => s.id === 'penafrancia-fiesta')!;
    const on = (year: number, month: number, day: number, of: SeasonWindow = window) =>
      seasonDay(of, epochDay(year, month, day));
    expect([on(2027, 9, 19), on(2027, 9, 13), on(2027, 9, 9)]).toEqual([0, -6, undefined]);
    expect([on(2026, 12, 31, winter), on(2027, 1, 6, winter), on(2027, 1, 7, winter)]).toEqual([
      ...[-6, 0, undefined],
    ]);
  });
  it('takes the moment of the season under way, else of the next one to come', () => {
    const season = (id: string) => cityPack.life.seasons.find((s) => s.id === id)!;
    const on = (id: string, [year, month, day]: readonly [number, number, number]) => {
      const shown = seasonMoment(season(id), epochDay(year, month, day))!;
      return new Date(shown * 86_400_000).toISOString().slice(0, 10);
    };
    for (const [id, now, day] of [
      ['christmas', [2026, 11, 30], '2026-12-24'],
      ['christmas', [2026, 12, 28], '2026-12-24'],
      ['christmas', [2027, 1, 6], '2026-12-24'],
      ['christmas', [2027, 1, 7], '2027-12-24'],
      ['new-year', [2027, 1, 1], '2026-12-31'],
      ['new-year', [2027, 1, 2], '2027-12-31'],
      ['penafrancia-fiesta', [2027, 4, 10], '2027-09-16'],
      ['penafrancia-fiesta', [2027, 9, 19], '2027-09-16'],
      ['penafrancia-fiesta', [2026, 12, 24], '2027-09-16'],
      ['all-saints', [2026, 11, 2], '2026-11-01'],
      ['all-saints', [2026, 11, 3], '2027-11-01'],
    ] as const)
      expect(on(id, now), `${id} ${now.join('-')}`).toBe(day);
    expect(seasonMoment({ window: winter }, epochDay(2026, 12, 24))).toBeUndefined();
    // Four years to the next one, or eight.
    const leap = { from: { month: 2, day: 29 }, to: { month: 2, day: 29 } };
    const moment = { day: 0, at: 720 };
    expect(seasonMoment({ window: leap, moment }, epochDay(2097, 3, 1))).toBe(
      epochDay(2104, 2, 29),
    );
  });
  it('prioritizes New Year across the year boundary and keeps Christmas outside its window', () => {
    const seasons = [
      { id: 'new-year', window: { from: { month: 12, day: 31 }, to: { month: 1, day: 1 } } },
      { id: 'christmas', window: winter },
    ];
    for (const year of [2024, 2026, 2027]) {
      for (const [month, date, expected] of [
        [12, 30, 'christmas'],
        [12, 31, 'new-year'],
        [1, 1, 'new-year'],
        [1, 2, 'christmas'],
        [1, 7, undefined],
      ] as const)
        expect(activeSeason(seasons, year, epochDay(year, month, date))?.id).toBe(expected);
      expect(resolveSeason(seasons, 'new-year', year, epochDay(year, 7, 10))?.id).toBe('new-year');
      expect(resolveSeason(seasons, 'christmas', year, epochDay(year, 1, 1))?.id).toBe('christmas');
    }
  });
  it('includes both edges of a New Year window', () => {
    for (const [month, day] of [
      [12, 1],
      [12, 31],
      [1, 3],
      [1, 6],
    ])
      expect(contains(winter, 2026, month!, day!)).toBe(true);
    for (const [month, day] of [
      [11, 30],
      [1, 7],
    ])
      expect(contains(winter, 2026, month!, day!)).toBe(false);
  });
  it('matches a moving feast without changing the procession date math', () => {
    const anchor = { month: 9, weekday: 0, nth: 3, offset_days: 0 };
    const window = { anchor, days_before: 9, days_after: 0 };
    expect(nthWeekdayDay(anchor, 2026)).toBe(epochDay(2026, 9, 20));
    expect(nthWeekdayDay({ ...anchor, offset_days: -1 }, 2025)).toBe(epochDay(2025, 9, 20));
    expect(contains(window, 2026, 9, 11)).toBe(true);
    expect(contains(window, 2026, 9, 20)).toBe(true);
    expect(contains(window, 2026, 9, 10)).toBe(false);
    expect(contains(window, 2026, 9, 21)).toBe(false);
  });
  it('checks next year anchors whose lead-in starts in December', () => {
    const window = {
      anchor: { month: 1, weekday: 0, nth: 1, offset_days: 0 },
      days_before: 9,
      days_after: 2,
    };
    expect(contains(window, 2026, 12, 31)).toBe(true);
    expect(contains(window, 2027, 1, 5)).toBe(true);
    expect(contains(window, 2027, 1, 6)).toBe(false);
  });
  it('skips missing leap days and fifth weekdays instead of normalizing into March', () => {
    const leap = { from: { month: 2, day: 29 }, to: { month: 2, day: 29 } };
    expect(validMonthDay(leap.from)).toBe(true);
    expect(validMonthDay({ month: 2, day: 30 })).toBe(false);
    expect(validMonthDay({ month: 4, day: 31 })).toBe(false);
    expect(contains(leap, 2024, 2, 29)).toBe(true);
    expect(contains(leap, 2025, 3, 1)).toBe(false);
    const fifth = {
      anchor: { month: 2, weekday: 0, nth: 5, offset_days: 0 },
      days_before: 0,
      days_after: 0,
    };
    expect(contains(fifth, 2026, 3, 1)).toBe(false);
  });
  it('keeps pack-order precedence and resolves explicit/unknown previews', () => {
    const seasons = [
      { id: 'first', window: winter },
      { id: 'second', window: winter },
    ];
    const day = epochDay(2026, 12, 10);
    expect(activeSeason(seasons, 2026, day)?.id).toBe('first');
    expect(resolveSeason(seasons, 'second', 2026, epochDay(2026, 7, 10))?.id).toBe('second');
    expect(resolveSeason(seasons, 'missing', 2026, day)?.id).toBe('first');
    expect(activeSeason(undefined, 2026, day)).toBeUndefined();
  });
});
it('covers Undas October 31 through November 2 without overlapping other Naga seasons', () => {
  const undas = cityPack.life.seasons.find((s) => s.id === 'all-saints')!;
  for (const year of [2024, 2026, 2030]) {
    for (const [month, day, expected] of [
      [10, 30, false],
      [10, 31, true],
      [11, 1, true],
      [11, 2, true],
      [11, 3, false],
    ] as const)
      expect(contains(undas.window, year, month, day)).toBe(expected);
    for (const [month, day] of [
      [10, 31],
      [11, 1],
      [11, 2],
    ]) {
      expect(
        cityPack.life.seasons
          .filter((s) => contains(s.window, year, month!, day!))
          .map((s) => s.id),
      ).toEqual(['all-saints']);
    }
  }
});

it('gives each month the Naga season that has its days in it, and most months none', () => {
  const { seasons } = cityPack.life;
  for (const year of [2025, 2026, 2027, 2030]) {
    const months = Array.from({ length: 12 }, (_, i) => monthSeason(seasons, year, i + 1)?.id);
    expect(months, String(year)).toEqual([
      'christmas',
      'sports-meet',
      undefined,
      undefined,
      undefined,
      'flag-ceremony',
      undefined,
      undefined,
      'penafrancia-fiesta',
      undefined,
      'all-saints',
      'christmas',
    ]);
  }
  // A single day that spills over is no month of a season, but its own day is.
  const byId = (id: string) => seasons.find((s) => s.id === id)!;
  expect(daysInMonth(byId('all-saints'), 2026, 10)).toBe(0);
  expect(daysInMonth(byId('new-year'), 2026, 1)).toBe(0);
  expect(daysInMonth(byId('new-year'), 2026, 12)).toBe(1);
  expect(daysInMonth(byId('flag-ceremony'), 2026, 6)).toBe(1);
  expect(resolveSeason(seasons, NO_SEASON, 2026, epochDay(2026, 12, 24))).toBeUndefined();
});
