/**
 * The ridges and ravines of a city's mountain (`<city>.hills.json`, DATA.md): how high the ground lies
 * on its slopes, finer than the relief (relief.ts) and only for the light and shade on them, so the
 * map asks for it once they are in view. Zod-free: the browser checks it with `isHills`.
 */
export type Hills = {
  /** West, south, east, north. */
  bounds: [number, number, number, number];
  cols: number;
  rows: number;
  /** How many m one step of height is. */
  unit: number;
  /**
   * Row by row from the north-west, a character each: by how many steps a height is off what the ones
   * before it lead to expect (`expected`), as `ZERO` and 2n for n more, 2n - 1 for n fewer.
   */
  steps: string;
};

const ZERO = 35,
  LAST = 126;
const MOST = 0x10000;

/** The height that the ground comes to if it goes on as it does on the row above. */
const expected = (heights: ArrayLike<number>, cols: number, at: number): number => {
  const left = at % cols > 0;
  if (at < cols) return left ? heights[at - 1]! : 0;
  return left
    ? heights[at - 1]! + heights[at - cols]! - heights[at - cols - 1]!
    : heights[at - cols]!;
};

/** Heights in whole steps, as `steps` has them. */
export function packHills(heights: ArrayLike<number>, cols: number): string {
  return Array.from(heights, (height, at) => {
    const off = height - expected(heights, cols, at);
    const code = ZERO + (off >= 0 ? 2 * off : -2 * off - 1);
    if (!Number.isInteger(code) || code > LAST) throw new Error(`hills: a step of ${off} at ${at}`);
    return String.fromCharCode(code);
  }).join('');
}

/** The heights again, m. */
export function hillHeights({ cols, unit, steps }: Hills): Float32Array {
  const heights = new Float32Array(steps.length);
  for (let at = 0; at < steps.length; at++) {
    const code = steps.charCodeAt(at) - ZERO;
    heights[at] = expected(heights, cols, at) + (code % 2 ? -(code + 1) / 2 : code / 2);
  }
  return heights.map((height) => height * unit);
}

export function isHills(value: unknown): value is Hills {
  if (!value || typeof value !== 'object') return false;
  const { bounds, cols, rows, unit, steps } = value as Partial<Hills>;
  const whole = (count: unknown) => Number.isInteger(count) && (count as number) >= 3;
  return (
    Array.isArray(bounds) &&
    bounds.length === 4 &&
    bounds.every((side) => Number.isFinite(side)) &&
    bounds[0] < bounds[2] &&
    bounds[1] < bounds[3] &&
    whole(cols) &&
    whole(rows) &&
    typeof unit === 'number' &&
    unit > 0 &&
    typeof steps === 'string' &&
    steps.length === cols! * rows! &&
    steps.length <= MOST &&
    /^[#-~]*$/.test(steps)
  );
}
