import { expect, it } from 'vitest';
import { cloudLight } from './light';

const day = { daylight: 1, moon: 0, closed: 0 };
const sum = (color: readonly number[]) => color.reduce((all, part) => all + part, 0);

it('is lit from where the sun stands, from a side even at noon', () => {
  const east = cloudLight({ azimuth: 90, altitude: 20 }, day).sunward;
  expect(east[0]).toBeGreaterThan(0.9);
  expect(east[1]).toBeCloseTo(0);
  // South is down the map.
  expect(cloudLight({ azimuth: 180, altitude: 40 }, day).sunward[1]).toBeGreaterThan(0.7);
  const noon = cloudLight({ azimuth: 180, altitude: 88 }, day).sunward;
  expect(Math.hypot(...noon)).toBeCloseTo(1);
  expect(noon[1]).toBeGreaterThan(0.6);
});

it('casts its shadow away from the sun, longer the lower that is, and never without end', () => {
  // The shader looks up the cloud from its shadow, which is toward the sun.
  const far = (altitude: number) => cloudLight({ azimuth: 270, altitude }, day).cast;
  expect(far(60)[0]).toBeLessThan(0);
  expect(far(35)[0]).toBeLessThan(far(60)[0]);
  expect(far(3)).toEqual(far(20));
});

it('goes from white over rose to a dim blue, brighter under the moon', () => {
  const lit = (altitude: number, moon = 0) =>
    cloudLight({ azimuth: 250, altitude }, { ...day, moon }).lit;
  const [r, , b] = lit(40);
  expect(b).toBeGreaterThanOrEqual(r);
  const [red, green, blue] = lit(-2);
  expect(red).toBeGreaterThan(green);
  expect(green).toBeGreaterThan(blue);
  const heights = [40, 5, -2, -8, -20].map((altitude) => sum(lit(altitude)));
  expect(heights).toEqual([...heights].sort((a, b) => b - a));
  expect(sum(lit(-20, 1))).toBeGreaterThan(1.15 * sum(lit(-20)));
  // Never so dark that they would be holes in the forest.
  const night = cloudLight({ azimuth: 250, altitude: -20 }, day);
  expect(night.lit[2]).toBeGreaterThan(night.lit[0]);
  expect(sum(night.dim)).toBeGreaterThan(1.3);
  // By day the moon adds nothing.
  expect(lit(40, 1)).toEqual(lit(40));
});

it('is grey and shades nothing under a closed sky, nor at night', () => {
  const sun = { azimuth: 200, altitude: 50 };
  const closed = cloudLight(sun, { ...day, closed: 1 });
  expect(closed.dark).toBe(0);
  expect(sum(closed.lit)).toBeLessThan(0.7 * sum(cloudLight(sun, day).lit));
  expect(cloudLight(sun, day).dark).toBeGreaterThan(0.4);
  expect(cloudLight({ azimuth: 0, altitude: -40 }, { ...day, daylight: 0 }).dark).toBe(0);
});

it('is dark slate while it rains there, and lighter again after', () => {
  const sun = { azimuth: 200, altitude: 50 };
  const [dry, half, wet] = [0, 0.5, 1].map((dark) => cloudLight(sun, { ...day, dark }));
  expect(sum(wet!.lit)).toBeLessThan(0.8 * sum(dry!.lit));
  expect(sum(half!.lit)).toBeLessThan(sum(dry!.lit));
  expect(sum(wet!.lit)).toBeLessThan(sum(half!.lit));
  expect(sum(wet!.dim)).toBeLessThan(sum(wet!.lit));
  const [red, , blue] = wet!.lit;
  expect(blue).toBeGreaterThan(red);
});
