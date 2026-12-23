import type { Pen } from './touches';

/**
 * Puts rows of characters down, their middle so far from the touch's own place. A space leaves what
 * is under it, a middle dot clears it.
 */
export function print(
  pen: Pen,
  rows: readonly string[],
  color: number,
  { across = 0, down = 0, glows = false } = {},
) {
  rows.forEach((row, y) =>
    [...row].forEach((glyph, x) => {
      if (glyph === ' ') return;
      const [col, line] = [x - (row.length >> 1), y - (rows.length >> 1)];
      pen.mark(glyph === '·' ? ' ' : glyph, across + col, down + line, color, glows);
    }),
  );
}
