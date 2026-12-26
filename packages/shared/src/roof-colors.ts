/**
 * What color a city's roofs are in satellite pictures (`<city>.roofs.json`, DATA.md): each large
 * roof's own, and of the small ones, which a picture of 10 m a pixel can't tell apart, how many of
 * their block are of each color. Zod-free: the browser reads it with `unpackRoofColors`
 * and `readRoofColors`.
 */
import { RangeReader, RangeWriter } from './coder';
import { GRID_KINDS, readGrid, writeGrid, type GridSize } from './grid';
import { hashString } from './hash';

/** In this order everywhere. The renderer has a paint for each (raster/roof-paints.ts). */
export const ROOF_COLORS = ['white', 'pale', 'gray', 'tan', 'rust', 'red', 'blue', 'cobalt', 'green'] as const; // prettier-ignore
export type RoofColor = (typeof ROOF_COLORS)[number];

/** What `<city>.roofs.json` says, before it is packed. */
export type RoofColorsFile = {
  /** West, south, east, north, of the grid. */
  bounds: [number, number, number, number];
  /**
   * The large roofs of each color: the numbers of their buildings (`roofNumber`) in rising order,
   * each as how much more it is than the one before, in base 36.
   */
  own: Partial<Record<RoofColor, string>>;
  /** How many of 100 small roofs are of each color: first in all of the city, then the mixes that the blocks have. */
  mixes: number[][];
  /** Row by row from the north, a letter to a block: which mix it has, `A` for the second, and `.` for the city's own. */
  rows: string[];
};

export type RoofColors = {
  /** A large building's color, if it was measured. */
  own: (id: number) => RoofColor | undefined;
  /** One of the colors that small roofs have here, by dice from 0 to 1; without a place, in all of the city. */
  among: (dice: number, at?: readonly [number, number]) => RoofColor;
};

/** What a building is known by in the file: a few that share one share its color. */
export const roofNumber = (id: string) => hashString(id) & 0xffffff;

/** As many blocks as a file may have. */
export const MOST_BLOCKS = 0x10000;
const FIRST = 'A'.charCodeAt(0);
/** As many mixes as have a letter to themselves. */
export const MOST_MIXES = 26;

/** The letter of the mix that comes `at` in the file, and a dot for the first, the city's own. */
export const mixLetter = (at: number) => (at ? String.fromCharCode(FIRST + at - 1) : '.');

/** Which column and row, from the north, of a grid over `bounds` a place is in: beyond its edge they are not in it. */
export const blockAt = (
  [west, south, east, north]: RoofColorsFile['bounds'],
  cols: number,
  rows: number,
  [lng, lat]: readonly [number, number],
): [number, number] => [
  Math.floor(((lng - west) / (east - west)) * cols),
  Math.floor(((north - lat) / (north - south)) * rows),
];

/** `<city>.roofs.json`: its blocks and its large roofs in one text (coder.ts), nothing rounded. */
export type PackedRoofColors = Pick<RoofColorsFile, 'bounds' | 'mixes'> & {
  size: GridSize;
  packed: string;
};
const ALL_LETTERS = Array.from({ length: MOST_MIXES + 1 }, (_, i) => mixLetter(i)).join('');
const Kind = { rows: 1, roofs: 1 + GRID_KINDS, step: 2 + GRID_KINDS, color: 16 + GRID_KINDS } as const; // prettier-ignore
/** A color is told in four bits, each by those before it. */
const COLOR_BITS = 4;

