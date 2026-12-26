/**
 * The ridges and ravines of a city's mountain (`<city>.hills.json`, DATA.md): how high the ground lies
 * on its slopes, finer than the relief (relief.ts) and only for the light and shade on them, and the
 * streams in its ravines, so the map asks for it once they are in view. Zod-free: the browser checks
 * it with `isHills`.
 *
 * A height every 30 m would be far too much to load as it is. They are kept as a picture is: halved
 * again and again into the lie of the land and what each place is off the middle of the ones beside it
 * (the 5/3 wavelet of JPEG 2000), and what is too little to be seen on a slope is left out.
 */
export type Hills = {
  /** West, south, east, north. */
  bounds: [number, number, number, number];
  cols: number;
  rows: number;
  /** How exact the finest differences are, m; each coarser lot is `FINER` times as exact. */
  unit: number;
  /** All of them, from the coarsest to the finest lot: `ZERO` and 2n for n of its steps more, 2n - 1 for n fewer. */
  steps: string;
  /** The streams that run down its ravines and that no map has, each to where the next begins. */
  streams?: Stream[];
};
export type Stream = {
  /** Its bed, downstream: steps of `STREAM_STEP` degrees east and north, the first from the bounds' south-west corner, each a number as in `Hills.steps`. */
  line: string;
  /** Half as wide as it is, dm. */
  half: number;
};
/** Some 11 m. */
export const STREAM_STEP = 1e-4;

const ZERO = 35,
  LAST = 126,
  /** From this many steps on there is a sign of its own, and the number in two after it. */
  MANY = LAST - ZERO;
const MOST = 0x20000;
const HALVINGS = 4,
  FINER = 1.6;

/** Lines of a grid: how many cells there are, how far one is from the next, and the same for the lines. */
type Lines = [count: number, step: number, lines: number, line: number];
/** The parts that are left of the grid at each halving, the whole of it first. */
const partsOf = (cols: number, rows: number) =>
  Array.from({ length: HALVINGS + 1 }, (_, i) => [
    Math.ceil(cols / 2 ** i),
    Math.ceil(rows / 2 ** i),
  ]) as [number, number][];

/** Halves lines: what lies between the middles of others comes to be how far it is off them, behind all those. */
function halve(cells: Float32Array, [count, step, lines, line]: Lines, back: boolean) {
  const half = Math.ceil(count / 2);
  const own = new Float32Array(count);
  /** Its cells by whether they stay, `own[i]`, or are taken off, `own[half + i]`. */
  const lift = () => {
    for (let i = 0; i < count - half; i++) {
      const middle = (own[i]! + own[Math.min(half - 1, i + 1)]!) / 2;
      own[half + i]! += back ? middle : -middle;
    }
  };
  const settle = () => {
    const last = count - half - 1;
    for (let i = 0; i < half; i++) {
      const off = (own[half + Math.max(0, i - 1)]! + own[half + Math.min(last, i)]!) / 4;
      own[i]! += back ? -off : off;
    }
  };
  for (let l = 0; l < lines; l++) {
    const cell = (i: number) => l * line + i * step;
    const apart = (i: number) => (i % 2 ? half + (i >> 1) : i >> 1);
    for (let i = 0; i < count; i++) own[back ? i : apart(i)] = cells[cell(i)]!;
    if (back) {
      settle();
      lift();
    } else {
      lift();
      settle();
    }
    for (let i = 0; i < count; i++) cells[cell(i)] = own[back ? apart(i) : i]!;
  }
}

/** Every cell of the halved grid in the order of `steps`, with how exact it is, in `unit`. */
function* order(
  cols: number,
  rows: number,
): Generator<[cell: number, exact: number, row: boolean]> {
  const parts = partsOf(cols, rows);
  const [wide, high] = parts[HALVINGS]!;
  for (let row = 0; row < high; row++)
    for (let col = 0; col < wide; col++) yield [row * cols + col, FINER ** -HALVINGS, true];
  for (let i = HALVINGS - 1; i >= 0; i--) {
    const [[across, down], [left, top]] = [parts[i]!, parts[i + 1]!];
    for (const [x, y, right, bottom] of [
      [left, 0, across, top],
      [0, top, left, down],
      [left, top, across, down],
    ] as const)
      for (let row = y; row < bottom; row++)
        for (let col = x; col < right; col++) yield [row * cols + col, FINER ** -i, false];
  }
}

