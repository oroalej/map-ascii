import { describe, expect, it } from 'vitest';
import { fogHues, NEAR, pure } from './fog-hues';
import { fogLight, goldenFog, NO_FOG_LIGHT } from './fog-light';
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
    const talked = (altitude: number, cloudCover = 0, shaded = 0) =>
      goldenFog({ azimuth: 100, altitude }, { cloudCover, shaded });
    expect([-2, 3, 8, 20].map((altitude) => talked(altitude))).toEqual([false, true, true, false]);
    expect(talked(3, 1)).toBe(false);
    // Whoever still stands in the mountain's shadow sees gray fog.
    expect(talked(3, 0, 1)).toBe(false);
    expect(goldenFog(undefined, { cloudCover: 0, shaded: 0 })).toBe(false);
  });
});

it('tells the two hues that any character of it is between', () => {
  const light = at(3);
  const [dim, glow] = fogHues(light, mistInk(0.4));
  pure(light.dim).forEach((part, i) => expect(dim![i]).toBeCloseTo(part));
  pure(light.color).forEach((part, i) => expect(glow![i]).toBeCloseTo(part));
});

it('knows every ink of the fog by them, however bright it is, and no grass', () => {
  for (const altitude of [-4, 1, 4, 9, 14]) {
    const light = at(altitude),
      ink = mistInk(0.4);
    const [dim, glow] = fogHues(light, ink) as [number[], number[]];
    const span = glow.map((part, i) => part - dim[i]!);
    /** The shader's `foggy`. */
    const away = (color: number[]) => {
      const off = pure(color).map((part, i) => part - dim[i]!);
      const dot = (a: number[], b: number[]) => a.reduce((sum, part, i) => sum + part * b[i]!, 0);
      const along = Math.max(0, Math.min(1, dot(off, span) / Math.max(0.0001, dot(span, span))));
      return Math.hypot(...off.map((part, i) => part - along * span[i]!));
    };
    for (const sunny of [0, 0.3, 0.7, 1])
      for (const bright of [0.5, 1, 1.4]) {
        // `sunned` and `shining`, in the eight bits that a pick has.
        const lit = ink.map((part, i) => {
          const sun = light.dim[i]! + (light.color[i]! - light.dim[i]!) * sunny;
          return bright * (part + (sun - part) * light.share);
        });
        const most = Math.max(1, ...lit);
        expect(away(lit.map((part) => Math.round((255 * part) / most) / 255))).toBeLessThan(NEAR);
      }
    expect(away([0.3, 0.6, 0.25])).toBeGreaterThan(NEAR);
  }
});
