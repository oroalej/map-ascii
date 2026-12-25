/**
 * What a roof looks like from straight above when a storm takes a sheet of it (storm/roofs.ts), in
 * characters: the sheet as it tumbles, the hole with its battens, and the blue tarp that is unrolled
 * over that.
 */
import type { Art } from '../drawings/stamps';
import type { Paints } from '../touch/touches';

/** Ground meters in a character, across and down. */
export type Size = readonly [wide: number, tall: number];

/** How large they are, m, and at least and at most so many characters; a sheet is so wide for its length. */
const SHEET = { long: 3.4, across: [3, 6], wide: 0.6 } as const;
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

/** Into how many steps half a turn of it is drawn, and once over. */
const TURNS = 16;
const TILTS = 16;
/** How it lies on the screen and how far over it is, in those steps. */
export type Look = { turn: number; tilt: number; paints: Paints };

const stepOf = (share: number, steps: number) =>
  ((Math.round(share * steps) % steps) + steps) % steps;
/** How it looks `turned` times round, and so many times over: 0 is flat on its back, 0.5 on its face. */
export function lookOf(turned: number, over: number): Look {
  const tilt = stepOf(over, TILTS);
  const { face, dull, back } = SHEET_PAINTS;
  // It is bright once each time over, as it faces the sky, and dull where only its edge is to be seen.
  const up = Math.cos((2 * Math.PI * tilt) / TILTS);
  const paints = up < -0.3 ? back : up > 0.6 ? face : dull;
  return { turn: stepOf(2 * turned, TURNS), tilt, paints };
}

/**
 * A sheet of ribbed iron as it is seen from above: as long as it is, as narrow as its tilt leaves it, and
 * turned that way. `more` tenths larger the nearer it is to the eye.
 */
export function sheetArt(
  [wide, tall]: Size,
  { turn, tilt }: Pick<Look, 'turn' | 'tilt'>,
  more = 0,
): Art {
  // prettier-ignore
  const angle = (Math.PI * turn) / TURNS,
    up = Math.cos((2 * Math.PI * tilt) / TILTS);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const long = count(SHEET.long, wide, SHEET.across) * wide * (1 + 0.1 * more);
  const [ax, ay] = [Math.abs(cos), Math.abs(sin)];
  // How thick a line of characters is, across it: it is never thinner than that.
  const line = 0.5 * Math.min(ay > 0 ? wide / ay : Infinity, ax > 0 ? tall / ax : Infinity);
  const [a, b] = [long / 2, Math.max(line, (SHEET.wide * long * Math.abs(up)) / 2)];
  const cols = Math.max(1, Math.round((2 * (a * ax + b * ay)) / wide)),
    rows = Math.max(1, Math.round((2 * (a * ay + b * ax)) / tall));
  // Its ribs run along it.
  const steep = (ay / tall) * (wide / Math.max(1e-6, ax));
  const flat = up < -0.3 || Math.abs(up) < 0.3 ? '-' : '=';
  const rib = steep < 0.4 ? flat : steep > 2.5 ? '|' : cos * sin > 0 ? '\\' : '/';
  return Array.from({ length: rows }, (_, row) => {
    const y = (row - (rows - 1) / 2) * tall;
    const cells = Array.from({ length: cols }, (_, col) => {
      const x = (col - (cols - 1) / 2) * wide;
      const [along, across] = [x * cos + y * sin, y * cos - x * sin];
      if (Math.abs(along) > a || Math.abs(across) > b) return '  ';
      // The rim that catches the light.
      return rib + (across < line - b ? 'a' : 'p');
    });
    return [cells.map(([glyph]) => glyph).join(''), cells.map(([, role]) => role).join('')];
  });
}

/** What of a sheet that flaps on its upper edge is to be seen: `rows` of it, `up` or down from there. */
export function flapArt(size: Size, rows: number, up: boolean): Art {
  const { cols } = patchSize(size);
  const edge = up ? ['/', '/'] : ['[', ']'];
  return Array.from({ length: Math.max(1, rows) }, () => {
    const middle = (rows ? '=' : '-').repeat(cols - 2);
    return [rows ? edge[0] + middle + edge[1] : `-${middle}-`, 'a'.padEnd(cols, 'p')];
  });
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
      if (corner && (from ? 2 : 0) + (row ? 1 : 0) < stones) return 'oc';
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
