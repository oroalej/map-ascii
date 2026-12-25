/** Lightning thrown back by water, wet roofs and flooded streets (shaders/drawings/sheen.ts), while it is there. */
import { setChangedUniforms } from '../gpu';
import { showerUniforms } from '../life/cloudburst';
import { floodUniforms } from '../life/flood';
import { optionalProgram } from '../optional-programs';
import { sheenFragment } from '../shaders/drawings/sheen';
import { fullscreenVertex } from '../shaders/fullscreen';
import { drawingUniforms, Marked, type Drawing } from './frame';
import { looksOf } from './roofs';
import { made } from './streets';
import { tiltUniforms } from './tilt';

export const drawSheen: Drawing = (gl, programs, targets, frame) => {
  const { weather, focused, theme, lighting } = frame;
  const { flash } = weather;
  if (focused || flash === undefined) return;
  // It is asked for as the storm begins, to be there by its first strike.
  const info = optionalProgram(gl, programs, 'ascii-sheen', fullscreenVertex, sheenFragment);
  if (!info || flash <= 0) return;
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...tiltUniforms(targets, frame),
      ...floodUniforms(weather.flood),
      ...showerUniforms(frame),
      u_meterOrigin: lighting.u_meterOrigin,
      u_meterStep: lighting.u_meterStep,
      u_wet: weather.wet ?? 0,
      u_look: looksOf(theme.map.tables.colors),
      u_made: made,
      u_flash: flash,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  // Leaves are over all of it, and every character stays what it is.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, Marked.trees);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  // Not in its last glimmer, or the water would have its own characters back only once it is dark.
  if (flash > 0.15) {
    setChangedUniforms(info, { u_waves: true }, programs.fullUniforms);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  setChangedUniforms(info, { u_waves: false }, programs.fullUniforms);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.BLEND);
  gl.disable(gl.STENCIL_TEST);
};
