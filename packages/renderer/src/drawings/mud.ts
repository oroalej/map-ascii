/**
 * The mud that lies on the pavement where dirt roads come to it, and the tracks that go on from there
 * (wildlife/mud-tracks.ts, shaders/drawings/mud.ts): over the asphalt, under all else. Their program
 * is asked for only once there is some.
 */
import { isFar } from '../characters';
import { setChangedUniforms, type GL } from '../gpu';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { mudFragment, mudVertex } from '../shaders/drawings/mud';
import { MUD_STRIDE } from '../life/mud';
import type { Drawing, DrawingFrame } from './frame';
import { placeUniforms } from './streets';

type Held = { vao: WebGLVertexArrayObject; buffer: WebGLBuffer };
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Held>();
function holds(gl: GL, info: ProgramInfo): Held {
  let known = held.get(info);
  if (known) return known;
  known = { vao: gl.createVertexArray(), buffer: gl.createBuffer() };
  gl.bindVertexArray(known.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, known.buffer);
  for (let i = 0; i < MUD_STRIDE / 4; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribDivisor(i, 1);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, MUD_STRIDE * 4, i * 16);
  }
  held.set(info, known);
  return known;
}

/** Where its meters are on the canvas: px in one, and where the first is. */
function mudPlace({ weather, placement, view, grid }: DrawingFrame) {
  const plane = weather.mud!.plane!,
    { w, h } = view.cellDev;
  const px = (meters: number) => {
    const [col, row] = placement.toCell(...plane.lngLat({ x: meters, y: meters }));
    return [col * w - grid.shiftX, row * h - grid.shiftY] as const;
  };
  const [from, to] = [px(0), px(1000)];
  return [(to[0] - from[0]) / 1000, (to[1] - from[1]) / 1000, ...from];
}

export const drawMud: Drawing = (gl, programs, targets, frame) => {
  const { view, slots, weather, ground, framebuffer } = frame;
  if (!weather.mud || isFar(view.camera) || !programs.roads) return;
  const { records, count } = weather.mud.pack();
  if (!count || !weather.mud.plane) return;
  const info = optionalProgram(gl, programs, 'ink-mud', mudVertex, mudFragment);
  if (!info) return;
  // What the street has so far is read from the characters of whoever moves, as the leaves do (drifts.ts).
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
  gl.blitFramebuffer(0, 0, ...slots, 0, 0, ...slots, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, ground);
  const { vao, buffer } = holds(gl, info);
  gl.useProgram(info.program);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, records.subarray(0, count * MUD_STRIDE), gl.DYNAMIC_DRAW);
  setChangedUniforms(
    info,
    {
      ...placeUniforms(programs.roads, targets, frame),
      u_slots: slots,
      u_picks: frame.picks,
      u_place: mudPlace(frame),
      u_wet: weather.wet ?? 0,
    },
    programs.fullUniforms,
  );
  gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, count);
};
