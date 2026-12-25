import type { ClimateConfig } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { betweenYears, EVERGREEN, LEAF_AGE, sameYear, turned, yearAt } from './year';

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
    floor: { leaves: months({ 4: 0.9 }, 0.1), source: 'Synthetic' },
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
    expect(april.fallen).toBeCloseTo(0.9);
    expect(yearAt(climate, 2026, MAY).kinds[0]).toEqual({ flowers: 1, leaves: 1, turning: 0, lately: 1, before: 1 }); // prettier-ignore
    expect(april.kinds[1]!.leaves).toBe(1);
  });
  it('knows which leaves were on some weeks before, also in the year that has just gone', () => {
    const bare = (dayOfYear: number) => yearAt(climate, 2026, dayOfYear).kinds[1]!;
    // Bare in the middle of February, and in full leaf again a month later.
    const february = 45;
    expect(bare(february).leaves).toBeCloseTo(0);
    const after = bare(february + LEAF_AGE.young);
    expect([after.leaves, after.lately]).toEqual([1, expect.closeTo(0)]);
    const later = bare(february + LEAF_AGE.dark);
    expect([later.lately, later.before]).toEqual([1, expect.closeTo(0)]);
    expect(bare(february + 2 * LEAF_AGE.dark)).toMatchObject({ leaves: 1, lately: 1, before: 1 });
    // Early in January that goes back into autumn.
    expect(bare(2)).toMatchObject({ lately: 1, before: 1 });
  });
  it('is green all year, with its rivers at their banks, without one', () => {
    expect(yearAt(undefined, 2026, APRIL)).toEqual(EVERGREEN);
    const { grass, rivers, trees, ...bare } = climate;
    expect([grass, rivers, trees].every(Boolean)).toBe(true);
    expect(yearAt(bare, 2026, APRIL)).toEqual(EVERGREEN);
  });
  it('has what grows in the rivers go by the months, too, where a pack says so', () => {
    const plants = { bloom: months({ 5: 1 }), jams: months({ 4: 1 }), weeds: months({ 4: 0.8 }), source: 'Synthetic' }; // prettier-ignore
    const planted = { ...climate, rivers: { ...climate.rivers!, plants } };
    const [april, may] = [APRIL, MAY].map((day) => yearAt(planted, 2026, day));
    const now = { bloom: expect.closeTo(0), jams: expect.closeTo(1), weeds: expect.closeTo(0.8) };
    expect(april).toMatchObject(now);
    expect(betweenYears(april!, may!, 0.5).bloom).toBeCloseTo(0.5);
    expect(sameYear(april!, { ...april!, weeds: 0.2 })).toBe(false);
    expect(yearAt(climate, 2026, APRIL)).not.toHaveProperty('bloom');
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
  it('has the season of its leaf showers, in a city that has one', () => {
    const shower = { months: months({ 12: 1 }), source: 'Synthetic' };
    const with_ = { ...climate, trees: { ...climate.trees!, shower } };
    const [december, june] = [349, 165].map((day) => yearAt(with_, 2026, day));
    expect(december!.sheds).toBeCloseTo(1, 1);
    expect(june!.sheds).toBe(0);
    expect(yearAt(climate, 2026, 349).sheds).toBeUndefined();
    expect(betweenYears(june!, december!, 0.5).sheds).toBeCloseTo(december!.sheds! / 2);
    expect(sameYear(december!, { ...december!, sheds: 0 })).toBe(false);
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
