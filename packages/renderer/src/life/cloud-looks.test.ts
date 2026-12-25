import type { ClimateConfig, CloudLook } from '@atlas/shared';
import { expect, it } from 'vitest';
import { windFrom } from '../glyphs/select';
import { CLOUDS, cloudField, cloudSeason } from './cloud-looks';
import { SAME_CLOUDS, shadowAt, SKY, type CloudField, type Meters } from './sky';
import { WIND_TURN } from './wind';

const LOOKS = Object.keys(CLOUDS) as CloudLook[];
const COVER = 0.5;
const shade = (at: Meters, field: CloudField) => shadowAt(at, COVER, [0, 0], 12, field);
const spots = Array.from({ length: 4000 }, (_, i): Meters => [
  (i * 7919.3) % SKY.wrap,
  (i * 104729.7) % SKY.wrap,
]);
/** How often two places so far apart are both in the sun or both in a shadow. */
const alike = (field: CloudField, [x, y]: Meters) =>
  spots.filter((at) => shade(at, field) > 0.5 === shade([at[0] + x, at[1] + y], field) > 0.5)
    .length / spots.length;

it('tiles each look, whichever way the wind blows, and shades the same share of the ground', () => {
  for (const look of LOOKS)
    for (const from of [0, 45, 70, 90, 225, 330]) {
      const field = cloudField(look, from);
      for (const at of spots.slice(0, 60)) {
        expect(shade([at[0] + SKY.wrap, at[1]], field)).toBeCloseTo(shade(at, field), 6);
        expect(shade([at[0], at[1] - SKY.wrap], field)).toBeCloseTo(shade(at, field), 6);
      }
      const share = spots.reduce((sum, at) => sum + shade(at, field), 0) / spots.length;
      expect(Math.abs(share - COVER), `${look} ${from}`).toBeLessThan(0.1);
    }
});

it('has small puffs, large heaps that take their time, and rows along the wind', () => {
  const [puffs, heaps, rows] = (['puffs', 'heaps', 'rows'] as const).map((look) =>
    cloudField(look, 45),
  );
  const far = (field: CloudField) => alike(field, [150, 0]);
  expect(far(heaps!)).toBeGreaterThan(far(SAME_CLOUDS) + 0.05);
  expect(far(puffs!)).toBeLessThan(far(SAME_CLOUDS) - 0.05);
  expect(heaps!.speed).toBeLessThan(puffs!.speed);
  for (const from of [0, 45, 90, 225]) {
    const [x, y] = windFrom(from);
    const field = cloudField('rows', from);
    expect(alike(field, [200 * x, 200 * y])).toBeGreaterThan(
      alike(field, [-200 * y, 200 * x]) + 0.1,
    );
  }
  expect(alike(rows!, [-140, 140])).toBeGreaterThan(alike(rows!, [140, 140]) + 0.1);
});

const climate = {
  wind: [{ months: [1], from: 45, strength: 'breeze' }],
  default: { from: 90, strength: 'calm' },
  source: 'test',
  clouds: {
    looks: Array.from({ length: 12 }, (_, month) => (month === 0 ? 'rows' : 'puffs')),
    gray: Array.from({ length: 12 }, () => 0),
    source: 'test',
  },
} as unknown as ClimateConfig;

it('fades one season’s clouds before the next one’s come up, and keeps them within it', () => {
  const now = cloudSeason(climate);
  const rows = now(1, 0, false);
  expect(rows).toEqual({ base: cloudField('rows', 45), share: 1 });
  expect(now(1, 5, false).base).toBe(rows.base);
  expect(now(3, 10, false)).toEqual(rows);
  const half = now(3, 10 + WIND_TURN / 2, false);
  expect(half).toEqual({ base: cloudField('puffs', 90), share: 0 });
  // Nothing fades between two months with the same clouds.
  for (const later of [1, 1 + WIND_TURN / 2, 1 + WIND_TURN])
    expect(now(4, 10 + WIND_TURN + later, false)).toEqual({ base: half.base, share: 1 });
  // Where motion is reduced nothing fades.
  expect(cloudSeason(climate)(1, 0, true).share).toBe(1);
  const still = cloudSeason(climate);
  still(1, 0, true);
  expect(still(3, 1, true)).toEqual({ base: half.base, share: 1 });
  expect(still(3, 2 + WIND_TURN, false)).toEqual({ base: half.base, share: 1 });
});

it('is the same all year in a city that says nothing about it', () => {
  const now = cloudSeason({ ...climate, clouds: undefined });
  for (const month of [1, 7])
    expect(now(month, month, false)).toEqual({ base: SAME_CLOUDS, share: 1 });
});
