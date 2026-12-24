/**
 * What a roof looks like from straight above when a storm takes a sheet of it (storm/roofs.ts), in
 * characters: the sheet as it tumbles, the hole with its battens, and the blue tarp that is unrolled
 * over that.
 */
import type { Art } from '../drawings/stamps';
import type { Paints } from '../touch/touches';

/** Ground meters in a character, across and down. */
export type Size = readonly [wide: number, tall: number];

/** How large they are, m, and at least and at most so many characters. */
const SHEET = { long: 3.4, across: [3, 6], down: [2, 3] } as const;
const HOLE = { wide: 3.4, tall: 2.5, across: [3, 6], down: [1, 3] } as const;

const count = (meters: number, by: number, [least, most]: readonly [number, number]) =>
  Math.min(most, Math.max(least, Math.round(meters / by)));

/** Metal in the light, turned from it, and its rusty underside; bare wood; a tarp and its stones. */
export const SHEET_PAINTS = {
  face: [0xf4fbff, 0xffffff],
  dull: [0x86a0b2, 0xb2c8d6],
  back: [0xb8683c, 0xd99468],
  hole: [0x9a6d3c, 0x5e452c],
  tarp: [0x1c4cff, 0x4f86ff, 0xd4d8dc],
} as const satisfies Record<string, Paints>;

/** The ways it lies on the screen as it turns: level, falling to the right, upright, rising. */
const TURNS = 4;
/** What of it is to be seen as it tumbles over: its face, less of it, its edge, and its underside. */
const TILTS = ['face', 'part', 'edge', 'back', 'part'] as const;
type Tilt = (typeof TILTS)[number];
export type Look = { turn: number; tilt: Tilt; paints: Paints };

/** How it looks `turned` times round, and so many times over, or with just that `tilt`. */
export function lookOf(turned: number, tilt: number | Tilt): Look {
  const turn = ((Math.round(turned * 2 * TURNS) % TURNS) + TURNS) % TURNS;
  if (typeof tilt === 'number') tilt = TILTS[Math.floor((tilt % 1) * TILTS.length)]!;
  const { face, dull, back } = SHEET_PAINTS;
  return { turn, tilt, paints: tilt === 'back' ? back : tilt === 'part' ? dull : face };
}

/** Rows of characters, all in the first color but the first of each, which catches the light. */
function rowsOf(rows: readonly string[]): Art {
  const wide = Math.max(...rows.map(({ length }) => length));
  return rows.map((row) => [
    row.padEnd(wide),
    row.replace(/[^ ]/g, 'p').replace('p', 'a').padEnd(wide),
  ]);
}

/** A sheet of ribbed iron that way; `more` characters longer the nearer it is to the eye. */
export function sheetArt(
  [wide, tall]: Size,
  { turn, tilt }: Pick<Look, 'turn' | 'tilt'>,
  more = 0,
): Art {
  // prettier-ignore
  const long = count(SHEET.long, wide, SHEET.across) + more,
    high = count(SHEET.long, tall, SHEET.down);
  const rib = tilt === 'back' ? '-' : '=';
  if (turn === 0) {
    const ends = tilt === 'edge' ? '--' : tilt === 'part' ? '//' : '[]';
    const middle = (tilt === 'edge' ? '-' : rib).repeat(long - 2);
    return rowsOf([ends[0]! + middle + ends[1]!]);
  }
  const lean = turn === 1 ? '\\' : turn === 2 ? '|' : '/';
  const middle = turn === 2 && tilt === 'face' ? 'H' : rib;
  const row = tilt === 'edge' ? lean : tilt === 'part' ? lean + lean : lean + middle + lean;
  // At a slant every row is a character further on.
  const indent = (i: number) => (turn === 2 ? 0 : turn === 1 ? i : high - 1 - i);
  return rowsOf(Array.from({ length: high }, (_, i) => ' '.repeat(indent(i)) + row));
}

/** How many characters the tarp takes: one more all round than the hole, but for its upper edge. */
export function patchSize([wide, tall]: Size) {
  const cols = count(HOLE.wide, wide, HOLE.across),
    rows = count(HOLE.tall, tall, HOLE.down);
  return { cols: cols + 2, rows: rows + 1 };
}

/** The hole a sheet leaves: battens that run across, on rafters, with the dark between them. */
export function holeArt(size: Size): Art {
  const { cols, rows } = patchSize(size);
  const cells = Array.from({ length: cols - 2 }, (_, col) => (col % 2 ? '-a' : '+p'));
  const row = [0, 1].map((at) => cells.map((cell) => cell[at]).join('')) as [string, string];
  return Array.from({ length: rows - 1 }, () => row);
}

/**
 * The tarp over it, unrolled `out` columns far towards the left, or the right if `way` is 1, with what
 * is still rolled up at its end; and `stones` on so many of its corners.
 */
export function tarpArt(size: Size, way: -1 | 1, out: number, stones: number): Art {
  const { cols, rows } = patchSize(size);
  return Array.from({ length: rows }, (_, row) => {
    const cells = Array.from({ length: cols }, (_, col) => {
      const from = way < 0 ? cols - 1 - col : col;
      if (from >= out) return '  ';
      const corner = (row === 0 || row === rows - 1) && (from === 0 || from === cols - 1);
      if (corner && (row ? 2 : 0) + (from ? 1 : 0) < stones) return 'oc';
      if (out < cols && from === out - 1) return 'Ha';
      return (col + 2 * row) % 5 ? '#p' : '%a';
    });
    return [cells.map(([glyph]) => glyph).join(''), cells.map(([, role]) => role).join('')];
  });
}

const FLIPS: Readonly<Record<string, string>> = { '/': '\\', '\\': '/', '(': ')', ')': '(' };
/** A drawing with its left and right swapped. */
export function flipped(art: Art): Art {
  const wide = Math.max(...art.map(([glyphs]) => glyphs.length));
  const back = (row: string) => [...row.padEnd(wide)].reverse();
  return art.map(([glyphs, roles]) => [
    back(glyphs).map((glyph) => FLIPS[glyph] ?? glyph).join(''), // prettier-ignore
    back(roles).join(''),
  ]);
}
