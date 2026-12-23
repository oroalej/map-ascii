// @vitest-environment node
import { expect, it } from 'vitest';
import { historyFixture } from '../components/history-fixtures.test-utils';
import {
  fitted,
  gapsAfter,
  mapYear,
  PRESENT_YEAR,
  stopIndex,
  tickLabels,
  yearlyRuns,
} from './timeline';

const { stops } = historyFixture;

it('holds the last stop at or before a year, and the first before any', () => {
  expect([1200, 1573, 1700, 1845, 1950, 2017, 2024].map((year) => stopIndex(stops, year))).toEqual([
    0, 0, 0, 1, 2, 4, 5,
  ]);
});

it('shows the last stop at present even when the clock is behind it', () => {
  const ahead = [...stops, { ...stops.at(-1)!, year: PRESENT_YEAR + 1 }];
  expect(stopIndex(ahead, PRESENT_YEAR)).toBe(ahead.length - 1);
  expect(mapYear(ahead, PRESENT_YEAR)).toBe(PRESENT_YEAR + 1);
  expect(mapYear(stops, 1700)).toBe(1700);
});

it('finds long gaps and groups the stops a year apart', () => {
  expect(gapsAfter(stops)).toEqual([0, 2]);
  expect(yearlyRuns(stops)).toEqual([[3, 5]]);
  expect(yearlyRuns(stops.slice(0, 5))).toEqual([]);
});

it('keeps the texts that fit, the first ones first', () => {
  const text = (center: number, width = 20) => ({ center, width });
  expect(fitted([text(0), text(100), text(20), text(50)]).map((t) => t.center)).toEqual([
    0, 100, 50,
  ]);
});

it('labels every stop with room, and a tight run of years as one', () => {
  const texts = (width: number) =>
    tickLabels(stops, width, 7)
      .sort((a, b) => a.from - b.from)
      .map((label) => label.text);
  expect(texts(600)).toEqual(['1573', '1840s', '1887', '2016', '2017', '2018', '2025']);
  expect(texts(204)).toEqual(['1573', '1887', '2016–18', '2025']);
  expect(texts(0)).toHaveLength(1);
});
