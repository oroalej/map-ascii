import { describe, expect, it } from 'vitest';
import { CityStreets } from './schemas';
import { runtimeUnpaved, unpavedWays } from './unpaved';

const source = 'OpenStreetMap surface tags';
const ways = ['osm:way/1498102160', 'osm:way/23519056', 'osm:way/23519060', 'osm:way/7'];

describe('the dirt roads of a city', () => {
  it('come out of the short form as they went in', () => {
    const short = runtimeUnpaved({ ways });
    expect(short).toBe('7,e03ex,4,odxflo');
    expect([...unpavedWays(short)].sort()).toEqual([...ways].sort());
    expect(unpavedWays('').size).toBe(0);
    expect(unpavedWays(runtimeUnpaved({ ways: [] })).size).toBe(0);
  });

  it('are ways of OpenStreetMap, each once, from a source', () => {
    const parse = (unpaved: unknown) => CityStreets.safeParse({ unpaved }).success;
    expect(parse({ ways, source })).toBe(true);
    expect(parse({ ways })).toBe(false);
    expect(parse({ ways: [], source })).toBe(false);
    expect(parse({ ways: [...ways, ways[0]], source })).toBe(false);
    expect(parse({ ways: ['way/23519056'], source })).toBe(false);
    expect(parse({ ways: ['osm:way/0023'], source })).toBe(false);
    expect(parse({ ways, source, surface: 'dirt' })).toBe(false);
  });
});