export function packRoofColors({ bounds, own, mixes, rows }: RoofColorsFile): PackedRoofColors {
  const to = new RangeWriter();
  writeGrid(to, rows, ALL_LETTERS, Kind.rows);
  const roofs = Object.entries(own).flatMap(([color, list]) => {
    let id = 0;
    return (list ? list.split(' ') : []).map((step): [number, number] => [(id += parseInt(step, 36)), ROOF_COLORS.indexOf(color as RoofColor)]); // prettier-ignore
  });
  // All of them in one line, whatever their color: that has the shortest steps.
  roofs.sort(([a, first], [b, second]) => a - b || first - second);
  to.count(roofs.length, Kind.roofs);
  let last = 0;
  for (const [id, color] of roofs) {
    to.count(id - last, Kind.step);
    last = id;
    for (let i = COLOR_BITS - 1, before = 1; i >= 0; i--) {
      const bit = (color >> i) & 1;
      to.bit(bit, Kind.color + before);
      before = before * 2 + bit;
    }
  }
  return { bounds, mixes, size: [rows[0]!.length, rows.length], packed: to.text() };
}
/** What was packed, or nothing: `readRoofColors` says whether it makes sense. */
export function unpackRoofColors(value: unknown): RoofColorsFile | undefined {
  try {
    const { bounds, mixes, size, packed } = value as PackedRoofColors;
    const from = new RangeReader(packed);
    const rows = readGrid(from, size, ALL_LETTERS, Kind.rows);
    const lists = new Map<RoofColor, { steps: string[]; last: number }>();
    for (let left = from.count(Kind.roofs), id = 0; left > 0; left--) {
      id += from.count(Kind.step);
      let before = 1;
      while (before < 1 << COLOR_BITS) before = before * 2 + from.bit(Kind.color + before);
      const color = ROOF_COLORS[before - (1 << COLOR_BITS)];
      if (!color) return undefined;
      const list = lists.get(color) ?? { steps: [], last: 0 };
      lists.set(color, list);
      list.steps.push((id - list.last).toString(36));
      list.last = id;
    }
    from.done();
    // In the order that they have everywhere.
    const own = Object.fromEntries(ROOF_COLORS.flatMap((color) => (lists.has(color) ? [[color, lists.get(color)!.steps.join(' ')]] : []))); // prettier-ignore
    return { bounds, own, mixes, rows };
  } catch {
    return undefined;
  }
}

/** What the file says, or nothing if it isn't one. */
export function readRoofColors(value: unknown): RoofColors | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { bounds, own, mixes, rows } = value as Partial<RoofColorsFile>;
  if (
    !Array.isArray(bounds) ||
    bounds.length !== 4 ||
    !bounds.every((side) => Number.isFinite(side)) ||
    bounds[0] >= bounds[2] ||
    bounds[1] >= bounds[3] ||
    !own ||
    typeof own !== 'object' ||
    !Array.isArray(mixes) ||
    mixes.length < 1 ||
    mixes.length > MOST_MIXES + 1 ||
    !Array.isArray(rows) ||
    typeof rows[0] !== 'string' ||
    !rows[0].length ||
    rows.length * rows[0].length > MOST_BLOCKS ||
    !rows.every((row) => typeof row === 'string' && row.length === rows[0]!.length)
  )
    return undefined;
  for (const mix of mixes as unknown[])
    if (
      !Array.isArray(mix) ||
      mix.length !== ROOF_COLORS.length ||
      !mix.every((share) => Number.isFinite(share) && share >= 0) ||
      !mix.some((share) => share > 0)
    )
      return undefined;
  const letters = new Set(mixes.map((_, i) => mixLetter(i)));
  if (rows.some((row) => [...row].some((letter) => !letters.has(letter)))) return undefined;

  const known = new Map<number, RoofColor>();
  for (const [color, list] of Object.entries(own)) {
    if (!(ROOF_COLORS as readonly string[]).includes(color) || typeof list !== 'string')
      return undefined;
    let id = 0;
    for (const step of list ? list.split(' ') : []) {
      id += parseInt(step, 36);
      if (!(id <= 0xffffff)) return undefined;
      known.set(id, color as RoofColor);
    }
  }
  return {
    own: (id) => known.get(id),
    among(dice, at) {
      const [col, row] = at ? blockAt(bounds, rows[0]!.length, rows.length, at) : [-1, -1];
      const letter = rows[row]?.[col];
      const mix = mixes[!letter || letter === '.' ? 0 : letter.charCodeAt(0) - FIRST + 1]!;
      let left = dice * mix.reduce((sum, share) => sum + share, 0);
      const which = mix.findIndex((share) => (left -= share) < 0);
      return ROOF_COLORS[which < 0 ? mix.indexOf(Math.max(...mix)) : which]!;
    },
  };
}
