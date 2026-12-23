import { BuiltUp } from '@atlas/shared/schemas';
import { describe, expect, it } from 'vitest';
import { builtUpFile, cellGround, formatBuiltUp, type RoofGrid } from './built-up';

const cell = 1 / 1200;
const grid = (year: number, values: number[], north = 13): RoofGrid => ({
  year,
  west: 123,
  north,
  cell,
  width: 4,
  values,
});

describe('builtUpFile', () => {
  it('counts a cell from its first year with a tenth of the ground roofed, and trims the rest', () => {
    const file = builtUpFile([
      grid(1990, [0, 0, 0, 0, 0, 5000, 100, 0, 0, 100, 100, 0]),
      grid(2000, [100, 0, 0, 0, 0, 6000, 900, 0, 0, 900, 100, 0]),
    ]);
    expect(file).toMatchObject({ years: [1990, 2000], rows: ['01', '1.'] });
    expect(file.west).toBeCloseTo(123 + cell, 7);
    expect(file.north).toBeCloseTo(13 - cell, 7);
    expect(file.cell).toBeCloseTo(cell, 10);
  });

  it('asks for less roof where the cells are narrower', () => {
    expect(cellGround(0, cell)).toBeCloseTo(8606, 0);
    expect(cellGround(60, cell)).toBeCloseTo(cellGround(0, cell) / 2, 6);
    expect(builtUpFile([grid(1990, [840, 870, 0, 0], cell / 2)]).rows).toEqual(['0']);
    expect(builtUpFile([grid(1990, [840, 870, 0, 0], 60)]).rows).toEqual(['00']);
  });

  it('refuses years on different grids and an area with nothing built-up', () => {
    const years = [grid(1990, [5000, 0, 0, 0]), grid(2000, [5000, 0, 0, 0], 14)];
    expect(() => builtUpFile(years)).toThrow('one grid');
    expect(() => builtUpFile([grid(1990, [0, 0, 0, 0])])).toThrow('no built-up ground');
  });
});

it('writes what the schema reads, with the years on one line', () => {
  const file = builtUpFile([grid(1990, [5000, 0, 0, 0]), grid(2000, [5000, 5000, 0, 0])]);
  const text = formatBuiltUp(file);
  expect(BuiltUp.parse(JSON.parse(text))).toEqual(file);
  expect(text).toContain('\n  "years": [1990, 2000],\n');
});
