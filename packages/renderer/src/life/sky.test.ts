import { describe, expect, it } from 'vitest';
import { project } from '../camera';
import { placeGrid } from '../grid';
import {
  cloudCover,
  cloudLine,
  creptFog,
  driftClouds,
  FOG,
  MIST,
  mistAmount,
  moonThrough,
  morningMist,
  nightFog,
  shadowAt,
  SKY,
  skyAnchor,
  skyGrid,
  skyMeters,
  skyNoise,
} from './sky';

it('seeds cover and spatial octaves independently and deterministically', () => {
  const at = new Date('2026-07-10T04:00:00Z');
  expect(cloudCover(at, 12)).toBe(cloudCover(new Date(at), 12));
  expect(cloudCover(at, 12)).not.toBe(cloudCover(at, 15));
  expect(skyNoise([23, 57], SKY.coarseCells, 12)).not.toBe(skyNoise([23, 57], SKY.coarseCells, 15));
  expect(skyAnchor([122, 12, 124, 14]).seed).toBe(skyAnchor([122.000001, 12, 124, 14]).seed);
});

it('keeps a smooth bounded cover curve with near-clear spells over thirty days', () => {
  const start = Date.parse('2026-07-01T00:00:00Z');
  const seed = skyAnchor([123.05, 13.5, 123.5, 13.8]).seed;
  let clear = 0,
    previous = cloudCover(new Date(start - 60_000), seed),
    maxDelta = 0;
  let min = Infinity,
    max = -Infinity;
  for (let i = 0; i < 30 * 24 * 60; i++) {
    const cover = cloudCover(new Date(start + i * 60_000), seed);
    min = Math.min(min, cover);
    max = Math.max(max, cover);
    maxDelta = Math.max(maxDelta, Math.abs(cover - previous));
    if (cover < 0.1) clear++;
    previous = cover;
  }
  expect(min).toBeGreaterThanOrEqual(0);
  expect(max).toBeLessThanOrEqual(0.75);
  expect(clear / (30 * 24 * 60)).toBeGreaterThanOrEqual(0.3);
  expect(clear / (30 * 24 * 60)).toBeLessThanOrEqual(0.5);
  expect(maxDelta).toBeLessThanOrEqual(0.02);
});

it('always has some clouds by day, and leaves the night its clear skies', () => {
  const start = Date.parse('2026-07-01T00:00:00Z');
  const seed = skyAnchor([123.05, 13.5, 123.5, 13.8]).seed;
  const covers = (day: number) =>
    Array.from({ length: 24 * 30 }, (_, i) =>
      cloudCover(new Date(start + i * 3600_000), seed, 0, day),
    );
  const [day, dusk, night] = [covers(1), covers(0.5), covers(0)];
  expect(Math.min(...day)).toBe(SKY.fair);
  expect(Math.min(...dusk)).toBe(SKY.fair / 2);
  expect(Math.min(...night)).toBe(0);
  // Where there are more than that, it makes no difference.
  day.forEach((cover, i) => expect(cover).toBe(Math.max(SKY.fair, night[i]!)));
});

it('shades as much of the ground as the sky is covered, with a narrow rim', () => {
  for (const cover of [0.1, SKY.fair, 0.5, SKY.maxCover, 0.9]) {
    const shades = Array.from({ length: 20_000 }, (_, i) =>
      shadowAt([(i * 7919.3) % SKY.wrap, (i * 104729.7) % SKY.wrap], cover, [0, 0], 12),
    );
    const share = shades.reduce((sum, shade) => sum + shade, 0) / shades.length;
    expect(Math.abs(share - cover), `${cover}`).toBeLessThan(0.05);
    const rim = shades.filter((shade) => shade > 0 && shade < 1).length / shades.length;
    expect(rim, `${cover}`).toBeLessThan(0.06);
  }
  // And it closes without a jump.
  for (let cover = 0; cover < 1; cover += 0.01)
    expect(Math.abs(cloudLine(cover + 0.01) - cloudLine(cover))).toBeLessThan(0.04);
});

it('closes the sky under a passing shower from whatever cover there is, up to overcast', () => {
  const at = new Date('2026-07-10T04:00:00Z');
  const cover = cloudCover(at, 12);
  expect(cloudCover(at, 12, 0)).toBe(cover);
  expect(cloudCover(at, 12, 0.5)).toBeCloseTo((cover + 1) / 2);
  expect(cloudCover(at, 12, 1)).toBe(1);
});

it('lets most of the moon through broken clouds, and a fifth through a closed sky', () => {
  expect(moonThrough(0)).toBe(1);
  expect(moonThrough(SKY.fair)).toBeGreaterThan(0.9);
  expect(moonThrough(SKY.maxCover)).toBeGreaterThan(0.5);
  expect(moonThrough(1)).toBeCloseTo(0.2);
});

