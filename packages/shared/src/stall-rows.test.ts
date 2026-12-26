import { expect, it } from 'vitest';
import { CityLife, RuntimeCityLifeSchema } from './schemas';

const row = {
  id: 'fish-street',
  roads: ['osm:way/12', 'osm:way/13'],
  hours: { from: 5, to: 19 },
  spacing_m: 7,
  source: { title: 'Market ordinance' },
};
const curve = [
  [5, 0],
  [8, 1],
  [19, 0],
];
const accepts = (stalls: unknown) => CityLife.safeParse({ source: 'Illustrative', stalls }).success;

it('takes streets with stalls, each with a source', () => {
  expect(accepts([row])).toBe(true);
  const { source, ...unsourced } = row;
  for (const wrong of [
    unsourced,
    { ...row, source: [] },
    { ...row, roads: [] },
    { ...row, roads: ['osm:way/12', 'osm:way/12'] },
    { ...row, roads: ['Fish Street'] },
    { ...row, spacing_m: 1 },
    { ...row, spacing_m: undefined },
    { ...row, shoppers: { per_100m: 0, hours: curve } },
  ])
    expect(accepts([wrong]), JSON.stringify(wrong)).toBe(false);
  // A street that is only full of people needs no stalls.
  const shoppers = { per_100m: 60, hours: curve };
  expect(accepts([{ ...row, shoppers }])).toBe(true);
  expect(accepts([{ ...row, spacing_m: undefined, shoppers }])).toBe(true);
  expect(accepts([row, row])).toBe(false);
  // People who are out for a walk by a river, and vendors on the other side.
  const walk = (stroll: object) => [{ ...row, side: 'east', shoppers: { ...shoppers, stroll } }];
  expect(accepts(walk({ pace_mps: 4, view: 'west' }))).toBe(true);
  expect(accepts(walk({ pace_mps: 4 }))).toBe(true);
  expect(accepts(walk({ view: 'west' }))).toBe(false);
  // Faster than a thin crowd lets anybody drive.
  expect(accepts(walk({ pace_mps: 7, view: 'west' }))).toBe(false);
  expect(accepts(walk({ pace_mps: 4, view: 'left' }))).toBe(false);
  expect(accepts([{ ...row, side: 'left' }])).toBe(false);
  expect(accepts([{ ...row, side: 'east', spacing_m: undefined, shoppers }])).toBe(false);
  expect(source.title).toBeTruthy();
});

it('sends the browser what it draws from, without the sources', () => {
  const east = { ...row, side: 'east' };
  const { source: _source, ...drawn } = east;
  const life = RuntimeCityLifeSchema.parse({ source: 'Illustrative', stalls: [east] });
  expect(life?.stalls).toEqual([drawn]);
  expect(RuntimeCityLifeSchema.parse({ source: 'Illustrative' })?.stalls).toBeUndefined();
});
