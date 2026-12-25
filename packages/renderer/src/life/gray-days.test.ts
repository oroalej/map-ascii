import type { ClimateConfig } from '@atlas/shared';
import { expect, it } from 'vitest';
import { dustiness } from '../fields/crews/whirls';
import { hotAt, umbrellaShare, UMBRELLA } from './config';
import { feltSun, GRAY, grayAt } from './gray-days';

const climate = (share: number) =>
  ({ clouds: { gray: Array.from({ length: 12 }, () => share) } }) as unknown as ClimateConfig;
const DAYS = Array.from({ length: 2000 }, (_, i) => 20_000 + i);
const HOURS = Array.from({ length: 24 }, (_, i) => 60 * i + 30);
const at = (share: number, day: number, minutes: number) =>
  grayAt(climate(share), 1, { day, minutes }, 12);

it('has as many gray days as the month says, and some that are gray for a part', () => {
  const noon = 12 * 60;
  const whole = DAYS.filter((day) => HOURS.slice(2, -2).every((hour) => at(0.3, day, hour) === 1));
  expect(whole.length / DAYS.length).toBeGreaterThan(0.26);
  expect(whole.length / DAYS.length).toBeLessThan(0.34);
  const parts = DAYS.filter((day) => at(0.3, day, 8 * 60) !== at(0.3, day, 17 * 60));
  expect(parts.length / DAYS.length).toBeCloseTo(0.3 * GRAY.parts, 1);
  expect(DAYS.filter((day) => at(0.03, day, noon) > 0).length).toBeLessThan(0.08 * DAYS.length);
  // It is the same day for everybody, and another city has others.
  expect(at(0.3, 20_100, noon)).toBe(at(0.3, 20_100, noon));
  const other = DAYS.map((day) => grayAt(climate(0.3), 1, { day, minutes: noon }, 13));
  expect(other).not.toEqual(DAYS.map((day) => at(0.3, day, noon)));
});

it('never closes at once, over midnight either', () => {
  for (const day of DAYS.slice(0, 60)) {
    let before = at(0.4, day, 0);
    expect(Math.abs(before - at(0.4, day - 1, 24 * 60 - 0.01))).toBeLessThan(0.01);
    for (let minutes = 1; minutes < 24 * 60; minutes++) {
      const now = at(0.4, day, minutes);
      expect(now).toBeGreaterThanOrEqual(0);
      expect(now).toBeLessThanOrEqual(1);
      expect(Math.abs(now - before)).toBeLessThan(0.03);
      before = now;
    }
  }
});

it('goes by the month that each day is in, over the end of one too', () => {
  const june = { clouds: { gray: Array.from({ length: 12 }, (_, i) => (i === 5 ? 1 : 0)) } };
  const sky = (day: number, minutes: number) =>
    grayAt(june as unknown as ClimateConfig, undefined, { day, minutes }, 12);
  const first = Date.UTC(2026, 5, 1) / 86_400_000;
  expect([sky(first - 1, 700), sky(first, 700), sky(first + 30, 700)]).toEqual([0, 1, 0]);
  expect(sky(first, 0)).toBeCloseTo(0.5);
  expect(sky(first - 1, 24 * 60 - 0.01)).toBeCloseTo(0.5, 2);
});

it('is never gray in a city that says nothing about it', () => {
  expect(grayAt(undefined, 1, { day: 20_000, minutes: 700 }, 12)).toBe(0);
  expect(DAYS.some((day) => at(0, day, 700) > 0)).toBe(false);
});

it('keeps parasols shut and nobody hot under it, though it is as light as day', () => {
  expect(feltSun(70, 0)).toBe(70);
  expect(feltSun(70, 0.2)).toBe(70);
  const felt = feltSun(70, 1);
  expect(umbrellaShare(0, felt)).toBe(UMBRELLA.base);
  expect(hotAt(720, 0, 70)).toBe(true);
  expect(hotAt(720, 0, felt)).toBe(false);
  expect(felt).toBeGreaterThan(30);
  // Nor does dust whirl over the dry fields, on an afternoon that would have it.
  const still = { minutes: 14 * 60, rain: 0, wet: 0, wind: { strength: 0 }, storm: false };
  const dusty = (sunAltitude: number) =>
    dustiness({ ...still, sunAltitude, year: { dry: 1 } } as Parameters<typeof dustiness>[0]);
  expect(dusty(70)).toBe(1);
  expect(dusty(felt)).toBe(0);
  expect(feltSun(5, 1)).toBe(5);
  expect(feltSun(-20, 1)).toBe(-20);
});
