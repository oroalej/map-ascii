import { expect, it } from 'vitest';
import { shadowFall, sunward } from './sunlight';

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
