/**
 * Rain and flood water on the walls that are seen because buildings lean
 * (shaders/drawings/wall-weather.ts), right over the roofs and their walls. A program of its own, since
 * the walls' has no room for it, and asked for only once a tilted map gets wet.
 */
import { isFar } from '../characters';
import { setChangedUniforms } from '../gpu';
import { showerUniforms } from '../life/cloudburst';
import { floodUniforms } from '../life/flood';
import { optionalProgram } from '../optional-programs';
import {
  MOST_SLAPS,
  wallWeatherFragment,
  wallWeatherVertex,
} from '../shaders/drawings/wall-weather';
import { lightWay } from '../sunlight';
import { copyPicks, drawingUniforms, windUniforms, type Drawing, type DrawingFrame } from './frame';
import { nightAt } from './night';
import { airOf, looksOf } from './roofs';
import { tiltUniforms } from './tilt';
import { drawEachWall } from './walls';

/** What tells of the waves that slap against walls: the strongest, where there are too many. */
export function slapUniforms({
  slapping = [],
  placement,
  view,
  grid,
}: Pick<DrawingFrame, 'slapping' | 'placement' | 'view' | 'grid'>) {
  // prettier-ignore
  const told =
    slapping.length > MOST_SLAPS
      ? [...slapping].sort((a, b) => b.force - a.force).slice(0, MOST_SLAPS)
      : slapping;
  const u_slaps = Array<number>(4 * MOST_SLAPS).fill(0);
  told.forEach(({ at, age, force }, i) => {
    const [col, row] = placement.toCell(...at);
    const [x, y] = [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY];
    u_slaps.splice(4 * i, 4, x, y, age, force);
  });
  return { u_slapCount: told.length, u_slaps };
}

/** Whether there is any water on the walls, or mud that it left. */
export const wallsWet = ({
  rain,
  wet = 0,
  bursts,
  front,
  flood,
}: Pick<DrawingFrame['weather'], 'rain' | 'wet' | 'bursts' | 'front' | 'flood'>): boolean =>
  rain > 0 || wet > 0 || !!bursts?.length || !!front || !!flood;

export const drawWallWeather: Drawing = (gl, programs, targets, frame) => {
  const { shown, focused, view, weather, daylight } = frame;
  if (!shown || focused || isFar(view.camera) || !wallsWet(weather)) return;
  const info = optionalProgram(
    gl,
    programs,
    'ascii-wall-weather',
    wallWeatherVertex,
    wallWeatherFragment,
  );
  if (!info) return;
  copyPicks(gl, frame);
  gl.useProgram(info.program);
  const record = frame.crowned ? targets.sub : targets.subBase;
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...windUniforms(frame),
      ...tiltUniforms(targets, frame),
      ...floodUniforms(weather.flood),
      ...slapUniforms(frame),
      u_slots: frame.slots,
      u_was: frame.picks,
      u_subAttr: record.attrTex,
      u_look: looksOf(frame.theme.map.tables.colors),
      u_light: targets.lightTex,
      u_sun: lightWay(frame),
      u_air: airOf(daylight),
      u_night: nightAt(daylight),
      u_rain: weather.rain,
      u_wet: weather.wet ?? 0,
      ...showerUniforms(frame),
    },
    programs.fullUniforms,
  );
  drawEachWall(gl, programs, info, targets, frame);
  gl.bindVertexArray(null);
};
