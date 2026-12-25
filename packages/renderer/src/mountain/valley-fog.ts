/**
 * The fog that slides down a mountain's valleys on a foggy night (SPEC.md §4 "Fog down the valleys").
 * The ground cools once the sun has set, and the air on it, which is heavier then, runs off downhill as
 * water would: from the evening on its front comes down the valleys that the pipeline found
 * (relief.ts `Valley`), after midnight it reaches the plain and gathers in the low fields, and in the
 * morning it goes where the sun gets to it, so last in the mountain's shadow.
 */
import { VALLEY_STEP, type Relief } from '@atlas/shared';
import { ramp, type Meters } from '../life/sky';
import type { LngLatBounds } from '../life/procession';
import { placeOf, spanOf } from './ground';

const DAY = 24 * 60;
export const FLOW = {
  /** When it starts out from under the top, minutes past midnight, and how long the first of it takes. */
  starts: 20.5 * 60,
  thickens: 60,
  /** How fast the front comes down, m/s: such winds were measured at 1 to 4. */
  front: 1.2,
  /** How long it can be about, minutes. */
  lasts: 13.5 * 60,
  /** When it begins to gather in the plain, minutes past midnight, when that is full, and of a morning's fog how much. */
  gathers: [15, 270],
  pool: 0.9,
  /** The sun's altitudes, degrees: while it takes the fog where it shines, and while the rest goes. */
  burns: [1.5, 11],
  gone: [9, 21],
  /** Past here even the longest valley has it all along, m. */
  farthest: 25_000,
  /** What gathers in the plain lies below this, m. */
  plain: 25,
  /** With less than this there is none to see. */
  least: 0.06,
} as const;

/** What there is of it at a moment. */
export type ValleyFlow = {
  /** 0–1: as thick as the night is foggy. */
  amount: number;
  /** How far down from the top its front has come, m. */
  front: number;
  /** 0–1: how much has gathered in the plain; how far the sun has dried up what it reaches. */
  pool: number;
  burnt: number;
};
export const NO_FLOW: ValleyFlow = { amount: 0, front: 0, pool: 0, burnt: 0 };

const ease = (t: number) => t * t * (3 - 2 * t);
/** `foggy` is how foggy the night is, 0–1 (sky.ts `morningMist` at its most), `minutes` past midnight. */
export function valleyFlow(minutes: number, altitude: number, foggy: number): ValleyFlow {
  const since = (minutes - FLOW.starts + DAY) % DAY;
  const morning = minutes < DAY / 2;
  if (foggy < FLOW.least || since > FLOW.lasts || (!morning && altitude > -3)) return NO_FLOW;
  const left = 1 - ease(ramp(altitude, ...FLOW.gone));
  if (left <= 0) return NO_FLOW;
  return {
    amount: foggy * left * ease(ramp(since, 0, FLOW.thickens)),
    front: FLOW.front * 60 * since,
    pool: morning ? foggy * FLOW.pool * ease(ramp(minutes, ...FLOW.gathers)) * left : 0,
    burnt: ease(ramp(altitude, ...FLOW.burns)),
  };
}

export const FIELD = {
  /** How wide a texel of the valleys is, m. */
  cell: 45,
  /** How far past a valley's edge it is still known how far that is, m, and what stands for no valley. */
  past: 160,
  /** What the channels are in: m to a step, from -128 of them. */
  edge: 4,
  /** How far down a place is, m to a step. */
  run: 100,
  block: 16,
} as const;
const blocksIn = (texels: number) => Math.ceil(texels / FIELD.block);

/**
 * The valleys as a picture, four bytes a texel: how far inside its edge a place is (128 on it), how
 * far down from the top, and which way the air goes there, east and south (128 at none).
 */
export type ValleyField = {
  cols: number;
  rows: number;
  data: Uint8Array;
  /** Squares of `FIELD.block` texels, for `nearValleys`: 1 where any of a valley is. */
  blocks: Uint8Array;
};

