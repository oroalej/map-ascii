import { expect, it } from 'vitest';
import { deckFall } from './bridges';

type Frame = Parameters<typeof deckFall>[0];
const frame = (over: Partial<Frame>) =>
  ({
    view: { camera: { lng: 0, lat: 0, zoom: 19.5 } },
    sun: null,
    daylight: 0,
    shadows: 1,
    weather: { rain: 0, wind: null },
    ...over,
  }) as Frame;
const west = { azimuth: 270, altitude: 45 };
const day = { sun: west, daylight: 1 };
const far = (over: Partial<Frame>) => deckFall(frame(over)).east;

it('throws a deck’s shadow away from the sun, and none under a gray sky', () => {
  expect(far(day)).toBeGreaterThan(0.7);
  expect(far({ ...day, sun: { ...west, azimuth: 90 } })).toBeLessThan(-0.7);
  expect(deckFall(frame({ ...day, weather: { rain: 0, wind: null, cloudCover: 1 } }))).toEqual(
    expect.objectContaining({ east: 0, strength: 0 }),
  );
});

it('does the same under a bright moon, and nothing on another night', () => {
  expect(far({ moonCast: { ...west, shade: 1 } })).toBeGreaterThan(0.7);
  expect(far({})).toBeCloseTo(0);
  // A tier without buildings' shadows has none of the moon's.
  expect(far({ moonCast: { ...west, shade: 1 }, shadows: 0 })).toBeCloseTo(0);
});
