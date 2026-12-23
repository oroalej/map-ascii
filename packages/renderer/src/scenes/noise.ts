/** Smooth noise for what billows, licks and flows in a scene: the same for the same place. */
import { sample } from '../life/exhaust';

/** Values on a square of places that repeats, so far apart that nobody sees it. */
const SIDE = 128;
const LAST = SIDE - 1;
const VALUES = Float32Array.from({ length: SIDE * SIDE }, (_, i) => sample(i, 7, 131));

/** 0-1, changing smoothly from one whole number to the next; `tag` for another one like it. */
export function noise(x: number, y: number, tag = 0) {
  // It is asked for thousands of times a picture, hence so plain.
  const left = Math.floor(x);
  const top = Math.floor(y);
  let u = x - left;
  let v = y - top;
  u *= u * (3 - 2 * u);
  v *= v * (3 - 2 * v);
  const col = (left + tag * 37) & LAST;
  const next = (col + 1) & LAST;
  const row = ((top + tag * 59) & LAST) * SIDE;
  const under = (row + SIDE) & (SIDE * SIDE - 1);
  const upper = VALUES[row + col]! * (1 - u) + VALUES[row + next]! * u;
  const lower = VALUES[under + col]! * (1 - u) + VALUES[under + next]! * u;
  return upper * (1 - v) + lower * v;
}

/** The same, and it changes shape with `t` too. */
export function churn(x: number, y: number, t: number, tag = 0) {
  const turn = Math.floor(t);
  const share = t - turn;
  const before = noise(x, y, tag + turn);
  return before + (noise(x, y, tag + turn + 1) - before) * share * share * (3 - 2 * share);
}

/** How many characters apart `evenly` works a value out. */
const APART = 4;
/** What changes slowly over the screen, worked out at some of its characters, even between them. */
export function evenly(cols: number, rows: number, value: (col: number, row: number) => number) {
  const across = Math.ceil(cols / APART) + 1;
  const down = Math.ceil(rows / APART) + 1;
  const values = new Float32Array(across * down);
  for (let i = 0; i < values.length; i++)
    values[i] = value((i % across) * APART, Math.floor(i / across) * APART);
  return (col: number, row: number) => {
    const i = Math.floor(row / APART) * across + Math.floor(col / APART);
    const u = (col % APART) / APART;
    const v = (row % APART) / APART;
    return (
      (values[i]! * (1 - u) + values[i + 1]! * u) * (1 - v) +
      (values[i + across]! * (1 - u) + values[i + across + 1]! * u) * v
    );
  };
}
