import { describe, expect, it } from 'vitest';
import { CityLife } from './schemas';
import { runtimeCityLife } from './rhythm';
import { daysAhead, monthlyWorks, runtimeStreetWorks } from './works';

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

describe('road accidents in a city pack', () => {
  const accidents = { every: [5, 9], source };
  const parse = (accidents: unknown) => CityLife.safeParse({ source: 'Practice', accidents });

  it('come after a wait of so many minutes, the longest of them not shorter than the shortest', () => {
    for (const every of [
      [5, 9],
      [7, 7],
      [1, 240],
    ])
      expect(parse({ ...accidents, every }).success, String(every)).toBe(true);
    for (const every of [[9, 5], [0, 9], [5, 241], [5], [5, 7, 9], 5, undefined])
      expect(parse({ ...accidents, every }).success, String(every)).toBe(false);
  });

  it('say where they come from, which the page leaves out', () => {
    for (const none of [[], undefined, 'Practice'])
      expect(parse({ ...accidents, source: none }).success).toBe(false);
    // Nor can a pack ask for something the map doesn't know, such as someone who is hurt.
    expect(parse({ ...accidents, hurt: 1 }).success).toBe(false);
    expect(runtimeCityLife(parse(accidents).data!).accidents).toEqual({ every: [5, 9] });
    expect(runtimeCityLife(parse(undefined).data!)).not.toHaveProperty('accidents');
  });
});

describe('a month that is picked', () => {
  it('is the next one of that name to come, a month being 30 days, and this one is now', () => {
    const picks = (now: number) => Array.from({ length: 12 }, (_, i) => daysAhead(i + 1, now));
    expect(picks(12)).toEqual([30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330, 0]);
    expect(picks(5)).toEqual([240, 270, 300, 330, 0, 30, 60, 90, 120, 150, 180, 210]);
  });

  it('moves on what is built and repaired, not the garbage round', () => {
    const hours = { from: 7, to: 17 };
    expect(monthlyWorks(undefined)).toEqual([]);
    expect(monthlyWorks({ collection: { hours } })).toEqual([]);
    expect(monthlyWorks({ repairs: { hours, share: 1 } })).toEqual(['road repairs']);
    expect(monthlyWorks({ collection: { hours }, repairs: { hours, share: 1 }, construction })).toEqual(['building sites', 'road repairs']); // prettier-ignore
  });
});
