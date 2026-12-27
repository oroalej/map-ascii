import { describe, expect, it } from 'vitest';
import { tideAt, TIDE_RAMP } from './crowds';
import { runtimeCityLife } from './rhythm';
import { CityLife } from './schemas';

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

describe('where public transport is known to wait', () => {
  const stand = {
    id: 'plaza',
    mode: 'jeepney',
    from: [123.1, 13.6],
    to: [123.1001, 13.6],
    bound: 'north',
    source: 'A traffic code',
  };
  const end = (id: string) => ({ id, at: [123, 13], source: { title: 'A route' } });
  const life = (...stands: unknown[]) => ({
    source: 'A city',
    crowds: { tide, lines: { from: 5, to: 22 }, stands, source: 'A count' },
    routes: {
      ends: [end('north'), end('south')],
      lines: [
        { id: 'one', modes: ['jeepney'], ends: ['north', 'south'], source: { title: 'A route' } },
      ],
    },
  });
  const passes = (...stands: unknown[]) => CityLife.safeParse(life(...stands)).success;

  it('reaches the page without what only the pack needs', () => {
    const { crowds } = runtimeCityLife(CityLife.parse(life(stand)));
    const { id: _id, source: _source, ...rest } = stand;
    expect(crowds!.stands).toEqual([rest]);
  });
  it('must be a line of its own, bound for a place that the routes know', () => {
    expect(passes(stand, { ...stand, id: 'church', side: 'left', bound: undefined })).toBe(true);
    expect(passes(stand, stand)).toBe(false);
    expect(passes({ ...stand, bound: 'nowhere' })).toBe(false);
    expect(passes({ ...stand, to: stand.from })).toBe(false);
    expect(passes({ ...stand, source: '' })).toBe(false);
  });
});
