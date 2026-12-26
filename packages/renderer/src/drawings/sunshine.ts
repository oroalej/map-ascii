/**
 * The sun on open ground (shaders/drawings/sunshine.ts), over the ground's characters and under the fog,
 * the roofs and all that stands. It is what tells noon from night: roofs have their own light and lamps
 * make the night bright, so without it a town looks much the same at any hour. Its program is asked for
 * only while the sun is up and shines.
 */
import { isFar } from '../characters';
import { setChangedUniforms } from '../gpu';
import { optionalProgram } from '../optional-programs';
import { sunshineFragment } from '../shaders/drawings/sunshine';
import { fullscreenVertex } from '../shaders/fullscreen';
import { copyPicks, type Drawing } from './frame';
import { sunshine } from './shade';
import { placeUniforms } from './streets';

export const drawSunshine: Drawing = (gl, programs, targets, frame) => {
  const u_sunny = sunshine(frame);
  if (u_sunny <= 0) return;
  const u_afar = isFar(frame.view.camera);
  // From afar nothing reads the streets' strips, and there may be none yet: any texture will do.
  const strips = u_afar ? { texture: targets.glyphTex } : programs.roads;
  if (!strips) return;
  const info = optionalProgram(gl, programs, 'ascii-sunshine', fullscreenVertex, sunshineFragment);
  if (!info) return;
  copyPicks(gl, frame);
  gl.useProgram(info.program);
  const casts = (frame.shadows ?? 0) > 0 ? programs.shadows : undefined;
  setChangedUniforms(
    info,
    {
      ...placeUniforms(strips, targets, frame),
      u_picks: frame.picks,
      u_casts: casts?.texture ?? targets.glyphTex,
      u_shades: !!casts,
      u_shade: targets.shadeTex,
      u_afar,
      u_sunny,
      u_meterOrigin: frame.lighting.u_meterOrigin,
      u_meterStep: frame.lighting.u_meterStep,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};
