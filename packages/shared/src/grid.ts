/**
 * Coarse grids with a letter to a cell, in few characters (`<city>.quarters.json`, `<city>.roofs.json`),
 * nothing rounded. Most cells are like all those around them that came before: only how many of those
 * follow one another is told, and of the others whether they go on from the one above or before them.
 */
import type { RangeReader, RangeWriter } from './coder';

/** As many cells as a grid may have. */
export const MOST_CELLS = 0x40000;
/** Columns and rows. */
export type GridSize = [cols: number, rows: number];

/** What each number is like (coder.ts), from the grid's own `kind` on: so many of those a grid takes. */
export const GRID_KINDS = 384;
const Kind = { run: 0, second: 10, odd: 64, goesOn: 128 } as const;
const MOST_LETTERS = 64;

export const isGridSize = (value: unknown): value is GridSize =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((side) => Number.isInteger(side) && side > 0) &&
  value[0] * value[1] <= MOST_CELLS;

/** How long a run is, roughly: those of a length come together. */
const lengthOf = (run: number) => Math.min(7, 31 - Math.clz32(run + 1));

/** What writes each number and gives it back, or reads it. */
type Coder = {
  bit: (is: number, kind: number) => number;
  count: (is: number, kind: number) => number;
};
/**
 * Over all cells from the north west on, once to write them and once to read them: one loop, so that
 * both always agree, and one without a call for a cell of a run, as it is part of the map's start.
 * `runs`: how long each run is, for whoever writes them.
 */
function overAll(
  [cols, rows]: GridSize,
  cells: Uint8Array,
  coder: Coder,
  kind: number,
  runs: readonly number[] = [],
) {
  let told = 0,
    run = coder.count(runs[told++] ?? 0, kind + Kind.run);
  let left = run;
  for (let at = 0, y = 0; y < rows; y++) {
    let above = y ? cells[at - cols]! : 0,
      corner = above,
      before = 0;
    for (let x = 0; x < cols; x++, at++) {
      const next = y && x + 1 < cols ? cells[at - cols + 1]! : above;
      let is = cells[at]!;
      if (above === before && above === corner && above === next) {
        if (left) {
          left--;
          is = above;
        } else {
          is = coder.count(is, kind + Kind.odd + above);
          left = run = coder.count(runs[told++] ?? 0, kind + Kind.run + lengthOf(run));
        }
      } else {
        // An edge that comes from the corner goes on the way it came.
        const like = before === corner ? above : above === corner ? before : above;
        const other = like === above ? before : above;
        const goesOn = Kind.goesOn + like * 4 + (above === before ? 2 : 0) + (next === above ? 1 : 0); // prettier-ignore
        if (!coder.bit(+(is !== like), kind + goesOn)) is = like;
        else if (
          other !== like &&
          !coder.bit(+(is !== other), kind + Kind.second + +(next === other))
        )
          is = other; // prettier-ignore
        else is = coder.count(is, kind + Kind.odd + like);
      }
      cells[at] = before = is;
      corner = above;
      above = next;
    }
  }
}
/** How many cells like all around them follow one another, up to each that is not. */
function runsOf([cols]: GridSize, cells: Uint8Array): number[] {
  const runs = [0];
  cells.forEach((is, at) => {
    const x = at % cols;
    const above = cells[at - cols] ?? 0;
    const alike = (x ? cells[at - 1]! : 0) === above && (at < cols || ((!x || cells[at - cols - 1] === above) && (x + 1 === cols || cells[at - cols + 1] === above))); // prettier-ignore
    if (alike && is === above) runs[runs.length - 1]!++;
    else if (alike) runs.push(0);
  });
  return runs;
}

/** `letters`: all that a cell may be, at most 64, the commonest first. */
export function writeGrid(to: RangeWriter, rows: readonly string[], letters: string, kind: number) {
  const size: GridSize = [rows[0]!.length, rows.length];
  const cells = Uint8Array.from(rows.join(''), (letter) => letters.indexOf(letter));
  if (
    letters.length > MOST_LETTERS ||
    !isGridSize(size) ||
    cells.length !== size[0] * size[1] ||
    cells.some((is) => is >= letters.length)
  )
    // prettier-ignore
    throw new Error('no grid of these letters');
  const coder: Coder = {
    bit: (is, of) => (to.bit(is, of), is),
    count: (is, of) => (to.count(is, of), is),
  };
  overAll(size, cells, coder, kind, runsOf(size, cells));
}

/** Throws where it is none of that size and those letters. */
export function readGrid(from: RangeReader, size: GridSize, letters: string, kind: number) {
  if (!isGridSize(size)) throw new Error('no size of a grid');
  const [cols, rows] = size;
  const cells = new Uint8Array(cols * rows);
  const coder: Coder = { bit: (_, of) => from.bit(of), count: (_, of) => from.count(of) };
  overAll(size, cells, coder, kind);
  for (let at = 0; at < cells.length; at++) {
    if (cells[at]! >= letters.length) throw new Error('no letter of the grid');
    cells[at] = letters.charCodeAt(cells[at]!);
  }
  return Array.from({ length: rows }, (_, y) => String.fromCharCode(...cells.subarray(y * cols, (y + 1) * cols))); // prettier-ignore
}
