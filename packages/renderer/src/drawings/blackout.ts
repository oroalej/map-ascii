/**
 * The dark of a power cut, over all that stands still (shaders/drawings/blackout.ts): whoever
 * moves, and what they light, is drawn after it, and so is what stands still among them (agents.ts),
 * which is given the same.
 */
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { blackoutFragment } from '../shaders/drawings/blackout';
import { fullscreenVertex } from '../shaders/fullscreen';
import { drawingUniforms, type Drawing, type DrawingFrame } from './frame';
import { nightAt } from './night';
import { tiltUniforms } from './tilt';

const link = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-blackout', fullscreenVertex, blackoutFragment);

/** How much of the dark a block that somebody clicked has by day, where no lamp is there to go out. */
const VEIL = 0.95;

/** What `leftGlsl` asks for. What the legend's focus holds has to stay plain to see. */
export const blackoutUniforms = (targets: CellTargets, frame: DrawingFrame) => ({
  u_light: targets.lightTex,
  u_night:
    frame.blackout && !frame.focused
      ? Math.max(nightAt(frame.daylight), frame.veiled ? VEIL : 0)
      : 0,
});

/** Dims the picks by their color alone: their alpha says which character each is. */
export const drawBlackout: Drawing = (gl, programs, targets, frame) => {
  if (frame.blackout === undefined) return;
  // It is asked for ahead, to be there with the first line that comes down, or the first click.
  const info = link(gl, programs);
  if (!info || !frame.blackout || frame.focused) return;
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...tiltUniforms(targets, frame),
      ...blackoutUniforms(targets, frame),
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE);
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
};
