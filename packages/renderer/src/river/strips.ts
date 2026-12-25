/**
 * Strips of running water, laid out for the shaders anew in every frame: each a band along a way, two
 * points to a step, or the four corners of one behind something that stands in the water.
 */
import type { DrawingFrame } from '../drawings/frame';
import { setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { ProgramInfo } from '../program-info';

/**
 * What a point has: where it is, in characters; how far down the way it is, how far to the right of its
 * middle, and two numbers more; which way the water goes, a step of one meter east and south, and two more.
 */
export const STRIP = [2, 4, 4] as const;
const STRIDE = 10;

export type Records = { vao: WebGLVertexArrayObject; buffer: WebGLBuffer };
/** A buffer of points that have so many numbers each; `each`: one for every copy that is drawn. */
export function records(gl: GL, sizes: readonly number[], each: boolean): Records {
  const vao = gl.createVertexArray(),
    buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const stride = sizes.reduce((sum, size) => sum + size, 0) * 4;
  let at = 0;
  sizes.forEach((size, i) => {
    gl.enableVertexAttribArray(i);
    if (each) gl.vertexAttribDivisor(i, 1);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, at);
    at += size * 4;
  });
  return { vao, buffer };
}

/** Where a place on the ground is, in characters from the first one of the screen. */
export const slotOf = (
  { placement, view, grid, offset, box }: DrawingFrame,
  lng: number,
  lat: number,
) => {
  const [col, row] = placement.toCell(lng, lat);
  return [
    (col * view.cellDev.w - grid.shiftX + offset[0]!) / box[0],
    (row * view.cellDev.h - grid.shiftY + offset[1]!) / box[1],
  ] as const;
};

/** Goes with the program, and so with the context. */
const buffers = new WeakMap<ProgramInfo, Records>();

export class Strips {
  /** Where each strip begins in the list, and how many points it has. */
  readonly all: [first: number, points: number][] = [];
  private list = new Float32Array(1024);
  private count = 0;
  private from = 0;

  clear() {
    this.count = this.from = this.all.length = 0;
  }
  /** Room for so many points more. */
  room(points: number) {
    const most = this.count + points * STRIDE;
    if (most <= this.list.length) return;
    const longer = new Float32Array(Math.max(this.list.length * 2, most));
    longer.set(this.list);
    this.list = longer;
  }
  /** Its numbers as `STRIP` has them. */
  point(
    x: number,
    y: number,
    along: number,
    off: number,
    a: number,
    b: number,
    east: number,
    south: number,
    c: number,
    d: number,
  ) {
    // prettier-ignore
    const { list } = this;
    let at = this.count;
    list[at++] = x;
    list[at++] = y;
    list[at++] = along;
    list[at++] = off;
    list[at++] = a;
    list[at++] = b;
    list[at++] = east;
    list[at++] = south;
    list[at++] = c;
    list[at++] = d;
    this.count = at;
  }
  /** The strip ends here; one with no more than two points is none. */
  end() {
    const points = (this.count - this.from) / STRIDE;
    if (points > 2) this.all.push([this.from / STRIDE, points]);
    else this.count = this.from;
    this.from = this.count;
  }

  /** Draws them all into the bound characters. */
  draw(gl: GL, programs: Programs, info: ProgramInfo, uniforms: Record<string, unknown>) {
    let held = buffers.get(info);
    if (!held) buffers.set(info, (held = records(gl, STRIP, false)));
    gl.bindVertexArray(held.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, held.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.list.subarray(0, this.count), gl.DYNAMIC_DRAW);
    gl.useProgram(info.program);
    setChangedUniforms(info, uniforms, programs.fullUniforms);
    for (const [first, points] of this.all) gl.drawArrays(gl.TRIANGLE_STRIP, first, points);
  }
}
