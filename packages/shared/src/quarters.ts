/**
 * What kind of place each part of a city is (`<city>.quarters.json`, DATA.md): a coarse grid that the
 * pipeline works out from how the buildings stand, for what no map says of them, like how their roofs
 * and yards look. Zod-free: the browser checks it with `isQuarters`.
 */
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

const MOST = 0x40000;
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
    shares.length * shares[0].length <= MOST &&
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
    rows.length * rows[0].length <= MOST &&
    rows.every(
      (row) => typeof row === 'string' && row.length === rows[0]!.length && ROW.test(row),
    ) &&
    (soils === undefined || isSoils(soils))
  );
}

/** What a letter of the grid stands for, and of an estate, which. */
export const quarterOf = (letter: string | undefined): { quarter: Quarter; estate: number } => {
  const at = letter ? LETTERS.indexOf(letter) : 0;
  return at < 0
    ? { quarter: 'estate', estate: Number(letter) }
    : { quarter: QUARTER_NAMES[at]!, estate: 0 };
};

/** What kind of place this is; open country past the grid's edge. */
export function quarterAt({ bounds, rows }: Quarters, lng: number, lat: number) {
  const [west, south, east, north] = bounds;
  const col = Math.floor(((lng - west) / (east - west)) * rows[0]!.length);
  const row = Math.floor(((north - lat) / (north - south)) * rows.length);
  return quarterOf(rows[row]?.[col]);
}
