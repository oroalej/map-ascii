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

/** How many looks there are to one change of `softly`, and how many of them until it repeats. */
const FINE = 16;
const WOVEN = 512;
let woven: Uint8Array | undefined;
/**
 * The same kind of noise worked out once and only looked up, for what asks for it at every character
 * of the screen, more than once. It repeats every 32.
 */
export function softly() {
  const all = (woven ??= weave());
  return (x: number, y: number) =>
    all[(((y * FINE) & (WOVEN - 1)) << 9) | ((x * FINE) & (WOVEN - 1))]! / 255;
}
function weave() {
  const all = new Uint8Array(WOVEN * WOVEN);
  const cells = WOVEN / FINE;
  const curve = Float32Array.from({ length: FINE }, (_, i) => (i / FINE) ** 2 * (3 - (2 * i) / FINE)); // prettier-ignore
  for (let y = 0; y < WOVEN; y++) {
    const [upper, v] = [Math.floor(y / FINE) * SIDE, curve[y % FINE]!];
    const under = ((Math.floor(y / FINE) + 1) % cells) * SIDE;
    for (let x = 0; x < WOVEN; x++) {
      const [col, u] = [Math.floor(x / FINE), curve[x % FINE]!];
      const next = (col + 1) % cells;
      const [a, b] = [VALUES[upper + col]!, VALUES[upper + next]!];
      const [c, d] = [VALUES[under + col]!, VALUES[under + next]!];
      all[y * WOVEN + x] = 255 * ((a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v);
    }
  }
  return all;
}

/** How many lanes of `lanes` there are, and how long each is until it repeats, characters. */
export const LANES = 256;
/**
 * Lanes cut into pieces of `least` to `most` characters, a number from 1 to 255 for each piece:
 * whatever flies by in streaks shows those below a share of that, and each of them is unbroken.
 */
export function lanes(least: number, most: number, tag: number) {
  const all = new Uint8Array(LANES * LANES);
  for (let lane = 0; lane < LANES; lane++)
    for (let at = 0, n = 0; at < LANES; n++) {
      const own = lane * LANES + n;
      const long = least + Math.floor(sample(own, tag, 137) * (most - least + 1));
      all.fill(1 + Math.floor(sample(own, tag, 139) * 255), lane * LANES + at, lane * LANES + Math.min(LANES, at + long)); // prettier-ignore
      at += long;
    }
  return all;
}