it('tiles both octaves continuously, including negative coordinates and both wrap axes', () => {
  for (const scale of [SKY.coarseCells, SKY.fineCells]) {
    for (let i = 0; i < 500; i++) {
      const x = i * 23.37 - SKY.wrap,
        y = i * 39.91 - 2 * SKY.wrap;
      const a = skyNoise([x, y], scale, 913);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
      expect(Math.abs(a - skyNoise([x + 1, y + 1], scale, 913))).toBeLessThanOrEqual(0.05);
      expect(skyNoise([x + SKY.wrap, y - SKY.wrap], scale, 913)).toBeCloseTo(a, 10);
      expect(
        Math.abs(skyNoise([8191.9, y], scale, 913) - skyNoise([0, y], scale, 913)),
      ).toBeLessThan(0.05);
      expect(
        Math.abs(skyNoise([x, 8191.9], scale, 913) - skyNoise([x, 0], scale, 913)),
      ).toBeLessThan(0.05);
    }
  }
});

it('makes endpoint cover uniform and moves patches downwind without changing their shape', () => {
  for (const at of [
    [0, 0],
    [278, 193],
    [-500, 12000],
  ] as const) {
    expect(shadowAt(at, 0, [8, 9], 12)).toBe(0);
    expect(shadowAt(at, 1, [8, 9], 12)).toBe(1);
    expect(shadowAt([at[0] + 32, at[1] - 50], 0.6, [40, -41], 12)).toBeCloseTo(
      shadowAt(at, 0.6, [8, 9], 12),
      10,
    );
  }
});

it('anchors the same ground point across pan, zoom, density and DPR', () => {
  const anchor = skyAnchor([123.05, 13.5, 123.5, 13.8]);
  const point = [123.183, 13.623] as const;
  const projected = project(...point, 0);
  const ground = [
    (projected[0] - anchor.point[0]) * anchor.meters,
    (projected[1] - anchor.point[1]) * anchor.meters,
  ] as const;
  // The same place for what asks without a grid.
  const [east, south] = skyMeters(anchor, point);
  expect(skyNoise([east, south], SKY.fineCells, 1)).toBeCloseTo(
    skyNoise(ground, SKY.fineCells, 1),
    8,
  );
  for (const zoom of [14, 18])
    for (const w of [8, 5])
      for (const dpr of [1, 2]) {
        const placement = placeGrid(
          { camera: { lng: 123.19, lat: 13.62, zoom }, dpr, width: 800, height: 600 },
          { w: w * dpr, h: w * 1.8 * dpr },
          160,
          80,
        );
        const grid = skyGrid(anchor, placement.world!);
        const local = placement.toCell(...point);
        const meters = [
          grid.meterOrigin[0] + local[0] * grid.meterStep[0],
          grid.meterOrigin[1] + local[1] * grid.meterStep[1],
        ] as const;
        expect(shadowAt(meters, 0.6, [12, 23], anchor.seed)).toBeCloseTo(
          shadowAt(ground, 0.6, [12, 23], anchor.seed),
          8,
        );
      }
});

it('freezes displacement for reduced motion, clamps elapsed time and wraps both axes', () => {
  const offset = [8191, 1] as const,
    wind = { dir: [1, -1] as [number, number], strength: 0.7, from: 315 };
  expect(driftClouds(offset, wind, 10, true)).toBe(offset);
  expect(driftClouds(offset, wind, 10, false)).toEqual([1.5, 8190.5]);
  expect(driftClouds(offset, wind, -1, false)).toEqual(offset);
});

