import { describe, expect, it } from 'vitest';
import { CityStreets } from './schemas';
import { runtimeWays, waysOf } from './surfaces';

const source = 'OpenStreetMap surface tags';
const ways = ['osm:way/1498102160', 'osm:way/23519056', 'osm:way/23519060', 'osm:way/7'];

describe.each(['unpaved', 'concrete'])('the %s roads of a city', (surface) => {
  it('come out of the short form as they went in', () => {
    const short = runtimeWays({ ways });
    expect(short).toBe('7,e03ex,4,odxflo');
    expect([...waysOf(short)].sort()).toEqual([...ways].sort());
    expect(waysOf('').size).toBe(0);
    expect(waysOf(runtimeWays({ ways: [] })).size).toBe(0);
  });

  it('are ways of OpenStreetMap, each once, from a source', () => {
    const parse = (roads: unknown) => CityStreets.safeParse({ [surface]: roads }).success;
    expect(parse({ ways, source })).toBe(true);
    expect(parse({ ways })).toBe(false);
    expect(parse({ ways: [], source })).toBe(false);
    expect(parse({ ways: [...ways, ways[0]], source })).toBe(false);
    expect(parse({ ways: ['way/23519056'], source })).toBe(false);
    expect(parse({ ways: ['osm:way/0023'], source })).toBe(false);
    expect(parse({ ways, source, surface: 'dirt' })).toBe(false);
  });
});
