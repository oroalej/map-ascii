/**
 * The light of a house on fire on all that stands still round it (shaders/drawings/firelight.ts). How
 * bright the ground is there comes from the light texture (fire/light.ts); most drawings go by that
 * alone, and have colors of their own, so this makes them as orange as the fire.
 */
import { setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { firelightFragment } from '../shaders/drawings/firelight';
import { fullscreenVertex } from '../shaders/fullscreen';
import { lampGlow } from '../trees';
import { drawingUniforms, type Drawing } from './frame';
import { tiltUniforms } from './tilt';

const link = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-firelight', fullscreenVertex, firelightFragment);

/** Changes the picks by their color alone, as a blackout does (blackout.ts). */
export const drawFirelight: Drawing = (gl, programs, targets, frame) => {
  const { fire, view, grid, placement, metersPerPx } = frame;
  if (!fire || frame.focused) return;
  const info = link(gl, programs);
  const strength = fire.strength * lampGlow(frame.lighting);
  if (!info || !strength) return;
  const [col, row] = placement.toCell(...fire.at);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...tiltUniforms(targets, frame),
      u_fire: [
        col * view.cellDev.w - grid.shiftX,
        row * view.cellDev.h - grid.shiftY,
        fire.reach / metersPerPx,
        strength,
      ],
    },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  // Twice what is there times what it is given: so it can be brighter than it was, too.
  gl.blendFuncSeparate(gl.DST_COLOR, gl.SRC_COLOR, gl.ZERO, gl.ONE);
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
};
