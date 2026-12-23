/**
 * What a kite and its string look like in characters (life/kites.ts): agents.ts puts them down over
 * everything on the ground, and a gust that picks up a loose one flies the same (touch/flying.ts).
 */
import type { Art } from './stamps';

type Point = readonly [number, number];
export type Mark = { glyph: string; col: number; row: number };

/** From the largest, for the smallest characters, to what it is from far off. */
export const KITE_FORMS = [
  ['  .^.  ', ' / | \\ ', '<--+-->', ' \\ | / ', "  'v'  "],
  [' /^\\ ', '<-+->', ' \\v/ '],
  ['/^\\', '<+>', '\\v/'],
  ['/\\', '\\/'],
  ['<>'],
] as const;
/** Its spars are of a second color. */
export const kiteArt = (form: readonly string[]): Art =>
  form.map((row) => [row, row.replace(/[^ ]/g, (glyph) => ('+-|'.includes(glyph) ? 'a' : 'p'))]);

/** A character each from the kite on, the end last; how many at each size, and how it wags. */
const TAIL = { marks: "~~'~'~'.", counts: [8, 6, 4, 3, 2], wags: 0.9, rate: 5, lag: 0.9 } as const;
/**
 * Its tail trails downwind of it (`along`, in characters), wagging from side to side the more the
 * further from it: marks beside the middle of a kite of a `size`, in characters.
 */
export function kiteTail(size: number, along: Point, time: number): Mark[] {
  const most = Math.max(Math.abs(along[0]), Math.abs(along[1])) || 1;
  const [x, y] = [along[0] / most, along[1] / most];
  const form = KITE_FORMS[size]!;
  // Where the way out of the drawing ends.
  const edge = Math.min(form[0].length / 2 / Math.abs(x || 1e-6), form.length / 2 / Math.abs(y || 1e-6)); // prettier-ignore
  const count = TAIL.counts[size]!;
  return Array.from({ length: count }, (_, k) => {
    const by = edge + 0.5 + k;
    const wag = TAIL.wags * Math.min(1, (k + 1) / 3) * Math.sin(time * TAIL.rate - k * TAIL.lag);
    const glyph = k === count - 1 ? TAIL.marks.at(-1)! : TAIL.marks[k]!;
    return { glyph, col: x * by - y * wag, row: y * by + x * wag };
  });
}

/** A thin line through `points`, in characters: whole ones, each once, from the first on. */
export function stringMarks(points: readonly Point[]): Mark[] {
  const marks: Mark[] = [];
  for (let i = 1; i < points.length; i++) {
    const [[ax, ay], [bx, by]] = [points[i - 1]!, points[i]!];
    const [dx, dy] = [bx - ax, by - ay];
    const flat = Math.abs(dx) >= Math.abs(dy);
    const [from, to, way] = flat ? [ax, bx, Math.sign(dx)] : [ay, by, Math.sign(dy)];
    const [first, last] = [Math.floor(from), Math.floor(to)];
    for (let n = 0; n <= Math.abs(last - first); n++) {
      const at = first + n * way;
      // Where it crosses the middle of that column or row, as far as this stretch goes.
      const t = from === to ? 0 : Math.min(1, Math.max(0, (at + 0.5 - from) / (to - from)));
      const [col, row] = flat ? [at, Math.floor(ay + dy * t)] : [Math.floor(ax + dx * t), at];
      const before = marks.at(-1);
      if (before?.col === col && before.row === row) continue;
      let glyph = dx * dy < 0 ? '/' : '\\';
      if (Math.abs(dx) < Math.abs(dy) * 0.45) glyph = '|';
      else if (Math.abs(dy) < Math.abs(dx) * 0.45) {
        // Nearly level, it shows how high in its character it is.
        const down = ay + dy * t - row;
        glyph = down < 0.33 ? "'" : down < 0.67 ? '-' : '.';
      }
      marks.push({ glyph, col, row });
    }
  }
  return marks;
}
