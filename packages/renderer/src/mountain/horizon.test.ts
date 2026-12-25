import type { Relief } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { horizon, MountainShadow, SHADOW } from './horizon';

/** Flat land at 10 m over [123, 13.6, 123.2, 13.7], and a wall of 2,000 m some 5 km past its east. */
const relief: Relief = {
  bounds: [123, 13.6, 123.2, 13.7],
  cols: 20,
  rows: 10,
  unit: 10,
  heights: Array<number>(200).fill(1),
  around: {
    bounds: [122.9, 13.5, 123.4, 13.8],
    cols: 50,
    rows: 30,
    unit: 20,
    heights: Array.from({ length: 1500 }, (_, i) => (i % 50 >= 35 ? 100 : 0)),
  },
};
const EAST = 90,
  WEST_END = [123.045, 13.65] as const,
  EAST_END = [123.195, 13.65] as const;
const lit = 1;

describe('how high the land stands', () => {
  it('is as high as the wall looks from there, and nothing the other way', () => {
    const [toEast, toWest] = [horizon(relief, EAST), horizon(relief, 270)];
    // 1,980 m over the eye, 0.055 degrees away.
    const near = (Math.atan(1980 / (0.055 * 111_320 * Math.cos((13.65 * Math.PI) / 180))) * 180) / Math.PI; // prettier-ignore
    expect(Math.abs(toEast[5 * 20 + 19]! - near)).toBeLessThan(2.5);
    expect(toEast[5 * 20 + 4]!).toBeLessThan(near / 2);
    expect(Math.max(...toWest)).toBe(0);
  });
  it('grows toward the wall', () => {
    const row = horizon(relief, EAST).slice(100, 120);
    expect([...row]).toEqual([...row].sort((a, b) => a - b));
  });
  it('is flat for a file that has nothing of the land around', () => {
    const { around: _, ...alone } = relief;
    expect(Math.max(...horizon(alone, EAST))).toBe(0);
  });
});

describe('the shadow through a morning', () => {
  it('lies over it all at first light, pulls back toward the mountain, and is gone by day', () => {
    const shadow = new MountainShadow(relief);
    const at = (altitude: number, [lng, lat]: readonly [number, number]) => {
      shadow.follow({ azimuth: EAST, altitude }, lit);
      return shadow.at(lng, lat);
    };
    expect(at(1, WEST_END)).toBe(1);
    expect(at(1, EAST_END)).toBe(1);
    expect(at(8, WEST_END)).toBe(0);
    expect(at(8, EAST_END)).toBe(1);
    expect(at(25, EAST_END)).toBe(0);
    expect(at(60, EAST_END)).toBe(0);
    expect(at(-5, EAST_END)).toBe(0);
  });
  it('lies only where the mountain is between a place and the sun', () => {
    const shadow = new MountainShadow(relief);
    shadow.follow({ azimuth: 45, altitude: 25 }, lit);
    expect(shadow.at(...WEST_END)).toBe(0);
    // In the evening it falls the other way.
    shadow.follow({ azimuth: 270, altitude: 3 }, lit);
    expect(shadow.strength).toBe(0);
  });
  it('knows whether any of it falls in a view', () => {
    const shadow = new MountainShadow(relief);
    const around = ([lng, lat]: readonly [number, number]) =>
      shadow.fallsIn([lng - 0.004, lat - 0.004, lng + 0.004, lat + 0.004]);
    expect(around(EAST_END)).toBe(false);
    shadow.follow({ azimuth: EAST, altitude: 8 }, lit);
    expect([around(EAST_END), around(WEST_END)]).toEqual([true, false]);
    expect(shadow.fallsIn([122, 13, 124, 14])).toBe(true);
    // Past the relief it is as at its edge.
    expect(around([123.3, 13.65])).toBe(true);
    shadow.follow({ azimuth: EAST, altitude: 60 }, lit);
    expect(around(EAST_END)).toBe(false);
  });
  it('is as plain as the sky is open', () => {
    const shadow = new MountainShadow(relief);
    shadow.follow({ azimuth: EAST, altitude: 3 }, 0.4);
    expect(shadow.at(...EAST_END)).toBeCloseTo(0.4);
    shadow.follow({ azimuth: EAST, altitude: 3 }, 0);
    expect(shadow.at(...EAST_END)).toBe(0);
  });
  it('is told anew only when it has moved, and has a soft edge between the shader’s ends', () => {
    const shadow = new MountainShadow(relief);
    shadow.follow({ azimuth: 90.2, altitude: 5 }, lit);
    const { version } = shadow;
    shadow.follow({ azimuth: 90.2, altitude: 5 }, lit);
    expect(shadow.version).toBe(version);
    shadow.follow({ azimuth: 90.4, altitude: 5.5 }, lit);
    expect(shadow.version).toBe(version + 1);
    const over = [...shadow.over].map((v) => ((v - 128) / 127) * SHADOW.span);
    expect(Math.min(...over)).toBeLessThan(0);
    expect(Math.max(...over)).toBeGreaterThan(0);
  });
});
