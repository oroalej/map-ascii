/**
 * The dawn's fog (shaders/drawings/fog.ts): over the fields and all that grows low there, over the
 * streets and their paint, and under roofs, trees, names and whoever moves. Its program is asked for
 * only on a morning that has some.
 */
import { characterMeters, isFar } from '../characters';
import { setChangedUniforms } from '../gpu';
import { fogLight } from '../life/fog-light';
import { fogFrom, mistUniforms } from '../life/mist';
import { STREET_BANKS, streetLow } from '../life/street-fog';
import { optionalProgram } from '../optional-programs';
import { fogFragment } from '../shaders/drawings/fog';
import { fullscreenVertex } from '../shaders/fullscreen';
import { copyPicks, type Drawing } from './frame';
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
  // The lines on the streets stay, so it has to know what is under it.
  if (!far) copyPicks(gl, frame);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...lighting,
      ...placeUniforms(strips, targets, frame),
      ...mistUniforms(
        { mist, mistOffset: weather.fogOffset, mistTrail: weather.mistTrail },
        daylight,
        fogLight(frame),
      ),
      u_fixtures: targets.fixtureTex,
      u_decked: !!frame.decked,
      u_light: targets.lightTex,
      u_time: frame.time,
      u_picks: frame.picks,
      u_afar: far,
      u_share: lay.share,
      u_streetShare: STREET_BANKS.share,
      u_streetLow: streetLow(mist),
      u_reach: reach / frame.metersPerPx,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};
