/**
 * The dawn's fog in low places (shaders/drawings/fog.ts): over the fields and all that grows low
 * there, and under roofs, trees, names and whoever moves. Its program is asked for only on a morning
 * that has some, and once there was low ground on screen (index.ts `lowSeen`).
 */
import { characterMeters, isFar } from '../characters';
import { setChangedUniforms } from '../gpu';
import { fogFrom, mistUniforms } from '../life/mist';
import { optionalProgram } from '../optional-programs';
import { fogFragment } from '../shaders/drawings/fog';
import { fullscreenVertex } from '../shaders/fullscreen';
import type { Drawing } from './frame';
import { placeUniforms } from './streets';

export const drawFog: Drawing = (gl, programs, targets, frame) => {
  const { view, weather, lighting, daylight, focused } = frame;
  const { lay, left, reach } = fogFrom(characterMeters(view.camera));
  const mist = (weather.fog ?? 0) * left;
  const far = isFar(view.camera);
  // From afar nothing reads the streets' strips, and there may be none yet: any texture will do.
  const strips = far ? { texture: targets.glyphTex } : programs.roads;
  // In the legend's focus a field would light up as fog.
  if (mist <= 0 || focused || !strips) return;
  const info = optionalProgram(gl, programs, 'ascii-fog', fullscreenVertex, fogFragment);
  if (!info) return;
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...placeUniforms(strips, targets, frame),
      ...mistUniforms(
        { mist, mistOffset: weather.fogOffset, mistTrail: weather.mistTrail },
        daylight,
      ),
      u_fixtures: targets.fixtureTex,
      u_staged: !!frame.staged,
      u_meterOrigin: lighting.u_meterOrigin,
      u_meterStep: lighting.u_meterStep,
      u_afar: far,
      u_share: lay.share,
      u_reach: reach / frame.metersPerPx,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};
