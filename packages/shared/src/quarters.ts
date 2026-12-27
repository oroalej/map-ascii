/**
 * What kind of place each part of a city is (`<city>.quarters.json`, DATA.md): a coarse grid that the
 * pipeline works out from how the buildings stand, for what no map says of them, like how their roofs
 * and yards look. Zod-free: the browser reads it with `readQuarters`.
 */
import { RangeReader, RangeWriter } from './coder';
import { GRID_KINDS, MOST_CELLS, readGrid, writeGrid, type GridSize } from './grid';

export type Quarters = {
  /** West, south, east, north. */
  bounds: [number, number, number, number];
  /** Row by row from the north, a letter to a cell (`QUARTERS`), all of them as long. */
  rows: string[];
  /** What its bare earth looks like, where a source says so. */
  soils?: Soils;
};

export type Soils = {
  /** Its color on the plain and in the uplands, 0–1 each, as dry and in full light. */
  plain: [number, number, number];
  upland: [number, number, number];
  /** How much of it is the uplands', 0–9: rows from the north over the same bounds. */
  shares: string[];
};

/**
 * `country` is what lies between the others: fields, and houses here and there. `center` is where the
 * large buildings stand wall to wall, `estate` where houses of a size stand in rows, as a developer
 * builds them, `waterside` where small ones crowd along a river, and `town` all the rest.
 */
export const QUARTERS = {
  country: '.',
  town: 't',
  center: 'c',
  waterside: 'w',
  estate: 'e',
} as const;
export type Quarter = keyof typeof QUARTERS;
/** In the order of `QUARTERS`: what a cell is to a shader. */
export const QUARTER_NAMES = Object.keys(QUARTERS) as readonly Quarter[];
/** Estates side by side are told apart by a digit in place of their letter: whose roofs they have. */
export const ESTATES = 6;

const LETTERS = Object.values(QUARTERS).join('');
const ROW = new RegExp(`^[${LETTERS}0-${ESTATES - 1}]+$`);

const isColor = (value: unknown) =>
  Array.isArray(value) && value.length === 3 && value.every((part) => part >= 0 && part <= 1);
function isSoils(value: unknown): value is Soils {
  if (!value || typeof value !== 'object') return false;
  const { plain, upland, shares } = value as Partial<Soils>;
  return (
    isColor(plain) &&
    isColor(upland) &&
    Array.isArray(shares) &&
    shares.length > 1 &&
    typeof shares[0] === 'string' &&
    shares.length * shares[0].length <= MOST_CELLS &&
    shares.every((row) => typeof row === 'string' && row.length === shares[0]!.length && /^\d+$/.test(row)) // prettier-ignore
  );
}

export function isQuarters(value: unknown): value is Quarters {
  if (!value || typeof value !== 'object') return false;
  const { bounds, rows, soils } = value as Partial<Quarters>;
  return (
    Array.isArray(bounds) &&
    bounds.length === 4 &&
    bounds.every((side) => Number.isFinite(side)) &&
    bounds[0] < bounds[2] &&
    bounds[1] < bounds[3] &&
    Array.isArray(rows) &&
    rows.length > 0 &&
    typeof rows[0] === 'string' &&
    rows.length * rows[0].length <= MOST_CELLS &&
    rows.every(
      (row) => typeof row === 'string' && row.length === rows[0]!.length && ROW.test(row),
    ) &&
    (soils === undefined || isSoils(soils))
  );
}

/** The file: both grids in one text (grid.ts), nothing rounded. */
export type QuartersFile = Pick<Quarters, 'bounds'> & {
  size: GridSize;
  soils?: Omit<Soils, 'shares'> & { size: GridSize };
  packed: string;
};
const ALL_LETTERS = LETTERS + Array.from({ length: ESTATES }, (_, i) => i).join('');
const SHARES = '0123456789';
const Grid = { rows: 1, shares: 1 + GRID_KINDS } as const;
const sizeOf = (rows: readonly string[]): GridSize => [rows[0]!.length, rows.length];

export function packQuarters({ bounds, rows, soils }: Quarters): QuartersFile {
  const to = new RangeWriter();
  writeGrid(to, rows, ALL_LETTERS, Grid.rows);
  if (soils) writeGrid(to, soils.shares, SHARES, Grid.shares);
  return {
    ...{ bounds, size: sizeOf(rows) },
    ...(soils && { soils: { plain: soils.plain, upland: soils.upland, size: sizeOf(soils.shares) } }), // prettier-ignore
    packed: to.text(),
  };
}
/** What the file says, or nothing if it isn't one. */
export function readQuarters(value: unknown): Quarters | undefined {
  try {
    const { bounds, size, soils, packed } = value as QuartersFile;
    const from = new RangeReader(packed);
    const rows = readGrid(from, size, ALL_LETTERS, Grid.rows);
    const quarters = {
      ...{ bounds, rows },
      ...(soils && { soils: { plain: soils.plain, upland: soils.upland, shares: readGrid(from, soils.size, SHARES, Grid.shares) } }), // prettier-ignore
    };
    from.done();
    return isQuarters(quarters) ? quarters : undefined;
  } catch {
    return undefined;
  }
}

/** What a letter of the grid stands for, and of an estate, which. */
export const quarterOf = (letter: string | undefined): { quarter: Quarter; estate: number } => {
  const at = letter ? LETTERS.indexOf(letter) : 0;
  return at < 0
    ? { quarter: 'estate', estate: Number(letter) }
    : { quarter: QUARTER_NAMES[at]!, estate: 0 };
};

/**
 * How much of the ground within `reach` m of a place is settled, 0–1: any kind of quarter but open
 * country, as is all that lies past the grid's edge.
 */
export function settledShare(quarters: Quarters, lng: number, lat: number, reach: number) {
  const {
    bounds: [west, south, east, north],
    rows,
  } = quarters;
  const METERS = 111_320;
  const w = (((east - west) / rows[0]!.length) * METERS * Math.cos((lat * Math.PI) / 180)) / reach;
  const h = (((north - south) / rows.length) * METERS) / reach;
  // The place, and each cell round it, in cells from the grid's north-west corner.
  const x = ((lng - west) / (east - west)) * rows[0]!.length;
  const y = ((north - lat) / (north - south)) * rows.length;
  let [settled, all] = [0, 0];
  for (let row = Math.floor(y - 1 / h); row <= y + 1 / h; row++)
    for (let col = Math.floor(x - 1 / w); col <= x + 1 / w; col++) {
      if (Math.hypot((col + 0.5 - x) * w, (row + 0.5 - y) * h) > 1) continue;
      all++;
      if ((rows[row]?.[col] ?? QUARTERS.country) !== QUARTERS.country) settled++;
    }
  return all && settled / all;
}

/** What kind of place this is; open country past the grid's edge. */
export function quarterAt({ bounds, rows }: Quarters, lng: number, lat: number) {
  const [west, south, east, north] = bounds;
  const col = Math.floor(((lng - west) / (east - west)) * rows[0]!.length);
  const row = Math.floor(((north - lat) / (north - south)) * rows.length);
  return quarterOf(rows[row]?.[col]);
}
