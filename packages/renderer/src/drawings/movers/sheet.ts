/**
 * The texture that holds every drawing made so far, and what goes with it. An instance (list.ts) is
 * `STRIDE` numbers.
 */
import { createTexture, type GL } from '../../gpu';
import type { ProgramInfo } from '../../program-info';
import { HIGH } from '../../shaders/tilt';
import type { Tray } from '../glide';
import type { Raised } from '../stand/board';
import { type Stamp, toLetters } from '../stamps';

/**
 * Numbers an instance: its place (2), its stamp (4, with how dim it is and its headlights behind the
 * point of the first two), its three paints and its flags, and its place on the tray (2) and what of it
 * is hidden (glide.ts); and how far it is to the middle of whom it is a hand or a foot of (gait.ts), in
 * characters (2).
 */
export const PARTS = [2, 4, 4, 3, 2] as const;

export const STRIDE = 15;

/** The stamps' texture. */
const WIDTH = 1024;
export const HEIGHT = 1024;

/** Where a drawing is on the sheet, what it is made of, and for characters of which size. */
export type Slot = Stamp & { x: number; y: number; scale: number };

/** One that stands up (drawings/stand): beside its characters, the sheet has how high each is. */
export type RaisedSlot = Slot & Raised;

export type Sheet = {
  texture: WebGLTexture;
  buffer: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  bytes: number;
  /** Those that glide in this frame, from which instance on and how many, once they are laid out. */
  tray?: Tray;
  gliding: { from: number; count: number };
  /** Which of those are printed under the map's names and which over them, and what is parked. */
  prints: Record<'under' | 'over' | 'parked', Span[]>;
  /** Every drawing made so far, and where the next one goes. */
  slots: Map<string, Slot>;
  /** And those that stand up. */
  raised: Set<RaisedSlot>;
  next: { x: number; y: number; tallest: number };
};

/** Goes with the program, and so with the context. */
export const sheets = new WeakMap<ProgramInfo, Sheet>();

export const sheetOf = (gl: GL, info: ProgramInfo): Sheet => {
  let sheet = sheets.get(info);
  if (sheet) return sheet;
  const [buffer, vao] = [gl.createBuffer(), gl.createVertexArray()];
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  PARTS.forEach((_, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribDivisor(i, 1);
  });
  const texture = createTexture(gl, gl.RG8, gl.RG, WIDTH, HEIGHT);
  sheet = {
    texture,
    buffer,
    vao,
    bytes: 0,
    gliding: { from: 0, count: 0 },
    prints: { under: [], over: [], parked: [] },
    slots: new Map(),
    raised: new Set(),
    next: { x: 0, y: 0, tallest: 0 },
  };
  sheets.set(info, sheet);
  return sheet;
};

/** Puts a drawing on the sheet, after the last one. */
export function place(gl: GL, sheet: Sheet, stamp: Stamp, scale: number): Slot {
  toLetters(stamp.cells);
  return { ...stamp, ...write(gl, sheet, stamp), scale };
}

/** Puts so many characters on the sheet, and says where. */
function write(gl: GL, { texture, next }: Sheet, { cols, rows, cells }: Stamp) {
  if (next.x + cols > WIDTH) {
    next.y += next.tallest;
    next.x = next.tallest = 0;
  }
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, next.x, next.y, cols, rows, gl.RG, gl.UNSIGNED_BYTE, cells);
  const { x, y } = next;
  next.x += cols;
  next.tallest = Math.max(next.tallest, rows);
  return { x, y };
}

/**
 * Puts one that stands up on the sheet. To its right are as many characters again, with how high each
 * is; and in the other half of the first three of those, where it stands: twice the column and the row
 * of its lowest part, and how high up that is, `raisedOf` it (shaders/drawings/agents.ts).
 */
export function placeRaised(
  gl: GL,
  sheet: Sheet,
  raised: Raised,
  flat: Stamp,
  base: number,
): RaisedSlot {
  const { cols, rows, cells, highs, from } = raised;
  const wide = cols + Math.max(cols, 3);
  const both = new Uint8Array(wide * rows * 2);
  for (let at = 0; at < cols * rows; at++) {
    const to = (Math.floor(at / cols) * wide + (at % cols)) * 2;
    both[to] = cells[at * 2]!;
    both[to + 1] = cells[at * 2 + 1]!;
    both[to + 2 * cols] = highs[at]!;
  }
  both[2 * cols + 1] = flat.cols - 2 * from[0];
  both[2 * cols + 3] = flat.rows - 2 * from[1];
  both[2 * cols + 5] = Math.min(255, Math.round(base * HIGH));
  const slot = { ...raised, ...write(gl, sheet, { cols: wide, rows, cells: both }), scale: 0 };
  sheet.raised.add(slot);
  return slot;
}

export type Span = { from: number; end: number };
