/**
 * What billows: smoke, steam and dust as one body made of heads, round puffs that go their own way.
 * How thick they are adds up, and the highest one at a place shows its light side. Whoever has such
 * heads says what character and color each place gets.
 */
import { clamp, lerp } from '../math';
import { noise } from '../scenes/noise';

export type Billow = {
  /** Where it is, m east and south, and how far it reaches, m. */
  x: number;
  y: number;
  size: number;
  /** How high it counts beside the others, m: which of two is seen, and how they shade each other. */
  lift: number;
  /** How thick it is, and how far through its life, 0-1. */
  dense: number;
  age: number;
  /** Its own number, for its shape. */
  n: number;
};

/** How far a head reaches at its widest, as a share of its size. */
export const REACH = 1.3;
/** Where the light comes from: up and to the left, and from above. */
export const LIGHT = [-0.55, -0.6, 0.58] as const;

export type Grain = {
  /** How much ground a character covers, m, across and down. */
  w: number;
  h: number;
  /** It is worked out for every character, but from close by only so finely, m, and evened out between. */
  fine: number;
  /** What is thinner than that is not to be seen, 0-1. */
  thin: number;
  /** How much smaller curls there are in it from close by. */
  curls?: number;
  light?: readonly [east: number, south: number, up: number];
  sees: (col: number, row: number) => boolean;
};
/** A place in the body: its character and place, m, how dense and bright it is there, 0-1, and whose head shows. */
export type Put = (
  col: number,
  row: number,
  x: number,
  y: number,
  dense: number,
  bright: number,
  head: number,
) => void;

/** What it is between a place and the ones to its right and below it. */
const even = (of: Float32Array, at: number, cols: number, u: number, v: number) =>
  (of[at]! * (1 - u) + of[at + 1]! * u) * (1 - v) +
  (of[at + cols]! * (1 - u) + of[at + cols + 1]! * u) * v;

/** Goes over every character that shows any of them. Of heads as high as each other the first is seen. */
export function billow(heads: readonly Billow[], grain: Grain, put: Put): void {
  if (!heads.length) return;
  const { w, h, fine, thin, sees, curls = 0, light: [LX, LY, LZ] = LIGHT } = grain; // prettier-ignore
  const across = Math.max(w, fine);
  const down = Math.max(h, 1.65 * fine);
  const ends = (way: 1 | -1, axis: 'x' | 'y') =>
    way * Math.max(...heads.map((head) => way * head[axis] + REACH * head.size));
  const left = Math.floor(ends(-1, 'x') / across) - 1;
  const top = Math.floor(ends(-1, 'y') / down) - 1;
  const cols = Math.ceil(ends(1, 'x') / across) - left + 3;
  const rows = Math.ceil(ends(1, 'y') / down) - top + 3;
  const thick = new Float32Array(cols * rows);
  const high = new Float32Array(cols * rows);
  const whose = new Uint8Array(cols * rows);
  // Where they hide all that is below, nothing more is worked out.
  heads.forEach(({ x, y, n, age, size, lift, dense }, i) => {
    const most = lift + size;
    const [first, last] = [Math.ceil((y - REACH * size) / down), (y + REACH * size) / down];
    for (let row = first; row <= last; row++) {
      const v = (row * down - y) / size;
      const half = Math.sqrt(Math.max(0, REACH * REACH - v * v));
      const end = (x + half * size) / across;
      for (let col = Math.ceil((x - half * size) / across); col <= end; col++) {
        const at = (row - top) * cols + col - left;
        if (thick[at]! > 2 && high[at]! > most) continue;
        const u = (col * across - x) / size;
        // Round lumps with creases between them.
        const lump = Math.abs(2 * noise(u * 1.3 + n * 7.3, v * 1.3 + age * 5) - 1);
        const off = Math.sqrt(u * u + v * v) + 0.35 - lump;
        if (off >= 1) continue;
        const up = off <= 0 ? 1 : Math.sqrt(1 - off * off);
        thick[at]! += dense * up;
        const z = lift + size * (0.75 * up + 0.5 * lump);
        if (z <= high[at]!) continue;
        high[at] = z;
        whose[at] = i;
      }
    }
  });
  const light = new Float32Array(cols * rows);
  for (let at = cols; at < cols * (rows - 1); at++) {
    if (!thick[at]) continue;
    thick[at] = 1 - Math.exp(-1.6 * thick[at]!);
    // How it falls off to the right and down, away from the light.
    const east = (high[at + 1]! - high[at - 1]!) / (2 * across);
    const south = (high[at + cols]! - high[at - cols]!) / (2 * down);
    const facing = (LZ - LX * east - LY * south) / Math.sqrt(1 + east * east + south * south);
    light[at] = clamp(1.35 * facing - 0.22 - 0.12 * thick[at]!);
  }
  const [firstRow, lastRow] = [Math.ceil(((top + 1) * down) / h), ((top + rows - 2) * down) / h];
  const [firstCol, lastCol] = [Math.ceil(((left + 1) * across) / w), ((left + cols - 2) * across) / w]; // prettier-ignore
  for (let row = firstRow; row <= lastRow; row++) {
    const y = row * h;
    const line = Math.floor(y / down);
    const v = y / down - line;
    for (let col = firstCol; col <= lastCol; col++) {
      if (!sees(col, row)) continue;
      const x = col * w;
      const place = Math.floor(x / across);
      const u = x / across - place;
      const at = (line - top) * cols + place - left;
      let dense = even(thick, at, cols, u, v);
      if (dense < thin) continue;
      let bright = even(light, at, cols, u, v);
      const i = whose[at + (u > 0.5 ? 1 : 0) + (v > 0.5 ? cols : 0)]!;
      if (curls) {
        const { x: hx, y: hy } = heads[i]!;
        const curl = curls * (noise((x - hx) * 0.9 + i, (y - hy) * 0.9) - 0.5);
        bright = clamp(bright + curl);
        dense = clamp(dense + 0.6 * curl * (1.2 - dense));
      }
      put(col, row, x, y, dense, bright, i);
    }
  }
}

/** Which of some characters, from dense to thin, a place gets. */
export function inkOf(glyphs: string, dense: number, bright: number, thin: number): string {
  const share = clamp((1 - dense) / (1 - thin) + 0.25 * (0.5 - bright));
  return glyphs[Math.floor(share * glyphs.length * 0.999)]!;
}

/** The low sun on it, 0-1: at its most from so low on, degrees, and none from there up or once it is well down. */
const SUN = { full: 4, none: 14, down: [-4, -0.5] } as const;
export const goldenAt = (sun: number) =>
  clamp((SUN.none - sun) / (SUN.none - SUN.full)) *
  clamp(lerp(0, 1, (sun - SUN.down[0]) / (SUN.down[1] - SUN.down[0])));
