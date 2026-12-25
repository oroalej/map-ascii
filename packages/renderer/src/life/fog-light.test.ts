import { describe, expect, it } from 'vitest';
import { fogHues, fogLight, goldenFog, NO_FOG_LIGHT } from './fog-light';
import { mistInk } from './mist';

const at = (altitude: number, weather = {}) =>
  fogLight({ sunAt: { azimuth: 100, altitude }, weather });

describe('the sun in the fog', () => {
  it('goes from rose over orange to gold, and leaves the fog as it is by night and by day', () => {
    for (const altitude of [-40, 60]) expect(at(altitude).share).toBe(0);
    expect(fogLight({ weather: {} })).toBe(NO_FOG_LIGHT);
    const [rose, orange, gold] = [at(-4), at(2), at(7)].map(({ color }) => color);
    expect(rose![2]).toBeGreaterThan(rose![1]);
    expect(orange![2]).toBeLessThan(0.3);
    expect(gold![1]).toBeGreaterThan(orange![1]);
    expect(at(2).share).toBe(1);
  });
  it('is brighter on the side of a bank that looks to it', () => {
    const { color, dim, way } = at(5);
    expect(Math.max(...color)).toBeGreaterThan(1.4 * Math.max(...dim));
    expect(way[0]).toBeGreaterThan(0.9);
  });
  it('comes through no closed sky, hardly through rain, and late into the mountain’s shadow', () => {
    expect(at(3, { cloudCover: 1 }).share).toBe(0);
    expect(at(3, { rain: 1 }).share).toBeLessThan(0.2);
    const shaded = at(3, { shaded: 1 });
    expect(shaded.share).toBeLessThan(0.3);
    expect(shaded.lit).toBe(1);
    // The sky's own color is there before the sun is.
    expect(at(-3).sky).toBeGreaterThan(0.5);
    expect(shaded.sky).toBe(0);
  });
  it('is talked of once it is plain, and the sun is up', () => {
    const talked = (altitude: number, cover = 0) => goldenFog({ azimuth: 100, altitude }, cover);
    expect([-2, 3, 8, 20].map((altitude) => talked(altitude))).toEqual([false, true, true, false]);
    expect(talked(3, 1)).toBe(false);
    expect(goldenFog(undefined, 0)).toBe(false);
  });
});

it('tells the two hues that any character of it is between, at full strength', () => {
  const light = at(3);
  const [dim, glow] = fogHues(light, mistInk(0.4));
  expect(Math.max(...dim!)).toBe(1);
  light.color.forEach((part, i) => expect(glow![i]).toBeCloseTo(part / Math.max(...light.color)));
});
