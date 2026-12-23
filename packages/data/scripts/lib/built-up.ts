/**
 * Ground that satellites measured as built-up by a year (`pnpm data:built-up`): where the town had
 * reached, never which building stood there.
 */
import type { BuiltUp } from '@atlas/shared/schemas';
import { METERS_PER_DEGREE } from './geo';

/**
 * The years GHSL observed that are safe to use. 1975 leaves out much of old town centers, the
 * years between are interpolated, and building by building data takes over from 2016.
 */
export const YEARS = [1990, 2000] as const;
/** The share of a cell's ground that must be roofed. */
export const MIN_ROOFED = 0.1;

/** Square meters of roof per cell in one year, row by row from the north-west corner (degrees). */
export type RoofGrid = {
  year: number;
  west: number;
  north: number;
  cell: number;
  width: number;
  values: readonly number[];
};

/** Square meters of ground in a cell of `cell` degrees centered on a latitude. */
export const cellGround = (lat: number, cell: number) =>
  (cell * METERS_PER_DEGREE) ** 2 * Math.cos((lat * Math.PI) / 180);

const SOURCE: BuiltUp['source'] = {
  title:
    'Pesaresi, M.; Politis, P. (2023), GHS-BUILT-S R2023A, European Commission, Joint Research Centre',
  url: 'https://doi.org/10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA',
  license: 'CC BY 4.0',
};
const METHOD =
  'Roofed area per 3 arc-second cell (about 90 m), measured in Landsat pictures of about each ' +
  `year. A cell counts from the first year in which at least ${MIN_ROOFED * 100}% of its ground is ` +
  'roofed. It says that the ground was built-up by then, not when any building on it was built. ' +
  'Scattered houses are missed.';

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/** The pack's `history/built-up.json` for one city's grids, which are in year order. */
export function builtUpFile(grids: readonly RoofGrid[]): BuiltUp {
  const { west, north, cell, width } = grids[0]!;
  if (grids.some((g) => g.west !== west || g.north !== north || g.width !== width))
    throw new Error('built-up: the years are not on one grid');
  const rows = Array.from({ length: grids[0]!.values.length / width }, (_, row) => {
    const enough = MIN_ROOFED * cellGround(north - (row + 0.5) * cell, cell);
    return Array.from({ length: width }, (_, column) => {
      const first = grids.findIndex(({ values }) => values[row * width + column]! >= enough);
      return first < 0 ? '.' : String(first);
    }).join('');
  });

  const filled = rows.flatMap((row, i) => (/\d/.test(row) ? [i] : []));
  if (!filled.length) throw new Error('built-up: no built-up ground over the city');
  const top = filled[0]!;
  const kept = rows.slice(top, filled.at(-1)! + 1);
  const left = Math.min(...kept.map((row) => /^\.*/.exec(row)![0].length));
  const right = Math.max(...kept.map((row) => row.replace(/\.+$/, '').length));
  return {
    source: SOURCE,
    method: METHOD,
    years: grids.map(({ year }) => year),
    // A centimeter, and well under that across the whole grid.
    west: round(west + left * cell, 7),
    north: round(north - top * cell, 7),
    cell: round(cell, 10),
    rows: kept.map((row) => row.slice(left, right)),
  };
}

/** One line per row of cells, so that the file reads as a map; laid out as Prettier would. */
export const formatBuiltUp = (file: BuiltUp): string =>
  JSON.stringify(file, null, 2).replace(/\[[\d,\s]+\]/, `[${file.years.join(', ')}]`) + '\n';
