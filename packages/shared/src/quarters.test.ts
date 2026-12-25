import { expect, it } from 'vitest';
import { isQuarters, quarterAt, quarterOf, type Quarters } from './quarters';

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
