/**
 * The V that water makes behind whatever goes through it, or stands in it while it runs: two arms that
 * leave its middle, a little farther apart with each m, and small waves that travel out along them.
 */
import { faded } from '../touch/ink';
import type { Pen } from '../touch/touches';

const FOAM = 0xcfeaf6;
/** How far down its arms the water between them is smooth, 0-1. */
const CALM = 0.55;
export type Vee = {
  /** Which way it opens, a step of one meter east and south. */
  way: { x: number; y: number };
  /** How far from the middle its arms begin, and how long they are, m. */
  from: number;
  long: number;
  /** How far apart they are for each m of their length, m. */
  opens: number;
  /** How far the waves on it have gone, m. */
  went: number;
  /** How dim it is at first, as `faded` has it. */
  dim?: number;
};
/**
 * The stroke that lies the way an arm goes on the screen. Where it hardly climbs, how high in its character
 * it is there tells which: `"-_` and on in the next row, so that it reads as one line.
 */
const strokeOf = (x: number, y: number, down: number) => {
  const [across, falls] = [Math.abs(x), Math.abs(y)];
  if (across > 2 * falls) {
    const low = down - Math.round(down);
    return low < -0.17 ? '"' : low > 0.17 ? '_' : '-';
  }
  return falls > 2.2 * across ? '|' : x * y > 0 ? '\\' : '/';
};
export function drawVee(pen: Pen, { way, from, long, opens, went, dim = 0 }: Vee) {
  const { wide, tall } = pen;
  // The water between them is smooth, and no streak is seen there: that is what makes it stand out.
  const calm = from + CALM * long;
  const [cols, rows] = [Math.ceil(calm / wide), Math.ceil(calm / tall)];
  for (let row = -rows; row <= rows; row++)
    for (let col = -cols; col <= cols; col++) {
      const [x, y] = [col * wide, row * tall];
      const down = x * way.x + y * way.y;
      if (down > from && down < calm && Math.abs(x * way.y - y * way.x) < opens * down)
        pen.mark(' ', col, row, 0);
    }
  for (const side of [-1, 1]) {
    const [x, y] = [way.x - way.y * side * opens, way.y + way.x * side * opens];
    // As far as the next character is that way.
    const step = 1 / Math.max(Math.abs(x) / wide, Math.abs(y) / tall);
    // Each sixth one is a gap, which goes out along it.
    const turn = Math.floor(went / step);
    for (let i = 0; (i + 0.5) * step < long; i++) {
      if ((((i - turn) % 6) + 6) % 6 === 0) continue;
      const far = from + (i + 0.5) * step;
      // 0 where it begins, 3 where it ends.
      const old = (3 * i * step) / long;
      const [across, down] = [(x * far) / wide, (y * far) / tall];
      const glyph = old > 2.5 ? '~' : strokeOf(x / wide, y / tall, down);
      pen.mark(glyph, across, down, faded(FOAM, Math.min(2, dim + (old > 1.8 ? 1 : 0))));
    }
  }
}
