import { expect, it } from 'vitest';
import { lightWay, shadowFall, sunward } from './sunlight';

it('lights the roofs from the sun, and from the north-west without one', () => {
  const [x, y] = sunward({ azimuth: 90, altitude: 30 });
  expect(x).toBeCloseTo(1);
  expect(y).toBeCloseTo(0);
  for (const sun of [null, { azimuth: 90, altitude: -6 }]) {
    const [left, up] = sunward(sun);
    expect(left).toBeLessThan(0);
    expect(up).toBeLessThan(0);
  }
});

it('goes round from the one to the other while it is dusk, never at once', () => {
  let before = sunward({ azimuth: 245, altitude: 1 });
  for (let altitude = 0.9; altitude > -7; altitude -= 0.1) {
    const now = sunward({ azimuth: 245, altitude });
    expect(Math.hypot(...now)).toBeCloseTo(1);
    // A tenth of a degree is half a minute.
    expect(Math.hypot(now[0] - before[0], now[1] - before[1])).toBeLessThan(0.06);
    before = now;
  }
});

it('casts no shadow from a sun that has set', () => {
  expect(shadowFall({ azimuth: 245, altitude: -1 })).toEqual(shadowFall(null));
  expect(shadowFall(null)[2]).toBe(0);
});

const sun = { azimuth: 90, altitude: 40 };
const open = { sun, moonCast: undefined, daylight: 1, weather: { rain: 0, wind: null } };

it('has a lit side and a shaded one as long as the sun is out, and hardly any under a gray sky', () => {
  expect(lightWay(open)).toEqual(sunward(sun));
  const long = (cloudCover: number, over = {}) =>
    Math.hypot(...lightWay({ ...open, weather: { ...open.weather, cloudCover }, ...over }));
  expect(long(0.7)).toBeCloseTo(1);
  expect(long(0.9)).toBeLessThan(0.7);
  // It still comes from where the sun is.
  expect(long(1)).toBeGreaterThan(0.1);
  expect(long(1)).toBeLessThan(0.2);
  // At night the lamps and the moon light them, whatever the sky does.
  expect(long(1, { sun: null, daylight: 0 })).toBeCloseTo(1);
});

it('lights the roofs from the moon once things have a shadow under it', () => {
  const night = { ...open, sun: null, daylight: 0 };
  const under = (shade: number) => lightWay({ ...night, moonCast: { ...sun, shade } });
  lightWay(night).forEach((way, i) => expect(way).toBeCloseTo(sunward(null)[i]!));
  expect(under(1)[0]).toBeCloseTo(1);
  expect(under(1)[1]).toBeCloseTo(0);
  expect(under(0.01)[0]).toBeCloseTo(sunward(null)[0], 1);
  expect(Math.hypot(...under(0.6))).toBeCloseTo(1);
});
