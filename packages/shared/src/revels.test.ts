import { describe, expect, it } from 'vitest';
import { intoEve, revelsAt, vigilOf, vigilShare } from './revels';
import { windowShares } from './rhythm';

const eve = { month: 12, day: 31 };
const revels = { label: 'Eve', eve, hours: [[0, 1], [2, 0], [18, 0], [23, 0.5]] as const }; // prettier-ignore
const at = (month: number, day: number, hours: number) => ({ month, day, minutes: hours * 60 });

describe('the night of an eve', () => {
  it('goes over into the next day, and the next year', () => {
    expect(intoEve(eve, at(12, 31, 1))).toBe(60);
    expect(intoEve(eve, at(1, 1, 1))).toBe(25 * 60);
    expect(intoEve(eve, at(1, 2, 1))).toBeUndefined();
    expect(intoEve(eve, at(12, 30, 23))).toBeUndefined();
  });

  it('has its hours from noon to noon only', () => {
    expect(revelsAt(revels, at(12, 31, 23))).toBeCloseTo(0.5);
    expect(revelsAt(revels, at(1, 1, 0))).toBe(1);
    // The night before is an ordinary one.
    expect(revelsAt(revels, at(12, 31, 0.5))).toBe(0);
    expect(revelsAt(revels, at(1, 1, 23))).toBe(0);
  });

  it('keeps homes lit until their vigil is over, and no other windows', () => {
    const vigil = { eve, until_min: 120, share: 0.5 };
    expect(vigilOf([vigil], at(1, 1, 1))).toBe(vigil);
    expect(vigilOf([vigil], at(1, 1, 20))).toBeUndefined();
    expect(vigilOf([vigil], at(7, 1, 20), true)).toBe(vigil);
    expect(vigilShare(vigil, 23 * 60)).toBe(0.5);
    expect(vigilShare(vigil, 60)).toBe(0.5);
    expect(vigilShare(vigil, 121)).toBe(0);
    expect(vigilShare(vigil, 12 * 60)).toBe(0);
    const windows = { home: [[0, 0.02]], daytime: [[0, 0.01]], market: [[0, 0]], worship: [[0, 0]], hospital: [[0, 0.2]], station: [[0, 0]], source: 'test' } as const; // prettier-ignore
    const late = windowShares(60, { windows }, vigil);
    expect(late.home).toBe(0.5);
    expect(late.daytime).toBe(0.01);
    expect(windowShares(180, { windows }, vigil).home).toBe(0.02);
  });
});
