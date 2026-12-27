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

/** Changes the picks by their color alone, as a blackout does (blackout.ts): once for each fire. */
export const drawFirelight: Drawing = (gl, programs, targets, frame) => {
  const { fires, view, grid, placement, metersPerPx } = frame;
  const glow = lampGlow(frame.lighting);
  if (!fires?.length || frame.focused) return;
  const info = link(gl, programs);
  if (!info || !glow) return;
  gl.useProgram(info.program);
  gl.enable(gl.BLEND);
  // Twice what is there times what it is given: so it can be brighter than it was, too.
  gl.blendFuncSeparate(gl.DST_COLOR, gl.SRC_COLOR, gl.ZERO, gl.ONE);
  gl.bindVertexArray(programs.emptyVao);
  const all = { ...drawingUniforms(targets, frame), ...tiltUniforms(targets, frame) };
  for (const { at, reach, strength } of fires) {
    const [col, row] = placement.toCell(...at);
    const [x, y] = [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY];
    const far = reach / metersPerPx;
    // Every fire is another pass over the screen.
    if (x < -far || y < -far || x > view.width + far || y > view.height + far) continue;
    const u_fire = [x, y, far, strength * glow];
    setChangedUniforms(info, { ...all, u_fire }, programs.fullUniforms);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
};
