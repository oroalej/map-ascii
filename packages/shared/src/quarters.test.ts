import { expect, it } from 'vitest';
import {
  isQuarters,
  packQuarters,
  quarterAt,
  quarterOf,
  readQuarters,
  settledShare,
  type Quarters,
} from './quarters';

const quarters: Quarters = { bounds: [123, 13, 123.4, 13.2], rows: ['.tc3', 'wte.'] };

it('tells what kind of place somewhere is, from the north west on', () => {
  const at = (lng: number, lat: number) => quarterAt(quarters, lng, lat).quarter;
  expect(at(123.05, 13.15)).toBe('country');
  expect(at(123.25, 13.15)).toBe('center');
  expect(at(123.05, 13.05)).toBe('waterside');
  expect(quarterAt(quarters, 123.35, 13.15)).toEqual({ quarter: 'estate', estate: 3 });
  expect(quarterOf('e')).toEqual({ quarter: 'estate', estate: 0 });
  // Past its edge there is only country.
  for (const [lng, lat] of [[122.9, 13.1], [123.5, 13.1], [123.2, 12.9], [123.2, 13.3]] as const) expect(at(lng, lat)).toBe('country'); // prettier-ignore
});

it('tells how much of the ground round a place is settled', () => {
  // Cells of about 100 m: town west of the middle, open country east of it.
  const row = 't'.repeat(10) + '.'.repeat(10);
  const half = { bounds: [123, 13, 123.01848, 13.018] as Quarters['bounds'], rows: Array<string>(20).fill(row) }; // prettier-ignore
  const share = (lng: number) => settledShare(half, lng, 13.009, 300);
  expect(share(123.004)).toBe(1);
  expect(share(123.014)).toBe(0);
  expect(share(123.00924)).toBeCloseTo(0.5, 1);
  // Past its edge there is only country.
  expect(share(123.1)).toBe(0);
});

it('takes no grid with ragged rows, other letters or no size', () => {
  expect(isQuarters(quarters)).toBe(true);
  expect(isQuarters({ ...quarters, rows: ['.tc3', 'wt'] })).toBe(false);
  expect(isQuarters({ ...quarters, rows: ['.tx3'] })).toBe(false);
  expect(isQuarters({ ...quarters, rows: ['.t6'] })).toBe(false);
  expect(isQuarters({ ...quarters, rows: [] })).toBe(false);
  expect(isQuarters({ ...quarters, bounds: [123.4, 13, 123, 13.2] })).toBe(false);
  expect(isQuarters(null)).toBe(false);
  const soils = { plain: [0.4, 0.4, 0.4], upland: [0.6, 0.3, 0.2], shares: ['01', '29'] };
  expect(isQuarters({ ...quarters, soils })).toBe(true);
  expect(isQuarters({ ...quarters, soils: { ...soils, shares: ['01', '2'] } })).toBe(false);
  expect(isQuarters({ ...quarters, soils: { ...soils, upland: [2, 0, 0] } })).toBe(false);
});

it('comes out of its file as it went in, and nothing comes out of another', () => {
  const soils = { plain: [0.5, 0.4, 0.3], upland: [0.7, 0.3, 0.2], shares: ['0129', '9900'] };
  const all = { bounds: [123, 13, 123.4, 13.2], rows: ['.tc3', 'w005'], soils } as Quarters;
  const { soils: _, ...bare } = all;
  for (const quarters of [all, bare])
    expect(readQuarters(packQuarters(quarters))).toEqual(quarters);
  const file = packQuarters(all);
  const wrong: unknown[] = [
    ...[undefined, null, {}, 'x', all],
    { ...file, size: [5, 2] },
    { ...file, size: [0, 2] },
    { ...file, size: [2 ** 20, 2 ** 20] },
    { ...file, packed: file.packed.slice(0, -8) },
    { ...file, bounds: [124, 13, 123, 14] },
    { ...file, soils: undefined },
  ];
  for (const value of wrong) expect(readQuarters(value)).toBeUndefined();
});
