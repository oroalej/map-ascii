/**
 * What stands on a map that leans (tilt.ts), drawn at an angle: the same drawing as from above, but as
 * high up as it is, and under it whatever of its sides faces the middle of the screen. Each character
 * knows how high it is, for the higher of two in one place is nearer to the eye (glide.ts `hideRaised`,
 * shaders/drawings/agents.ts). `extrude` stands a drawing up; crafts.ts, bodies.ts and people.ts say
 * what its sides look like. None of it is loaded until somebody tilts the map.
 */
import { letter } from '../../shaders/drawings';
import { HIGH } from '../../shaders/tilt';
import { raisedOf } from '../../tilt';
import { Role, type Stamp } from '../stamps';

/** By how many characters the top of something is seen away from its foot, across and down. */
export type Lean = readonly [cols: number, rows: number];

const BLANK = letter(' ');
const letters = new Map<string, number>();
const letterOf = (glyph: string) => {
  let code = letters.get(glyph);
  if (code === undefined) letters.set(glyph, (code = letter(glyph)));
  return code;
};

/**
 * What is drawn of something from above, stood up: its places are those of that drawing, and its
 * characters are as the sheet has them (stamps.ts `toLetters`), like those of the drawing it is made from.
 */
export type Raised = Stamp & {
  /** How high each character is, `HIGH` steps to what counts as a meter (tilt.ts `raisedOf`). */
  highs: Uint8Array;
  /** Where its first character is, in the drawing from above. */
  from: readonly [col: number, row: number];
};

/** A character of a side: what it is, and what draws it. */
export type Mark = readonly [role: Role, glyph: string];

/** What draws a post, which is seen the way everything leans: up the screen, aslant or across it. */
export const postOf = ([dx, dy]: Lean) => {
  const steep = Math.abs(dy) * 1.65;
  if (Math.abs(dx) > 2.5 * steep) return '-';
  if (Math.abs(dx) < 0.6 * steep) return '|';
  return dx * dy < 0 ? '/' : '\\';
};

/** As far up as a drawing goes: from the ground it stands on, m, to its top. */
export type Reach = readonly [from: number, to: number];

/** What a height share of the way up counts as, in the steps of `Raised.highs`. */
export const highIn = ([from, to]: Reach, share: number) => {
  const least = raisedOf(from);
  return Math.min(255, Math.round((least + (raisedOf(to) - least) * share) * HIGH));
};

/** Characters over a drawing's own and round it; whichever is the highest at a place is seen. */
export class Board {
  private readonly cells: Uint8Array;
  private readonly highs: Int16Array;

  /** From one place of the drawing to another, both of them on it. */
  constructor(
    readonly left: number,
    readonly top: number,
    readonly cols: number,
    readonly rows: number,
  ) {
    this.cells = new Uint8Array(cols * rows * 2);
    this.highs = new Int16Array(cols * rows).fill(-1);
  }

  put(col: number, row: number, high: number, role: Role, code: number) {
    const [c, r] = [col - this.left, row - this.top];
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return;
    const at = r * this.cols + c;
    if (this.highs[at]! > high) return;
    this.highs[at] = high;
    this.cells[at * 2] = code;
    this.cells[at * 2 + 1] = role;
  }

  mark(col: number, row: number, high: number, [role, glyph]: Mark) {
    this.put(col, row, high, role, letterOf(glyph));
  }

