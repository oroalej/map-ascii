/**
 * Large letters for the scenes: a poster face of strokes two characters wide, that a word is set in
 * as whole characters of the map. Larger ones are the same letters with their corners rounded.
 */

/** Rows of a letter as it is drawn below. */
const HIGH = 7;
const DRAWN = `
A|.####.|##..##|##..##|######|##..##|##..##|##..##
B|#####.|##..##|##..##|#####.|##..##|##..##|#####.
C|.####.|##..##|##....|##....|##....|##..##|.####.
D|#####.|##..##|##..##|##..##|##..##|##..##|#####.
E|######|##....|##....|#####.|##....|##....|######
F|######|##....|##....|#####.|##....|##....|##....
G|.####.|##..##|##....|##.###|##..##|##..##|.#####
H|##..##|##..##|##..##|######|##..##|##..##|##..##
I|####|.##.|.##.|.##.|.##.|.##.|####
J|..####|....##|....##|....##|##..##|##..##|.####.
K|##..##|##..##|##.##.|####..|##.##.|##..##|##..##
L|##....|##....|##....|##....|##....|##....|######
M|##....##|###..###|########|##.##.##|##.##.##|##....##|##....##
N|##...##|###..##|####.##|##.####|##..###|##...##|##...##
O|.####.|##..##|##..##|##..##|##..##|##..##|.####.
P|#####.|##..##|##..##|#####.|##....|##....|##....
Q|.####.|##..##|##..##|##..##|##.###|##..##|.#####
R|#####.|##..##|##..##|#####.|####..|##.##.|##..##
S|.####.|##..##|##....|.####.|....##|##..##|.####.
T|######|..##..|..##..|..##..|..##..|..##..|..##..
U|##..##|##..##|##..##|##..##|##..##|##..##|.####.
V|##..##|##..##|##..##|##..##|##..##|.####.|..##..
W|##....##|##....##|##.##.##|##.##.##|########|###..###|##....##
X|##..##|##..##|.####.|..##..|.####.|##..##|##..##
Y|##..##|##..##|.####.|..##..|..##..|..##..|..##..
Z|######|....##|...##.|..##..|.##...|##....|######
0|.####.|##..##|##..##|##..##|##..##|##..##|.####.
1|..##|.###|####|..##|..##|..##|..##
2|.####.|##..##|....##|...##.|.##...|##....|######
3|.####.|##..##|....##|..###.|....##|##..##|.####.
4|...###|..####|.##.##|##..##|######|....##|....##
5|######|##....|#####.|....##|....##|##..##|.####.
6|.####.|##....|##....|#####.|##..##|##..##|.####.
7|######|....##|...##.|...##.|..##..|..##..|..##..
8|.####.|##..##|##..##|.####.|##..##|##..##|.####.
9|.####.|##..##|##..##|.#####|....##|....##|.####.
-|....|....|....|####|....|....|....
.|..|..|..|..|..|##|##
,|..|..|..|..|##|##|#.
 |...|...|...|...|...|...|...
`;
const FACE = new Map(
  DRAWN.split('\n')
    .slice(1, -1)
    .map((line) => [line[0]!, line.slice(2).split('|')]),
);

/** The rows that tell each letter from the others, if it is only as high as this. */
const LOW = [0, 2, 3, 4, 6];
/** The letters of a line as low as they can be read, as the rows of characters they are drawn in. */
export const lowLetters = (line: string) =>
  [...line].map((letter) => LOW.map((row) => FACE.get(letter)![row]!));

/** A character of a word: where it is in the word, and how it was written. */
export type Piece = {
  col: number;
  row: number;
  /** Which letter of the word it belongs to, from the first. */
  letter: number;
  /** When a pen gets there, 0-1 through its letter. */
  order: number;
  /** Which sides of the stroke it lies on: the light's, and the shaded one. */
  bright: boolean;
  dark: boolean;
};
export type Word = {
  cols: number;
  rows: number;
  letters: number;
  pieces: readonly Piece[];
  /** How many characters a stroke of the drawing takes: 1 for the smallest letters. */
  scale: number;
};

