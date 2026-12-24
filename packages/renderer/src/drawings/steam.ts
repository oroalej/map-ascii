/**
 * Steam off the wet streets once the sun is out (shaders/drawings/steam.ts), over the copy of the
 * ground that whoever moves is drawn on. Its program is asked for only when there is some.
 */
import { ramp } from '../characters';
import { setChangedUniforms } from '../gpu';
import { SKY } from '../life/sky';
import { optionalProgram } from '../optional-programs';
import { steamFragment } from '../shaders/drawings/steam';
import { fullscreenVertex } from '../shaders/fullscreen';
import { cloudUniforms } from './clouds';
import { Marked, type Drawing, type DrawingFrame } from './frame';
import { wetNow, wetPlaceUniforms } from './streaks';
import { placeUniforms } from './streets';

export const STEAM = {
  /** How high the sun has to stand to warm the ground, degrees. */
  sun: [12, 32],
  /** How wet the streets are when it is thickest: less while they still stream, or are almost dry. */
  wet: [0, 0.3],
  soaked: [0.8, 1],
  /** From where on it would only be a speck or two, m a character. */
  far: [1.3, 2.2],
  /** How fast it goes, m/s: by itself, and with a wind of 1. */
  drift: 0.35,
  carried: 1.1,
  /** How far aside of where it rises it is seen, m. */
  leans: 0.9,
} as const;

/** How much steam rises from a film in the sun, 0–1. */
export function steamNow({
  sun,
  weather,
  daylight,
  focused,
  metersPerPx,
  box,
}: Pick<DrawingFrame, 'sun' | 'weather' | 'daylight' | 'focused' | 'metersPerPx' | 'box'>): number {
  if (focused || !sun || !wetNow({ weather })) return 0;
  const wet = Math.max(weather.wet ?? 0, ...(weather.bursts ?? []).map((burst) => burst.wet));
  const { wet: some, soaked, far } = STEAM;
  return (
    daylight *
    ramp(sun.altitude, STEAM.sun) *
    // The sky has to open first.
    (1 - ramp(weather.cloudCover ?? 0, [SKY.maxCover, 1])) *
    (1 - Math.min(1, 4 * weather.rain)) *
    ramp(wet, some) *
    (1 - 0.6 * ramp(wet, soaked)) *
    (1 - ramp(metersPerPx * box[0], far))
  );
}

export const drawSteam: Drawing = (gl, programs, targets, frame) => {
  const u_steam = steamNow(frame);
  if (u_steam <= 0.05 || !programs.roads || !frame.time) return;
  const info = optionalProgram(gl, programs, 'ascii-steam', fullscreenVertex, steamFragment);
  if (!info) return;
  const { dir, strength } = frame.weather.wind ?? { dir: [1, 0], strength: 0 };
  const wrap = (meters: number) => meters % SKY.wrap;
  const going = (pace: number) =>
    dir.map((way) => wrap(way * frame.time * (STEAM.drift + STEAM.carried * strength) * pace));
  const curled = going(0.6);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...placeUniforms(programs.roads, targets, frame),
      ...wetPlaceUniforms(frame),
      ...cloudUniforms(frame),
      u_steam,
      u_blown: going(1),
      // It boils up as well as it drifts.
      u_curled: [curled[0]!, wrap(curled[1]! - 0.45 * frame.time)],
      u_leans: dir.map((way) => (way * STEAM.leans) / frame.metersPerPx),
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
