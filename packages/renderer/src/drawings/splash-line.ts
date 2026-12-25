/**
 * The bright line of splashes that runs over the roofs with the edge of a hard rain (life/splashes.ts,
 * shaders/drawings/splash-line.ts), over the copy of the ground that whoever moves is drawn on. Its
 * program is asked for only when such a rain comes.
 */
import { setChangedUniforms } from '../gpu';
import { frontUniforms } from '../life/rain-front';
import { optionalProgram } from '../optional-programs';
import { splashLineFragment } from '../shaders/drawings/splash-line';
import { fullscreenVertex } from '../shaders/fullscreen';
import { drawingUniforms, Marked, type Drawing } from './frame';
import { nightAt } from './night';
import { looksOf } from './roofs';
import { tiltUniforms } from './tilt';

export const drawSplashLine: Drawing = (gl, programs, targets, frame) => {
  const { front } = frame.weather;
  // It takes a few frames to link, while the edge is still outside of the view.
  if (!front || frame.focused) return;
  const info = optionalProgram(
    gl,
    programs,
    'ascii-splashes',
    fullscreenVertex,
    splashLineFragment,
  );
  if (!info) return;
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...tiltUniforms(targets, frame),
      ...frontUniforms(frame),
      u_look: looksOf(frame.theme.map.tables.colors),
      u_night: nightAt(frame.daylight),
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  // Trees and lamps stand over the roofs.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, Marked.trees);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
};
