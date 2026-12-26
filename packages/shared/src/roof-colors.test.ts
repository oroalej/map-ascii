import { expect, it } from 'vitest';
import {
  mixLetter,
  packRoofColors,
  readRoofColors,
  ROOF_COLORS,
  roofNumber,
  unpackRoofColors,
  type RoofColorsFile,
} from '.';

const only = (color: (typeof ROOF_COLORS)[number]) => ROOF_COLORS.map((c) => (c === color ? 100 : 0)); // prettier-ignore
const [SM, HALL, GYM] = ['osm:way/1', 'osm:way/2', 'osm:way/3'].map(roofNumber).sort((a, b) => a - b) as [number, number, number]; // prettier-ignore
const FILE: RoofColorsFile = {
  bounds: [123, 13, 124, 14],
  own: { white: `${SM.toString(36)} ${(GYM - SM).toString(36)}`, cobalt: HALL.toString(36) },
  mixes: [[25, 0, 25, 0, 0, 50, 0, 0, 0], only('green'), only('tan')],
  rows: ['A.', '.B'],
};

it("knows a large roof's own color, and what is usual on a block", () => {
  const roofs = readRoofColors(FILE)!;
  expect([SM, GYM, HALL].map(roofs.own)).toEqual(['white', 'white', 'cobalt']);
  expect(roofs.own(SM + 1)).toBeUndefined();
  // Row 0 is in the north.
  expect(roofs.among(0.5, [123.2, 13.8])).toBe('green');
  expect(roofs.among(0.5, [123.8, 13.2])).toBe('tan');
  // By the whole city where a block has no mix of its own, outside of the grid, and without a place.
  for (const at of [[123.8, 13.8], [125, 13.5], [123.5, 15], undefined] as const)
    // prettier-ignore
    expect([0, 0.24, 0.26, 0.49, 0.51, 0.999].map((dice) => roofs.among(dice, at))).toEqual(
      ['white', 'white', 'gray', 'gray', 'red', 'red'], // prettier-ignore
    );
  // Rounded shares may leave a little over: the commonest has it.
  expect(roofs.among(1)).toBe('red');
});

it('has a letter for each mix, and a dot for the first', () => {
  expect([0, 1, 26].map(mixLetter)).toEqual(['.', 'A', 'Z']);
});

it('is nothing where the file is not one', () => {
  const wrong: unknown[] = [
    ...[undefined, 'x', {}],
    { ...FILE, bounds: [124, 13, 123, 14] },
    { ...FILE, own: { pink: '1' } },
    { ...FILE, own: { white: '?' } },
    { ...FILE, own: { white: 'zzzzz' } },
    { ...FILE, mixes: [] },
    { ...FILE, mixes: [[1, 2]] },
    { ...FILE, mixes: [ROOF_COLORS.map(() => 0)] },
    { ...FILE, rows: ['A.', '.'] },
    { ...FILE, rows: ['AC'] },
    { ...FILE, rows: [] },
  ];
  for (const file of wrong) expect(readRoofColors(file)).toBeUndefined();
});

it('comes out of its packed file as it went in', () => {
  expect(unpackRoofColors(JSON.parse(JSON.stringify(packRoofColors(FILE))))).toEqual(FILE);
  // Two buildings may share a number, and a city may have no large roof.
  const twins = { ...FILE, own: { gray: '5 0 7', red: '5' } };
  expect(unpackRoofColors(packRoofColors(twins))).toEqual(twins);
  expect(unpackRoofColors(packRoofColors({ ...FILE, own: {} }))).toEqual({ ...FILE, own: {} });
  const file = packRoofColors(FILE);
  for (const value of [
    undefined,
    {},
    FILE,
    { ...file, size: [3, 2] },
    { ...file, packed: file.packed.slice(0, -8) },
  ])
    // prettier-ignore
    expect(unpackRoofColors(value)).toBeUndefined();
});