describe('dawn mist', () => {
  it('rises before sunrise, holds, and is gone by 14 degrees', () => {
    const at = (altitude: number) => mistAmount(altitude, 1, 1, false);
    expect(at(-20)).toBe(0);
    expect(at(MIST.start)).toBe(0);
    expect(at(-4)).toBeCloseTo(0.5);
    expect(at(0)).toBe(1);
    expect(at(MIST.hold)).toBe(1);
    expect(at(8)).toBeGreaterThan(0);
    expect(at(8)).toBeLessThan(1);
    expect(at(MIST.gone)).toBe(0);
    expect(at(60)).toBe(0);
  });

  it('stays longer over the fields, and burns off there by 34 degrees', () => {
    const at = (altitude: number, band?: typeof FOG) => mistAmount(altitude, 1, 1, false, band);
    for (const altitude of [-8, -4, 0, 3]) expect(at(altitude, FOG)).toBe(at(altitude));
    for (const altitude of [5, 10, 14, 30]) expect(at(altitude, FOG)).toBeGreaterThan(at(altitude));
    expect(at(FOG.gone, FOG)).toBe(0);
    expect(mistAmount(0, 1, 1, true, FOG)).toBe(0);
    const evening = { month: 6, day: 20_000, minutes: 1090 };
    expect(morningMist(Array<number>(12).fill(1), evening, 0, 7, false, FOG)).toBe(0);
  });

  it('thins out by noon where the sun stays too low to burn it off', () => {
    const at = (minutes: number, altitude: number, band?: typeof FOG) =>
      morningMist(Array<number>(12).fill(1), { month: 12, day: 20_000, minutes }, altitude, 7, false, band); // prettier-ignore
    // A winter's day at 51 degrees north, whose sun climbs to 15.
    const day = (band?: typeof FOG) =>
      Array.from({ length: 13 }, (_, i) => at(540 + 15 * i, 4 + (11 * i) / 12, band));
    for (const amounts of [day(FOG), day()])
      for (const [i, amount] of amounts.slice(1).entries()) {
        expect(amount).toBeLessThanOrEqual(amounts[i]!);
        expect(amounts[i]! - amount).toBeLessThan(0.2);
      }
    expect(day(FOG)[6]).toBeGreaterThan(0.2);
    expect(day(FOG)[12]).toBe(0);
    // Until nine it goes by the sun alone.
    expect(at(540, 10, FOG)).toBe(at(400, 10, FOG));
  });

  it('creeps over the fields by the clock, so everyone sees it in the same place', () => {
    const at = 1_798_000_000,
      dir = [0.6, -0.8] as const;
    const [x, y] = creptFog(at, dir);
    for (const v of [x, y]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(SKY.wrap);
    }
    // Ten seconds on, by so much, but for where the sky comes round again.
    const [u, v] = creptFog(at + 10, dir);
    const apart = (to: number, from: number) =>
      ((to - from + 1.5 * SKY.wrap) % SKY.wrap) - SKY.wrap / 2;
    expect(apart(u, x)).toBeCloseTo(10 * FOG.creep * dir[0], 5);
    expect(apart(v, y)).toBeCloseTo(10 * FOG.creep * dir[1], 5);
  });

  it('scales with the month and varies from 60 % to all of it by day', () => {
    expect(mistAmount(0, 0.5, 1, false)).toBeCloseTo(0.5);
    expect(mistAmount(0, 0.5, 0, false)).toBeCloseTo(0.3);
    expect(mistAmount(0, 0, 1, false)).toBe(0);
  });

  it('lifts in a storm', () => {
    expect(mistAmount(0, 1, 1, true)).toBe(0);
  });

  const months = Array.from({ length: 12 }, (_, i) => (i + 1) / 12);
  const at = (minutes: number, month = 6, day = 20_000) => ({ minutes, month, day });

  it('comes only in the morning, though dusk passes the same altitudes', () => {
    expect(morningMist(months, at(330), 0, 7, false)).toBeGreaterThan(0);
    expect(morningMist(months, at(1090), 0, 7, false)).toBe(0);
  });

  it('is absent without the pack key, and follows its month', () => {
    expect(morningMist(undefined, at(330), 0, 7, false)).toBe(0);
    expect(morningMist(months, at(330, 12), 0, 7, false)).toBeGreaterThan(
      morningMist(months, at(330, 1), 0, 7, false),
    );
  });

  it('differs from day to day by the same hash for every visitor', () => {
    const days = Array.from({ length: 30 }, (_, i) =>
      morningMist(months, at(330, 6, 20_000 + i), 0, 7, false),
    );
    expect(new Set(days).size).toBeGreaterThan(10);
    expect(morningMist(months, at(330, 6, 20_000), 0, 7, false)).toBe(days[0]);
    const min = 0.5 * MIST.dayBase - 1e-9;
    for (const amount of days) {
      expect(amount).toBeGreaterThanOrEqual(min);
      expect(amount).toBeLessThanOrEqual(0.5);
    }
  });

  it('drifts slower than the clouds, held by reduced motion', () => {
    const wind = { dir: [1, 0] as [number, number], strength: 1, from: 270 };
    const clouds = driftClouds([100, 100], wind, 0.2, false);
    const mist = driftClouds([100, 100], wind, 0.2, false, MIST.speed);
    expect(mist[0] - 100).toBeCloseTo((clouds[0] - 100) * MIST.speed);
    const held = [5, 5] as const;
    expect(driftClouds(held, wind, 0.2, true, MIST.speed)).toBe(held);
  });
});

it('knows in the evening how foggy the morning after it will be', () => {
  const months = Array<number>(12).fill(0.6);
  const at = (day: number, minutes: number, storm = false) =>
    nightFog(months, { month: 1, day, minutes }, 7, storm);
  const nights = [...Array(12).keys()].map((day) => at(day, 1300));
  nights.forEach((foggy, day) => {
    expect(at(day + 1, 200)).toBe(foggy);
    // As much as the fields get when their fog is at its most.
    const best = morningMist(months, { month: 1, day: day + 1, minutes: 350 }, FOG.full, 7, false, FOG); // prettier-ignore
    expect(foggy).toBeCloseTo(best);
  });
  expect(new Set(nights).size).toBe(12);
  expect(at(3, 1300, true)).toBe(0);
  expect(nightFog(undefined, { month: 1, day: 3, minutes: 0 }, 7, false)).toBe(0);
});

it('has no other fog after midnight than before it, also as a month ends', () => {
  const months = [0.7, 0.7, 0.55, 0.2, ...Array<number>(8).fill(0.5)];
  // 31 March 2026, and 1 April.
  const last = Date.UTC(2026, 2, 31) / 86_400_000;
  const at = (month: number, day: number, minutes: number) =>
    nightFog(months, { month, day, minutes }, 7, false);
  expect(at(3, last, 1439)).toBe(at(4, last + 1, 0));
  // A month that the visitor chose stays.
  expect(at(1, last, 1439)).toBe(at(1, last + 1, 0));
});
