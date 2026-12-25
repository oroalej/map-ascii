/**
 * The texture that holds every drawing made so far, and what goes with it. An instance (list.ts) is
 * `STRIDE` numbers.
 */
import { createTexture, type GL } from '../../gpu';
import type { ProgramInfo } from '../../program-info';
import type { Tray } from '../glide';
import { type Stamp, toLetters } from '../stamps';

/**
 * Numbers an instance: its place (2), its stamp (4), its three paints and its flags, and its place on
 * the tray (2) and what of it is hidden (glide.ts).
 */
export const PARTS = [2, 4, 4, 3] as const;

export const STRIDE = 13;

/** The stamps' texture. */
const WIDTH = 1024;
export const HEIGHT = 1024;

/** Where a drawing is on the sheet, what it is made of, and for characters of which size. */
export type Slot = Stamp & { x: number; y: number; scale: number };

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
    next: { x: 0, y: 0, tallest: 0 },
  };
  sheets.set(info, sheet);
  return sheet;
};

/** Puts a drawing on the sheet, after the last one. */
export function place(gl: GL, { texture, next }: Sheet, stamp: Stamp, scale: number): Slot {
  const { cols, rows, cells } = stamp;
  if (next.x + cols > WIDTH) {
    next.y += next.tallest;
    next.x = next.tallest = 0;
  }
  toLetters(cells);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, next.x, next.y, cols, rows, gl.RG, gl.UNSIGNED_BYTE, cells);
  const { x, y } = next;
  next.x += cols;
  next.tallest = Math.max(next.tallest, rows);
  return { cols, rows, cells, x, y, scale };
}

export type Span = { from: number; end: number };
