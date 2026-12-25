/**
 * The night's lights in the wet ground (shaders/drawings/streaks.ts), over the copy of the ground
 * that whoever moves is drawn on (ascii.ts): they move with the traffic in every frame, and the
 * ground is drawn anew only a few times a second. Their program is asked for only once it is wet and
 * dark.
 */
import { ramp } from '../characters';
import { setChangedUniforms } from '../gpu';
import type { Programs } from '../gpu-context';
import type { ProgramInfo } from '../program-info';
import { showerUniforms } from '../life/cloudburst';
import { floodUniforms } from '../life/flood';
import { Streaks, STREAK, STREAK_PARTS, STREAK_STRIDE, type StreakView } from '../life/streaks';
import { optionalProgram } from '../optional-programs';
import { streakFragment, streakVertex } from '../shaders/drawings/streaks';
import { OFF_GROUND, type Drawing, type DrawingFrame } from './frame';
import { shelterUniforms } from './shelter';
import { placeUniforms } from './streets';

type Held = {
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  streaks: Streaks;
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Held>();

/** What `wetPlaceGlsl` asks for. */
export const wetPlaceUniforms = (programs: Programs, frame: DrawingFrame) => ({
  u_meterOrigin: frame.lighting.u_meterOrigin,
  u_meterStep: frame.lighting.u_meterStep,
  u_rain: frame.weather.rain,
  u_wet: frame.weather.wet ?? 0,
  ...floodUniforms(frame.weather.flood),
  ...showerUniforms(frame),
  ...shelterUniforms(programs, frame, programs.roads!.texture),
});
/** Whether any of the ground is wet, by the rain, a visitor's little cloud or the last of a flood. */
export const wetNow = ({ weather }: Pick<DrawingFrame, 'weather'>) =>
  (weather.wet ?? 0) > 0 ||
  (weather.flood?.level ?? 0) > 0 ||
  !!weather.bursts?.some(({ wet }) => wet > 0);

export const drawStreaks: Drawing = (gl, programs, targets, frame) => {
  const { view, grid, placement, box, slots, metersPerPx, focused } = frame;
  const size = metersPerPx * box[0];
  const most = 1 - ramp(size, STREAK.far);
  if (focused || most <= 0 || !wetNow(frame) || !programs.roads) return;
  const place = placeUniforms(programs.roads, targets, frame);
  if (place.u_lamps <= 0.02) return;
  const info = optionalProgram(gl, programs, 'ascii-streaks', streakVertex, streakFragment);
  if (!info) return;
  const { cellDev, width, height } = view;
  const seen: StreakView = {
    toPx: (lng, lat) => {
      const [col, row] = placement.toCell(lng, lat);
      return [col * cellDev.w - grid.shiftX, row * cellDev.h - grid.shiftY];
    },
    width,
    height,
    metersPerPx,
    size,
  };
  let own = held.get(info);
  if (!own) {
    const [vao, buffer] = [gl.createVertexArray(), gl.createBuffer()];
    own = { vao, buffer, streaks: new Streaks(seen) };
    gl.bindVertexArray(own.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, own.buffer);
    STREAK_PARTS.forEach((parts, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, parts, gl.FLOAT, false, STREAK_STRIDE * 4, i * 16);
    });
    held.set(info, own);
  }
  const { streaks } = own;
  streaks
    .look(seen)
    .fixtures(frame.fixtures, frame.clock, frame.unpowered)
    .screens(frame.screens ?? [])
    .agents(frame.agents);
  if (!streaks.count) return;
  gl.bindVertexArray(own.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, own.buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    streaks.list.subarray(0, streaks.count * STREAK_STRIDE),
    gl.DYNAMIC_DRAW,
  );
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...place,
      ...wetPlaceUniforms(programs, frame),
      u_ground: frame.groundPicks,
      u_slots: slots,
      u_most: most,
      u_time: frame.time,
    },
    programs.fullUniforms,
  );
  // Crowns are over them, and what stands in the street.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, OFF_GROUND);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.clearBufferfv(gl.DEPTH, 0, [1]);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, streaks.count);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.STENCIL_TEST);
};
