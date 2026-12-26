import { describe, expect, it } from 'vitest';
import { CityStreets } from './schemas';
import { runtimePromenades, runtimeWays, waysOf } from './surfaces';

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

it('tells the page how far apart the lanterns of its promenades are, by their ways', () => {
  const walk = {
    id: 'by-the-river',
    roads: [ways[0]!, ways[1]!],
    lanterns_m: 15,
    source: { title: source },
  };
  const accepts = (...promenades: object[]) => CityStreets.safeParse({ promenades }).success;
  expect(accepts(walk)).toBe(true);
  expect(accepts()).toBe(false);
  expect(accepts({ ...walk, lanterns_m: 2 })).toBe(false);
  expect(accepts({ ...walk, source: undefined })).toBe(false);
  expect(accepts(walk, { ...walk, id: 'again' })).toBe(false);
  expect(accepts(walk, { ...walk, roads: [ways[2]!] })).toBe(false);
  expect(accepts(walk, { ...walk, id: 'again', roads: [ways[2]!] })).toBe(true);
  expect(runtimePromenades([walk])).toEqual({ [ways[0]!]: 15, [ways[1]!]: 15 });
});