export function valleyField(relief: Relief): ValleyField | undefined {
  const { valleys } = relief;
  if (!valleys?.length) return undefined;
  const [wide, high] = spanOf(relief);
  const cols = Math.ceil(wide / FIELD.cell),
    rows = Math.ceil(high / FIELD.cell);
  const [cw, ch] = [wide / cols, high / rows];
  const inside = new Float32Array(cols * rows).fill(-Infinity);
  // Of all stretches near a place the nearest counts most, so that neither changes at a bend at once.
  const sums = new Float64Array(cols * rows * 4);
  for (const { line, half, from } of valleys) {
    let [lng, lat] = [line[0]!, line[1]!];
    let a: Meters = placeOf(relief, lng * VALLEY_STEP, lat * VALLEY_STEP);
    let run = from;
    for (let i = 1; i < half.length; i++) {
      lng += line[2 * i]!;
      lat += line[2 * i + 1]!;
      const b: Meters = placeOf(relief, lng * VALLEY_STEP, lat * VALLEY_STEP);
      const [ax, ay] = a;
      const dx = b[0] - ax,
        dy = b[1] - ay;
      const long = Math.sqrt(dx * dx + dy * dy);
      if (long === 0) continue;
      const [ha, hb] = [half[i - 1]! * 10, half[i]! * 10];
      const reach = Math.max(ha, hb) + FIELD.past;
      const col0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach) / cw)),
        col1 = Math.min(cols - 1, Math.ceil((Math.max(a[0], b[0]) + reach) / cw)),
        row0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach) / ch)),
        row1 = Math.min(rows - 1, Math.ceil((Math.max(a[1], b[1]) + reach) / ch));
      for (let row = row0; row <= row1; row++)
        for (let col = col0; col <= col1; col++) {
          const px = (col + 0.5) * cw - ax,
            py = (row + 0.5) * ch - ay;
          const along = Math.max(0, Math.min(1, (px * dx + py * dy) / (long * long)));
          const ox = px - along * dx,
            oy = py - along * dy;
          const off = Math.sqrt(ox * ox + oy * oy);
          const wideHere = ha + (hb - ha) * along;
          if (off > wideHere + FIELD.past) continue;
          const at = row * cols + col;
          inside[at] = Math.max(inside[at]!, wideHere - off);
          const near = (30 + off) * (30 + off),
            weight = 1 / (near * near);
          sums[4 * at]! += weight;
          sums[4 * at + 1]! += weight * (run + along * long);
          sums[4 * at + 2]! += (weight * dx) / long;
          sums[4 * at + 3]! += (weight * dy) / long;
        }
      a = b;
      run += long;
    }
  }
  const data = new Uint8Array(cols * rows * 4);
  const across = blocksIn(cols),
    blocks = new Uint8Array(across * blocksIn(rows));
  const byte = (value: number) => Math.round(Math.max(0, Math.min(255, value)));
  for (let i = 0; i < inside.length; i++) {
    const weight = sums[4 * i]!;
    if (!weight) continue;
    blocks[Math.floor(i / cols / FIELD.block) * across + Math.floor((i % cols) / FIELD.block)] = 1;
    const [x, y] = [sums[4 * i + 2]!, sums[4 * i + 3]!];
    const long = Math.hypot(x, y) || 1;
    data[4 * i] = byte(128 + inside[i]! / FIELD.edge);
    data[4 * i + 1] = byte(sums[4 * i + 1]! / weight / FIELD.run);
    data[4 * i + 2] = byte(128 + (127 * x) / long);
    data[4 * i + 3] = byte(128 + (127 * y) / long);
  }
  return { cols, rows, data, blocks };
}

/** Whether a valley may be in a view: most of a city has none, and nothing is to be drawn there. */
export function nearValleys(
  relief: Relief,
  { cols, rows, blocks }: ValleyField,
  [west, south, east, north]: LngLatBounds,
): boolean {
  const [wide, high] = spanOf(relief);
  const [left, top] = placeOf(relief, west, north),
    [right, bottom] = placeOf(relief, east, south);
  const across = blocksIn(cols);
  const block = (at: number, span: number, texels: number) =>
    Math.floor(((at / span) * texels) / FIELD.block);
  const last = Math.min(across - 1, block(right, wide, cols)),
    lowest = Math.min(blocksIn(rows) - 1, block(bottom, high, rows));
  for (let row = Math.max(0, block(top, high, rows)); row <= lowest; row++)
    for (let col = Math.max(0, block(left, wide, cols)); col <= last; col++)
      if (blocks[row * across + col]) return true;
  return false;
}

/** Whether the fog lies over a place in a valley, but for its gaps: for who is there, and for the legend. */
export function inValleyFog(
  relief: Relief,
  { cols, rows, data }: ValleyField,
  { amount, front }: ValleyFlow,
  [lng, lat]: readonly [number, number],
): boolean {
  if (amount < FLOW.least) return false;
  const [x, y] = placeOf(relief, lng, lat),
    [wide, high] = spanOf(relief);
  if (x < 0 || y < 0 || x >= wide || y >= high) return false;
  const at = 4 * (Math.floor((y / high) * rows) * cols + Math.floor((x / wide) * cols));
  return data[at]! > 132 && data[at + 1]! * FIELD.run < front;
}