  /** The drawing, no larger than it is, with a margin of cleared ground round it, a character wide. */
  finish(): Raised {
    let [left, top, right, bottom] = [this.cols, this.rows, 0, 0];
    this.each((col, row) => {
      [left, top] = [Math.min(left, col), Math.min(top, row)];
      [right, bottom] = [Math.max(right, col), Math.max(bottom, row)];
    });
    const cols = Math.max(0, right - left) + 3,
      rows = Math.max(0, bottom - top) + 3;
    const cells = new Uint8Array(cols * rows * 2),
      highs = new Uint8Array(cols * rows);
    this.each((col, row, at) => {
      const to = (row - top + 1) * cols + col - left + 1,
        role = this.cells[at * 2 + 1]!;
      if (role > Role.clear)
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const near = to + dy * cols + dx;
            if (cells[near * 2 + 1]) continue;
            cells[near * 2] = BLANK;
            cells[near * 2 + 1] = Role.clear;
          }
      cells[to * 2] = this.cells[at * 2]!;
      cells[to * 2 + 1] = role;
      highs[to] = Math.max(0, this.highs[at]!);
    });
    return { cols, rows, cells, highs, from: [this.left + left - 1, this.top + top - 1] };
  }

  private each(visit: (col: number, row: number, at: number) => void) {
    for (let at = 0; at < this.cols * this.rows; at++)
      if (this.cells[at * 2 + 1] !== Role.none)
        visit(at % this.cols, Math.floor(at / this.cols), at);
  }
}

/** Room for a drawing and for all of it as far out as its top goes, `over` times as far. */
export const boardFor = ({ cols, rows }: Stamp, [dx, dy]: Lean, over = 1) => {
  const [x, y] = [dx * over, dy * over].map((by) => (by < 0 ? Math.floor(by) : Math.ceil(by)));
  return new Board(Math.min(0, x!), Math.min(0, y!), cols + Math.abs(x!), rows + Math.abs(y!));
};

/** What `extrude` asks about a drawing: a character of it is known by its place there. */
export type Solid = {
  /** How high it is there, 0-1 of the way up. What lies on the ground is 0, and has no sides. */
  top(at: number, role: Role): number;
  /** Its side under one of its characters, so high up. Nothing: one looks through under it there. */
  side(at: number, role: Role, share: number): Mark | undefined;
  /** What is seen of it from above, if that isn't as it is drawn. */
  over?(at: number, role: Role): Mark | undefined;
};

/**
 * Stands a drawing up. A line of sight goes down from over its top, by whole characters, until it
 * meets its top or one of the sides that face the middle of the screen.
 */
export function extrude(flat: Stamp, lean: Lean, reach: Reach, solid: Solid): Raised {
  const { cols, rows, cells } = flat;
  const steps = Math.max(1, Math.abs(lean[0]), Math.abs(lean[1]));
  const board = boardFor(flat, lean);
  // How far up each character of the drawing goes, in steps; -1 where there is none.
  const tops = new Int16Array(cols * rows).fill(-1);
  for (let at = 0; at < tops.length; at++) {
    const role = cells[at * 2 + 1]!;
    if (role > Role.clear || (role === Role.clear && cells[at * 2] !== BLANK))
      tops[at] = Math.round(solid.top(at, role) * steps);
  }
  const by = Array.from({ length: steps + 1 }, (_, i) =>
    lean.map((far) => Math.round((far * i) / steps)),
  );
  const highs = by.map((_, i) => highIn(reach, i / steps));
  for (let row = board.top; row < board.top + board.rows; row++)
    for (let col = board.left; col < board.left + board.cols; col++)
      for (let i = steps; i >= 0; i--) {
        const [c, r] = [col - by[i]![0]!, row - by[i]![1]!];
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const at = r * cols + c,
          top = tops[at]!;
        if (top < i) continue;
        const role = cells[at * 2 + 1]!;
        if (top === i) {
          const seen = solid.over?.(at, role);
          if (seen) board.mark(col, row, highs[i]!, seen);
          else board.put(col, row, highs[i]!, role, cells[at * 2]!);
          break;
        }
        const seen = solid.side(at, role, (i + 0.5) / steps);
        if (!seen) continue;
        board.mark(col, row, highs[i]!, seen);
        break;
      }
  return board.finish();
}

/** Something that is only as high up as it is, without a side: whoever sits on it is under it. */
export const lifted = (flat: Stamp, [dx, dy]: Lean, high: number): Raised => ({
  ...flat,
  highs: new Uint8Array(flat.cols * flat.rows).fill(Math.min(255, Math.round(high * HIGH))),
  from: [dx, dy],
});
