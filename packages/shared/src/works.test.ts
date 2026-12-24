import { describe, expect, it } from 'vitest';
import { CityLife } from './schemas';
import { runtimeStreetWorks } from './works';

const source = [{ title: 'Practice' }];
const collection = { hours: { from: 5, to: 11 }, source };
const repairs = { hours: { from: 7, to: 17 }, share: 0.4, source };
const construction = { hours: { from: 7, to: 17 }, share: 0.25 };
const city = (works: object) => CityLife.safeParse({ source: 'Practice', works }).success;

describe('street works in a city pack', () => {
  it('takes a garbage round, road repairs or both', () => {
    for (const works of [{ collection }, { repairs }, { collection, repairs }])
      expect(city(works)).toBe(true);
    expect(city({})).toBe(false);
  });

  it('works within one day', () => {
    for (const hours of [
      { from: 0, to: 24 },
      { from: 5.5, to: 6 },
    ])
      // prettier-ignore
      expect(city({ collection: { ...collection, hours } })).toBe(true);
    for (const hours of [
      { from: 22, to: 4 },
      { from: 7, to: 7 },
      { from: -1, to: 7 },
      { from: 7, to: 25 },
      { from: 7 },
    ])
      // prettier-ignore
      for (const works of [{ collection: { ...collection, hours } }, { repairs: { ...repairs, hours } }]) // prettier-ignore
        expect(city(works), JSON.stringify(hours)).toBe(false);
  });

  it('digs up a share of the city, never none or more than all of it', () => {
    for (const share of [0.01, 1]) expect(city({ repairs: { ...repairs, share } })).toBe(true);
    for (const share of [0, -0.1, 1.1, undefined])
      expect(city({ repairs: { ...repairs, share } })).toBe(false);
  });

  it('has buildings go up for so many days, with a source only if there is one', () => {
    for (const more of [{}, { days: 14 }, { source }])
      expect(city({ construction: { ...construction, ...more } })).toBe(true);
    for (const more of [{ share: 0 }, { days: 3 }, { days: 20.5 }, { source: [] }])
      expect(city({ construction: { ...construction, ...more } })).toBe(false);
    expect(runtimeStreetWorks({ construction })).toEqual({ construction });
    expect(runtimeStreetWorks({ construction: { ...construction, days: 40, source } })).toEqual({
      construction: { ...construction, days: 40 },
    });
  });

  it('says where each comes from, which the page leaves out', () => {
    expect(city({ collection: { ...collection, source: [] } })).toBe(false);
    expect(city({ repairs: { ...repairs, source: undefined } })).toBe(false);
    expect(runtimeStreetWorks({ collection, repairs })).toEqual({
      collection: { hours: { from: 5, to: 11 } },
      repairs: { hours: { from: 7, to: 17 }, share: 0.4 },
    });
    expect(runtimeStreetWorks({ repairs })).not.toHaveProperty('collection');
  });
});
