/**
 * Steam off the wet streets once the sun is out (life/steam.ts, shaders/drawings/steam.ts), over the
 * copy of the ground that whoever moves is drawn on. Its program is asked for only when there is some.
 */
import { setChangedUniforms } from '../gpu';
import { GUST } from '../life/gusts';
import { SKY } from '../life/sky';
import { STEAM, steamNow } from '../life/steam';
import { optionalProgram } from '../optional-programs';
import { steamFragment } from '../shaders/drawings/steam';
import { fullscreenVertex } from '../shaders/fullscreen';
import { cloudUniforms } from './clouds';
import { Marked, type Drawing } from './frame';
import { wetNow, wetPlaceUniforms } from './streaks';
import { placeUniforms } from './streets';

export const drawSteam: Drawing = (gl, programs, targets, frame) => {
  const { weather, sun, time, metersPerPx } = frame;
  // It would stand still, as smoke never does, where nothing moves.
  if (!sun || !time || frame.focused || !programs.roads || !wetNow(frame)) return;
  const u_steam = steamNow({
    altitude: sun.altitude,
    daylight: frame.daylight,
    cloudCover: weather.cloudCover ?? 0,
    rain: weather.rain,
    size: metersPerPx * frame.box[0],
  });
  if (u_steam <= 0.05) return;
  const info = optionalProgram(gl, programs, 'ascii-steam', fullscreenVertex, steamFragment);
  if (!info) return;
  const wrap = (meters: number) => meters % SKY.wrap;
  // As far as the wind has carried the gusts, which adds up as it veers, and up by itself.
  const carried = (weather.gustOffset ?? [0, 0]).map((m) => (m * STEAM.carried) / GUST.speed);
  const gone = (share: number, up: number) => [
    wrap(carried[0]! * share),
    wrap(carried[1]! * share - up * time),
  ];
  const dir = weather.wind?.dir ?? [1, 0];
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...placeUniforms(programs.roads, targets, frame),
      ...wetPlaceUniforms(frame, programs.roads),
      ...cloudUniforms(frame),
      u_ground: frame.groundPicks,
      u_steam,
      u_blown: gone(1, STEAM.drift),
      u_curled: gone(STEAM.curls, STEAM.boils),
      u_leans: dir.map((way) => (way * STEAM.leans) / metersPerPx),
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, Marked.trees | Marked.stands);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
};
