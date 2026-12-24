import type { ClimateConfig } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { betweenYears, EVERGREEN, sameYear, turned, yearAt } from './year';

const months = (of: Record<number, number>, otherwise = 0) =>
  Array.from({ length: 12 }, (_, i) => of[i + 1] ?? otherwise);
const climate: ClimateConfig = {
  wind: [],
  default: { from: 90, strength: 'breeze' },
  source: 'Synthetic',
  grass: { dry: months({ 4: 0.6 }), source: 'Synthetic' },
  rivers: { level: months({ 4: -1, 11: 1 }), source: 'Synthetic' },
  trees: {
    mix: { dome: 1 },
    source: 'Synthetic',
    kinds: [
      {
        name: 'Fire tree',
        look: 'dome',
        share: 0.5,
        flowers: { color: '#ff0000', months: months({ 5: 1 }), carpet: 1 },
        source: 'Synthetic',
      },
      { name: 'Bare', look: 'dome', share: 0.5, leaves: months({ 2: 0 }, 1), source: 'Synthetic' },
    ],
  },
};
/** The middle of April and of May 2026, days from New Year. */
const [APRIL, MAY] = [104.5 + 0.5, 135.5];

describe('the year of what grows', () => {
  it('is as the pack says in the middle of a month', () => {
    const april = yearAt(climate, 2026, APRIL);
    expect(april.dry).toBeCloseTo(0.6);
    expect(april.river).toBeCloseTo(-1);
    expect(yearAt(climate, 2026, MAY).kinds[0]).toEqual({ flowers: 1, leaves: 1, turning: 0 });
    expect(april.kinds[1]!.leaves).toBe(1);
  });
  it('is green all year, with its rivers at their banks, without one', () => {
    expect(yearAt(undefined, 2026, APRIL)).toEqual(EVERGREEN);
    const { grass, rivers, trees, ...bare } = climate;
    expect([grass, rivers, trees].every(Boolean)).toBe(true);
    expect(yearAt(bare, 2026, APRIL)).toEqual(EVERGREEN);
  });
  it('goes over from one to another, and tells when they are the same', () => {
    const [april, may] = [yearAt(climate, 2026, APRIL), yearAt(climate, 2026, MAY)];
    expect(betweenYears(april, may, 0)).toEqual({ ...april, rush: 0, own: april.river });
    expect(betweenYears(april, may, 1)).toEqual({ ...may, rush: 0, own: may.river });
    // What comes down from the mountain on the way.
    expect(betweenYears(april, { ...april, rush: 1 }, 0.5).rush).toBe(0.5);
    expect(sameYear(april, { ...april, rush: 0 })).toBe(true);
    expect(sameYear(april, { ...april, rush: 1 })).toBe(false);
    expect(betweenYears(EVERGREEN, may, 0.5).kinds).toEqual(may.kinds);
    expect(sameYear(april, may)).toBe(false);
    expect(sameYear(april, betweenYears(april, april, 0.5))).toBe(true);
    expect(sameYear(EVERGREEN, may)).toBe(false);
  });
  it('turns about the share of the plants that is asked for, each by its dice', () => {
    const dice = Array.from({ length: 200 }, (_, i) => (i + 0.5) / 200);
    for (const share of [0, 0.25, 0.6, 1]) {
      const all = dice.map((own) => turned(share, own));
      expect(all.reduce((sum, own) => sum + own, 0) / 200).toBeCloseTo(share, 0);
      expect(all.every((own, i) => !i || own <= all[i - 1]!)).toBe(true);
    }
    expect(dice.every((own) => turned(0, own) === 0 && turned(1, own) === 1)).toBe(true);
  });
});
