/**
 * The view while the visitor is someone (SPEC.md §3 "Playing"): the map turns so that the way they
 * head is up. Every pass goes on drawing it north-up, on a square board that the canvas fits in
 * whichever way it is turned, so a turn draws none of that again: only the last prints turn
 * (shaders/turned.ts). Loads with session.ts, on the first `play()`.
 */
import { drawLetters } from '../ascii';
import { turnBy } from '../camera';
import type { PickGrid, TurnedDrawing } from '../drawings/frame';
import { ease, type Spring } from '../follow';
import type { WindDir } from '../glyphs/select';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs, ThemeResources } from '../gpu-context';
import type { LabelLayout } from '../label-layout';
import { rainGlyphIndex } from '../life/wind';
import { optionalProgram, type LinkQueue } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { LETTERS } from '../shaders/ascii';
import { fullscreenVertex } from '../shaders/fullscreen';
import {
  FINE,
  turnedFragment,
  turnedGlideFragment,
  turnedGlideVertex,
  turnedNamesFragment,
  turnedNamesVertex,
} from '../shaders/turned';
import { rainGlyphs } from '../theme';
import { NAME_STRIDE, TurnedNames } from './turned-names';

export const TURN = {
  /** How far behind the visitor the map turns, seconds: as they turn, they are seen to. */
  smoothS: 0.2,
  /** The same once they are nobody again, and north goes back up. */
  homeS: 0.35,
  /** Nearer than this, radians, and slower, radians a second, it rests. */
  rest: 1e-4,
} as const;

const FULL = 2 * Math.PI;
/** The same turn, the shorter way round. */
const shorter = (angle: number) => angle - Math.round(angle / FULL) * FULL;

/** Its programs, and what the drawings are given of it. */
export type TurnedLinks = TurnedDrawing & { print: ProgramInfo; names: ProgramInfo };

/** A frame to print, besides what the print of asciiPass is given. */
export type TurnedFrame = {
  /** The canvas, device px, and what of the board is in its middle. */
  canvas: readonly [number, number];
  center: readonly [number, number];
  font: string;
  /** Where the wind blows the rain. */
  slant: WindDir;
  label: ThemeResources['label'];
  /** How far into the names' grid the board begins, device px. */
  labelShift: readonly [number, number];
  names: Iterable<LabelLayout>;
  now: number;
  /** Prints whoever glides, with what the print is given, once their drawings have loaded. */
  printMoving?: ((given: Record<string, unknown>) => void) | undefined;
};

/**
 * What a drawing covers of the ground's characters once it is turned round `own`'s middle: each that
 * has its own middle in one of the drawing's has that one's part.
 */
export const lay: TurnedDrawing['lay'] = (stamp, col, row, { box, offset, own }) => {
  const [w, h] = box;
  const [cos, sin] = own;
  const [midX, midY] = [own[2] + offset[0]!, own[3] + offset[1]!];
  const { cols, rows, cells } = stamp;
  // Its middle and how far it reaches, px from the first of the ground's characters.
  const [dx, dy] = [(col + cols / 2) * w - midX, (row + rows / 2) * h - midY];
  const [x, y] = [midX + dx * cos - dy * sin, midY + dx * sin + dy * cos];
  const [wide, tall] = [(cols * w) / 2, (rows * h) / 2];
  const [reachX, reachY] = [
    Math.abs(cos) * wide + Math.abs(sin) * tall,
    Math.abs(sin) * wide + Math.abs(cos) * tall,
  ];
  const [left, top] = [Math.floor((x - reachX) / w), Math.floor((y - reachY) / h)];
  const lies = {
    cols: Math.ceil((x + reachX) / w) - left,
    rows: Math.ceil((y + reachY) / h) - top,
  };
  const laid = new Uint8Array(lies.cols * lies.rows * 2);
  for (let r = 0; r < lies.rows; r++)
    for (let c = 0; c < lies.cols; c++) {
      const [atX, atY] = [(left + c + 0.5) * w - midX, (top + r + 0.5) * h - midY];
      const from = Math.floor((midX + atX * cos + atY * sin) / w - col),
        down = Math.floor((midY + atY * cos - atX * sin) / h - row);
      if (from < 0 || down < 0 || from >= cols || down >= rows) continue;
      const at = (down * cols + from) * 2;
      laid.set(cells.subarray(at, at + 2), (r * lies.cols + c) * 2);
    }
  const under = (hidden: Uint8Array) =>
    Uint8Array.from(hidden, (_, i) => {
      if (i >= cols * rows) return 0;
      const [atX, atY] = [
        (col + (i % cols) + 0.5) * w - midX,
        (row + Math.floor(i / cols) + 0.5) * h - midY,
      ];
      const c = Math.floor((midX + atX * cos - atY * sin) / w) - left,
        r = Math.floor((midY + atX * sin + atY * cos) / h) - top;
      return hidden[r * lies.cols + c]!;
    });
  return { stamp: { ...lies, cells: laid }, col: left, row: top, under };
};

