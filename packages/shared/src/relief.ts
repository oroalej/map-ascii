/**
 * How high the ground lies around a city (`<city>.relief.json`, DATA.md): a coarse grid that the
 * pipeline cuts from the elevation model, for whatever goes by height and not by what is mapped, like
 * the clouds on a mountain. Zod-free: the browser checks it with `isRelief`.
 */
export type Relief = Heights & {
  /** The land all around it, coarser: for the mountains that the sun comes up behind. */
  around?: Heights;
  /** The valleys that cold air runs down at night. */
  valleys?: Valley[];
};

export type Heights = {
  /** West, south, east, north. */
  bounds: [number, number, number, number];
  cols: number;
  rows: number;
  /** How many m one step of `heights` is. */
  unit: number;
  /** Row by row from the north-west: each the height in the middle of its part of the bounds, 0–255. */
  heights: number[];
};

/** A stretch of valley, down from its head or from where two meet to the next. */
export type Valley = {
  /** Its bed: steps of `VALLEY_STEP` degrees east and north, the first from 0, 0. */
  line: number[];
  /** How far the low ground goes to either side at each of those points, tens of m. */
  half: number[];
  /** How far down from its farthest head it starts, m. */
  from: number;
};
/** Degrees to a step of a valley's line: about 11 m. */
export const VALLEY_STEP = 1e-4;

const MOST = 0x10000;
const whole = (value: unknown, from: number, to: number): value is number =>
  Number.isInteger(value) && (value as number) >= from && (value as number) <= to;

function isValley(value: unknown): value is Valley {
  if (!value || typeof value !== 'object') return false;
  const { line, half, from } = value as Partial<Valley>;
  return (
    Array.isArray(line) &&
    Array.isArray(half) &&
    half.length >= 2 &&
    line.length === 2 * half.length &&
    line.every((step) => Number.isInteger(step)) &&
    half.every((width) => whole(width, 1, 1000)) &&
    whole(from, 0, 1e6)
  );
}

export function isRelief(value: unknown): value is Relief {
  if (!isHeights(value)) return false;
  const { around, valleys } = value as Relief;
  return (
    (around === undefined || isHeights(around)) &&
    (valleys === undefined || (Array.isArray(valleys) && valleys.every(isValley)))
  );
}

function isHeights(value: unknown): value is Heights {
  if (!value || typeof value !== 'object') return false;
  const { bounds, cols, rows, unit, heights } = value as Partial<Heights>;
  return (
    Array.isArray(bounds) &&
    bounds.length === 4 &&
    bounds.every((side) => Number.isFinite(side)) &&
    bounds[0] < bounds[2] &&
    bounds[1] < bounds[3] &&
    whole(cols, 2, MOST) &&
    whole(rows, 2, MOST) &&
    cols * rows <= MOST &&
    typeof unit === 'number' &&
    unit > 0 &&
    unit <= 100 &&
    Array.isArray(heights) &&
    heights.length === cols * rows &&
    heights.every((height) => whole(height, 0, 255))
  );
}

/** The height of the ground at a place, m, between the grid's; past its edge, as at the edge. */
export function reliefAt(
  relief: Omit<Heights, 'heights'> & { heights: ArrayLike<number> },
  lng: number,
  lat: number,
): number {
  const { bounds, cols, rows, unit, heights } = relief;
  const [west, south, east, north] = bounds;
  const x = Math.max(0, Math.min(cols - 1, ((lng - west) / (east - west)) * cols - 0.5));
  const y = Math.max(0, Math.min(rows - 1, ((north - lat) / (north - south)) * rows - 0.5));
  const [col, row] = [Math.min(cols - 2, Math.floor(x)), Math.min(rows - 2, Math.floor(y))];
  const at = (dx: number, dy: number) => heights[(row + dy) * cols + col + dx]!;
  const [f, g] = [x - col, y - row];
  const top = at(0, 0) * (1 - f) + at(1, 0) * f,
    bottom = at(0, 1) * (1 - f) + at(1, 1) * f;
  return (top * (1 - g) + bottom * g) * unit;
}
