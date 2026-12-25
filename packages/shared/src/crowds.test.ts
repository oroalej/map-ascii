import { describe, expect, it } from 'vitest';
import { tideAt, TIDE_RAMP } from './crowds';

const tide = {
  weekdays: [1, 2, 3, 4, 5],
  morning: { from: 6, to: 8 },
  evening: { from: 16, to: 19 },
};
const on = (minutes: number, weekday = 3) => tideAt(tide, { minutes, weekday });

describe('tideAt', () => {
  it('runs out in the morning and back in the afternoon', () => {
    expect(on(7 * 60)).toBe(1);
    expect(on(17 * 60)).toBe(-1);
    expect(on(12 * 60)).toBeCloseTo(0);
    expect(on(0)).toBeCloseTo(0);
  });
  it('rises and falls slowly', () => {
    expect(on(6 * 60 - TIDE_RAMP)).toBeCloseTo(0);
    expect(on(6 * 60 - TIDE_RAMP / 2)).toBeCloseTo(0.5);
    expect(on(19 * 60 + TIDE_RAMP / 2)).toBeCloseTo(-0.5);
  });
  it('does not run on a day off', () => {
    for (const day of [0, 6]) expect(on(7 * 60, day)).toBe(0);
  });
});