export class TurnedView {
  /** The way that is up on the canvas, radians clockwise from north, however often it went round. */
  bearing = 0;
  readonly names = new TurnedNames();
  private readonly spring: Spring = { at: 0, v: 0 };
  private to = 0;
  private letters: { key: string; texture: WebGLTexture } | undefined;
  private quads: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer } | undefined;

  constructor(private readonly gl: GL) {}

  /** Its programs, once they have linked; until then the map can't be turned. */
  links(programs: LinkQueue): TurnedLinks | undefined {
    const { gl } = this;
    const print = optionalProgram(gl, programs, 'turned', fullscreenVertex, turnedFragment);
    const glide = optionalProgram(gl, programs, 'turnedGlide', turnedGlideVertex, turnedGlideFragment); // prettier-ignore
    const names = optionalProgram(gl, programs, 'turnedNames', turnedNamesVertex, turnedNamesFragment); // prettier-ignore
    return print && glide && names && { print, glide, names, lay };
  }

  /** How wide and high the board is for a canvas, device px. */
  board(width: number, height: number): number {
    return Math.ceil(Math.hypot(width, height)) + 2;
  }

  /**
   * Turns on after `dt` seconds, to have `heading` up, or rests where it is without one. Whether the
   * map has turned.
   */
  turn(heading: number | undefined, dt: number, smoothS: number = TURN.smoothS): boolean {
    const { spring } = this;
    if (heading === undefined) {
      spring.v = 0;
      this.to = spring.at;
      return false;
    }
    const from = this.to;
    this.to = from + shorter(heading - from);
    ease(spring, from, this.to, dt, smoothS);
    if (Math.abs(spring.at - this.to) < TURN.rest && Math.abs(spring.v) < TURN.rest)
      Object.assign(spring, { at: this.to, v: 0 });
    const turned = spring.at !== this.bearing;
    this.bearing = spring.at;
    return turned;
  }

  /** Turns back to north; whether it is there. */
  home(dt: number): boolean {
    this.turn(0, dt, TURN.homeS);
    return Math.abs(shorter(this.bearing)) < TURN.rest && !this.spring.v;
  }

  /** The canvas: the map as asciiPass picked it (`at`, `given`), whoever glides, and the names. */
  print(
    programs: Programs,
    links: TurnedLinks,
    at: PickGrid,
    given: Record<string, unknown>,
    frame: TurnedFrame,
  ) {
    const { gl, bearing } = this;
    const { canvas, center, label, slant } = frame;
    const wind = turnBy(slant, -bearing);
    const turned = {
      ...given,
      u_letters: this.fineLetters(at.box, frame.font),
      u_canvas: canvas,
      u_center: center,
      u_turn: [Math.cos(bearing), Math.sin(bearing)],
      u_rainSlant: wind[0],
      u_rainGlyph: LETTERS.indexOf(rainGlyphs[rainGlyphIndex(wind)]!),
    };
    gl.viewport(0, 0, canvas[0], canvas[1]);
    gl.useProgram(links.print.program);
    setChangedUniforms(links.print, turned, programs.fullUniforms);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    frame.printMoving?.(turned);

    const view = { cell: label.cellDev, canvas };
    const { names } = this;
    names.place(frame.names, {
      ...view,
      shift: frame.labelShift,
      center,
      bearing,
      now: frame.now,
    });
    const vertices = names.vertices(view, (char) => label.atlas.index(char));
    if (!vertices.length) return;
    this.quads ??= this.createQuads();
    gl.bindVertexArray(this.quads.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quads.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
    gl.useProgram(links.names.program);
    setChangedUniforms(links.names, turned, programs.fullUniforms);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / NAME_STRIDE);
    gl.disable(gl.BLEND);
  }

  private createQuads() {
    const { gl } = this;
    const quads = { vao: gl.createVertexArray(), buffer: gl.createBuffer() };
    gl.bindVertexArray(quads.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quads.buffer);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, NAME_STRIDE * 4, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, NAME_STRIDE * 4, 16);
    return quads;
  }

  /** The letters, larger than they are printed. */
  private fineLetters([w, h]: readonly [number, number], font: string): WebGLTexture {
    const { gl } = this;
    const key = `${w}/${h}/${font}`;
    if (this.letters?.key === key) return this.letters.texture;
    if (this.letters) gl.deleteTexture(this.letters.texture);
    const { width, height, ink } = drawLetters([w * FINE, h * FINE], font);
    gl.activeTexture(gl.TEXTURE0);
    const texture = createTexture(gl, gl.R8, gl.RED, width, height, ink);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.letters = { key, texture };
    return texture;
  }

  release() {
    const { gl, letters, quads } = this;
    if (letters) gl.deleteTexture(letters.texture);
    if (quads) {
      gl.deleteVertexArray(quads.vao);
      gl.deleteBuffer(quads.buffer);
    }
    this.letters = this.quads = undefined;
  }
}
