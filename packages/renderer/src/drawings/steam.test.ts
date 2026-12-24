import { expect, it } from 'vitest';
import type { DrawingFrame } from './frame';
import { steamNow } from './steam';

type Seen = Parameters<typeof steamNow>[0];
const steam = (
  { wet = 0.5, rain = 0, cloudCover = 0, altitude = 45 } = {},
  over: Partial<Seen> = {},
) =>
  steamNow({
    sun: { altitude, azimuth: 90 },
    weather: { wet, rain, cloudCover } as DrawingFrame['weather'],
    ...{ daylight: 1, focused: false, metersPerPx: 0.05, box: [8, 16] },
    ...over,
  });

it('rises off wet streets once the rain is over and the sun is out', () => {
  expect(steam()).toBeGreaterThan(0.9);
  expect(steam({ rain: 1, wet: 1 })).toBe(0);
  expect(steam({ cloudCover: 1 })).toBe(0);
  expect(steam({ altitude: 5 })).toBe(0);
  expect(steam({ altitude: -20 }, { daylight: 0 })).toBe(0);
  expect(steam({}, { sun: null })).toBe(0);
});

it('is thickest as they dry, and gone when they have', () => {
  expect(steam({ wet: 1 })).toBeLessThan(steam({ wet: 0.6 }));
  expect(steam({ wet: 0.1 })).toBeLessThan(steam({ wet: 0.4 }));
  expect(steam({ wet: 0 })).toBe(0);
});

it('is not there from far up, where it would be specks', () => {
  expect(steam({}, { metersPerPx: 0.4 })).toBe(0);
  expect(steam({}, { focused: true })).toBe(0);
});