/** Whether a letter has ink at a place in its drawing: between two characters, half of each. */
function inked(rows: readonly string[], x: number, y: number) {
  const [left, top] = [Math.floor(x), Math.floor(y)];
  const at = (col: number, row: number) => (rows[row]?.[col] === '#' ? 1 : 0);
  const [u, v] = [x - left, y - top];
  const upper = at(left, top) * (1 - u) + at(left + 1, top) * u;
  const lower = at(left, top + 1) * (1 - u) + at(left + 1, top + 1) * u;
  return upper * (1 - v) + lower * v > 0.5;
}

/** Follows the strokes of a letter from its top left, the way ink would run along them. */
function written(cells: ReadonlySet<number>, stride: number): Map<number, number> {
  const steps = new Map<number, number>();
  let longest = 0;
  for (const start of [...cells].sort(
    (a, b) => (a % stride) + a / stride - ((b % stride) + b / stride),
  )) {
    if (steps.has(start)) continue;
    steps.set(start, longest);
    const next = [start];
    for (let i = 0; i < next.length; i++) {
      const here = next[i]!;
      const step = steps.get(here)! + 1;
      for (const near of [here + 1, here - 1, here + stride, here - stride])
        if (cells.has(near) && !steps.has(near)) {
          steps.set(near, step);
          longest = Math.max(longest, step);
          next.push(near);
        }
    }
  }
  for (const [cell, step] of steps) steps.set(cell, step / (longest || 1));
  return steps;
}

/** A word in letters `across` and `down` times as large as they are drawn, `gap` characters apart. */
function set(lines: readonly string[], across: number, down: number, gap: number): Word {
  const rowsOf = (line: string) => [...line].map((letter) => FACE.get(letter) ?? FACE.get(' ')!);
  const widthOf = (rows: readonly string[]) => Math.round(rows[0]!.length * across);
  const widths = lines.map((line) =>
    rowsOf(line).reduce((sum, rows) => sum + widthOf(rows) + gap, -gap),
  );
  const cols = Math.max(...widths);
  const high = HIGH * down;
  const between = down + 1;
  const pieces: Piece[] = [];
  let letter = 0;
  lines.forEach((line, i) => {
    let left = Math.floor((cols - widths[i]!) / 2);
    const top = i * (high + between);
    for (const rows of rowsOf(line)) {
      const wide = widthOf(rows);
      // Room at both ends, so that no two sides of it touch in the numbers.
      const stride = wide + 2;
      const cells = new Set<number>();
      for (let row = 0; row < high; row++)
        for (let col = 0; col < wide; col++)
          if (inked(rows, (col + 0.5) / across - 0.5, (row + 0.5) / down - 0.5))
            cells.add((row + 1) * stride + col + 1);
      const order = written(cells, stride);
      for (const cell of cells)
        pieces.push({
          col: left + (cell % stride) - 1,
          row: top + Math.floor(cell / stride) - 1,
          letter,
          order: order.get(cell)!,
          bright: !cells.has(cell - stride) || !cells.has(cell - 1),
          dark: !cells.has(cell + stride) || !cells.has(cell + 1),
        });
      left += wide + gap;
      letter++;
    }
  });
  return {
    cols,
    rows: lines.length * (high + between) - between,
    letters: letter,
    pieces,
    scale: down,
  };
}

const words = new Map<string, Word>();

/**
 * A text as large letters, about `rows` characters high with all its lines and no more than `room`
 * characters wide, as long as the smallest letters fit in that.
 */
export function wordOf(text: string, rows: number, room: number): Word {
  const lines = text.split('\n');
  let down = Math.max(1, Math.round((rows + 2) / (lines.length * (HIGH + 1))));
  const key = `${text}/${down}/${room}`;
  let word = words.get(key);
  if (word) return word;
  if (words.size > 60) words.clear();
  for (; ; down--) {
    // Large letters are a little wider for their height; strokes stay whole characters.
    const across = down === 1 ? 1 : Math.round(down * 2.5) / 2;
    word = set(lines, across, down, down + 1);
    if (word.cols > room && down > 1) word = set(lines, down, down, down + 1);
    if (word.cols > room) word = set(lines, down, down, down);
    if (word.cols <= room || down === 1) break;
  }
  words.set(key, word);
  return word;
}
