import { describe, expect, it } from 'vitest';
import { runtimeNightStreets, tablesTaken, type NightStreetConfig } from './nightlife';
import { CityLife } from './schemas';

const street: NightStreetConfig = {
  id: 'main-street',
  roads: ['osm:way/1'],
  tables: [
    [17, 0],
    [20, 0.6],
    [24, 0.2],
    [26, 0],
  ],
  busy: {
    weekdays: [5, 6],
    tables: [
      [17, 0],
      [20, 1],
      [27, 0],
    ],
  },
  heart: { at: [123.2, 13.6], radius_m: 200, elsewhere: 0.4 },
  source: { title: 'A guide', url: 'https://example.com/' },
};
const at = (hour: number, weekday: number) => tablesTaken(street, { minutes: hour * 60, weekday });

describe('tablesTaken', () => {
  it('fills in the evening and empties after midnight', () => {
    expect(at(12, 2)).toBe(0);
    expect(at(18.5, 2)).toBeCloseTo(0.3);
    expect(at(20, 2)).toBeCloseTo(0.6);
    expect(at(1, 3)).toBeCloseTo(0.1);
    expect(at(3, 3)).toBe(0);
  });
  it('counts the hours after midnight to the evening before', () => {
    // Saturday at 1 AM is still Friday night, and Sunday at 1 AM Saturday night; Monday's is quiet.
    expect(at(1, 6)).toBeCloseTo(2 / 7);
    expect(at(1, 0)).toBeCloseTo(2 / 7);
    expect(at(1, 1)).toBeCloseTo(0.1);
    expect(at(20, 5)).toBe(1);
    expect(at(1, 5)).toBeCloseTo(0.1);
  });
  it('leaves the sources in the pack', () => {
    expect(runtimeNightStreets([street])[0]).not.toHaveProperty('source');
    expect(runtimeNightStreets([street])[0]).toMatchObject({ heart: { elsewhere: 0.4 } });
  });
});

describe('the schema', () => {
  const life = (one: object) =>
    CityLife.safeParse({ nightlife: [{ ...street, ...one }], source: 'x' }).success;
  it('wants evenings that begin and end with nobody, on known roads', () => {
    expect(life({})).toBe(true);
    expect(life({ roads: [] })).toBe(false);
    expect(life({ tables: [[18, 0.5], [24, 0]] })).toBe(false); // prettier-ignore
    expect(life({ tables: [[18, 0], [24, 0.5]] })).toBe(false); // prettier-ignore
    expect(life({ source: undefined })).toBe(false);
  });
});
