import { describe, expect, it } from 'vitest';
import { atCityMinutes, cityTime } from './clock';
import { GOLDEN, goldenAltitude, goldenMinutes, type GoldenTime } from './golden';
import { daylight, solarAltitude } from './sun';

const KINDS: GoldenTime[] = ['sunrise', 'sunset'];
/** Altitudes 10 times a second, for as long as one plays. */
const play = (kind: GoldenTime) =>
  Array.from({ length: GOLDEN.seconds * 10 + 1 }, (_, i) => goldenAltitude(kind, i / 10));

describe('goldenAltitude', () => {
  it('goes one way, from before the light changes to where it is best, and stays', () => {
    for (const kind of KINDS) {
      const [from, to] = GOLDEN[kind];
      const altitudes = play(kind);
      expect(altitudes[0]).toBe(from);
      expect(altitudes.at(-1)).toBe(to);
      expect(goldenAltitude(kind, Infinity)).toBe(to);
      const steps = altitudes.slice(1).map((a, i) => (a - altitudes[i]!) * Math.sign(to - from));
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
      // Slower and slower: it comes to rest without a stop.
      expect(steps.every((step, i) => i === 0 || step <= steps[i - 1]! + 1e-9)).toBe(true);
    }
  });

  it('spends most of its time with the sun within 5 degrees above the horizon', () => {
    for (const kind of KINDS) {
      const altitudes = play(kind);
      const low = altitudes.filter((a) => a >= 0 && a <= 5).length;
      expect(low / altitudes.length).toBeGreaterThan(0.55);
    }
  });

  it('has the light change too little at a time to be seen as steps', () => {
    for (const kind of KINDS) {
      const light = play(kind).map(daylight);
      const steps = light.slice(1).map((l, i) => Math.abs(l - light[i]!));
      expect(Math.max(...steps)).toBeLessThan(0.004);
    }
  });
});

describe('goldenMinutes', () => {
  const lng = 123.185,
    lat = 13.62;
  const manila = { timezone: 'Asia/Manila', lng };
  const clock = (kind: GoldenTime, altitude: number, day: string) =>
    goldenMinutes(kind, altitude, new Date(day), manila, lng, lat);

  it('finds the hour of the city’s day at which the sun stands that high', () => {
    // Naga's almanac has the sun up at 06:07 and down at 17:27, its rim at the horizon.
    const december = '2026-12-24T04:00:00Z';
    expect(Math.abs(clock('sunrise', -0.83, december) - (6 * 60 + 7))).toBeLessThan(3);
    expect(Math.abs(clock('sunset', -0.83, december) - (17 * 60 + 27))).toBeLessThan(3);
    for (const day of [december, '2026-03-20T15:59:00Z', '2026-06-20T16:00:00Z'])
      for (const kind of KINDS)
        for (const altitude of GOLDEN[kind]) {
          const minutes = clock(kind, altitude, day);
          const at = atCityMinutes(new Date(day), manila, minutes);
          expect(solarAltitude(at, lng, lat)).toBeCloseTo(altitude, 2);
          expect(minutes < 12 * 60).toBe(kind === 'sunrise');
          expect(cityTime(at, manila).day).toBe(cityTime(new Date(day), manila).day);
        }
  });

  it('goes by the sun in a city without a time zone, wherever that is', () => {
    for (const lng of [-179, -60, 0, 75, 179]) {
      const date = new Date('2026-12-24T04:00:00Z');
      const minutes = goldenMinutes('sunset', 1.5, date, { lng }, lng, lat);
      expect(solarAltitude(atCityMinutes(date, { lng }, minutes), lng, lat)).toBeCloseTo(1.5, 1);
      expect(minutes).toBeGreaterThan(16 * 60);
      expect(minutes).toBeLessThan(19 * 60);
    }
  });

  it('follows a sun that sets after the city’s midnight', () => {
    // Reykjavik's clock is an hour and a half ahead of its sun.
    const zone = { timezone: 'Atlantic/Reykjavik', lng: -21.9 };
    const date = new Date('2026-06-21T12:00:00Z');
    const minutes = goldenMinutes('sunset', -0.83, date, zone, zone.lng, 64.15);
    expect(minutes).toBeGreaterThan(24 * 60);
    expect(minutes).toBeLessThan(24.5 * 60);
  });

  it('takes the closest there is where the sun stays up, or down, all day', () => {
    const zone = { timezone: 'Arctic/Longyearbyen', lng: 15.6 };
    const at = (kind: GoldenTime, date: Date) => {
      const minutes = goldenMinutes(kind, GOLDEN[kind][1], date, zone, zone.lng, 78.2);
      const moment = atCityMinutes(date, zone, minutes);
      return { minutes, altitude: solarAltitude(moment, zone.lng, 78.2) };
    };
    for (const kind of KINDS) {
      const winter = at(kind, new Date('2026-12-21T12:00:00Z'));
      expect(Math.abs(winter.minutes - 12 * 60)).toBeLessThan(30);
      expect(winter.altitude).toBeLessThan(0);
      const summer = at(kind, new Date('2026-06-21T12:00:00Z'));
      // By that summer clock the sun is lowest around one in the morning.
      expect(summer.altitude).toBeCloseTo(11.7, 0);
    }
  });
});