const signOf = (value: number) => String.fromCharCode(ZERO + value);
/** A whole number in one sign, or in three. */
function signsOf(value: number): string {
  const code = value >= 0 ? 2 * value : -2 * value - 1;
  return code < MANY ? signOf(code) : signOf(MANY) + signOf(Math.floor(code / MANY)) + signOf(code % MANY); // prettier-ignore
}
/** Those numbers again. */
function* numbersIn(signs: string): Generator<number, undefined> {
  let at = 0;
  const next = () => signs.charCodeAt(at++) - ZERO;
  while (at < signs.length) {
    let code = next();
    if (code === MANY) code = next() * MANY + next();
    yield code % 2 ? -(code + 1) / 2 : code / 2;
  }
  return undefined;
}

/** Heights in m, row by row from the north-west, as `steps` has them. */
export function packHills(heights: ArrayLike<number>, cols: number, unit: number): string {
  const rows = heights.length / cols;
  const cells = Float32Array.from(heights);
  for (const [across, down] of partsOf(cols, rows).slice(0, HALVINGS)) {
    halve(cells, [across, 1, down, cols], false);
    halve(cells, [down, cols, across, 1], false);
  }
  let steps = '',
    before = 0;
  for (const [cell, exact, coarse] of order(cols, rows)) {
    const by = cells[cell]! / (unit * exact);
    // What is hardly there is left out.
    const all = Math.sign(by) * Math.floor(Math.abs(by) + (coarse ? 0.5 : 0.4));
    const value = coarse ? all - before : all;
    if (coarse) before = all;
    steps += signsOf(value);
  }
  return steps;
}

/** The heights again, m. */
export function hillHeights({ cols, rows, unit, steps }: Hills): Float32Array {
  const cells = new Float32Array(cols * rows);
  const numbers = numbersIn(steps);
  let before = 0;
  for (const [cell, exact, coarse] of order(cols, rows)) {
    const value = numbers.next().value ?? 0;
    before += value;
    cells[cell] = (coarse ? before : value) * unit * exact;
  }
  for (const [across, down] of partsOf(cols, rows).slice(0, HALVINGS).reverse()) {
    halve(cells, [down, cols, across, 1], true);
    halve(cells, [across, 1, down, cols], true);
  }
  return cells;
}

/** A stream's bed as `Stream.line` has it, from steps of `STREAM_STEP` off the south-west corner. */
export const packStream = (points: readonly (readonly [number, number])[]): string =>
  points
    .flatMap((to, i) => [0, 1].map((k) => signsOf(to[k]! - (i ? points[i - 1]![k]! : 0))))
    .join('');
/** Its bed again, as places. */
export function streamLine(
  { bounds }: Pick<Hills, 'bounds'>,
  { line }: Stream,
): [number, number][] {
  const numbers = [...numbersIn(line)];
  const at: [number, number] = [bounds[0], bounds[1]];
  return Array.from({ length: numbers.length / 2 }, (_, i) => {
    at[0] += numbers[2 * i]! * STREAM_STEP;
    at[1] += numbers[2 * i + 1]! * STREAM_STEP;
    return [...at];
  });
}

const SIGNS = /^[#-~]*$/;
/** How many numbers there are in it, or NaN. */
const countIn = (signs: unknown): number =>
  typeof signs === 'string' && SIGNS.test(signs) ? signs.length - 2 * manyIn(signs) : NaN;
/** How many of them have a sign of their own: the two after one are its number. */
function manyIn(signs: string): number {
  const sign = signOf(MANY);
  let many = 0;
  for (let at = signs.indexOf(sign); at >= 0; at = signs.indexOf(sign, at + 3)) many++;
  return many;
}
const isStream = (value: unknown): value is Stream => {
  if (!value || typeof value !== 'object') return false;
  const { line, half } = value as Partial<Stream>;
  const numbers = countIn(line);
  return numbers >= 4 && numbers % 2 === 0 && typeof half === 'number' && half > 0;
};

export function isHills(value: unknown): value is Hills {
  if (!value || typeof value !== 'object') return false;
  const { bounds, cols, rows, unit, steps, streams } = value as Partial<Hills>;
  const whole = (count: unknown) => Number.isInteger(count) && (count as number) >= 32;
  return (
    Array.isArray(bounds) &&
    bounds.length === 4 &&
    bounds.every((side) => Number.isFinite(side)) &&
    bounds[0] < bounds[2] &&
    bounds[1] < bounds[3] &&
    whole(cols) &&
    whole(rows) &&
    cols! * rows! <= MOST &&
    typeof unit === 'number' &&
    unit > 0 &&
    countIn(steps) === cols! * rows! &&
    (streams === undefined || (Array.isArray(streams) && streams.every(isStream)))
  );
}
