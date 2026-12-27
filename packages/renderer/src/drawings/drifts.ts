/**
 * The leaves that lie on the ground in the dry months and drift along the curbs (life/drifts.ts,
 * shaders/drawings/drifts.ts): over the streets and what grows low, under all else. Their program is
 * asked for only once such leaves lie under some tree here.
 */
import { isFar } from '../characters';
import { setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { DRIFTS, driftSeason, driftUnder } from '../life/drifts';
import { optionalProgram } from '../optional-programs';
import { driftFragment, driftVertex } from '../shaders/drawings/drifts';
import { treeNow } from '../species';
import { treeStands } from '../trees';
import { windUniforms, type Drawing, type DrawingFrame } from './frame';
import { placeUniforms } from './streets';

/** Whether any of the city's trees have shed enough by now, those that are the first to. */
export const driftsLie = ({
  weather: { year, lay },
  species,
}: Pick<DrawingFrame, 'weather' | 'species'>): boolean => {
  if (!year || !lay) return false;
  const season = driftSeason(year);
  return species.kinds.some(
    ({ fluff }, kind) => driftUnder(season, treeNow(year, kind, 0).leaves, fluff) > DRIFTS.least,
  );
};

/** Where vehicles have just been through them, canvas px, how long ago, s, and how far to each side, m. */
export function leafWakes({ weather: { leafWakes: from = [] }, view, grid, time }: DrawingFrame) {
  const { w, h } = view.cellDev;
  const last = time > 0 ? from.slice(-DRIFTS.wakes) : [];
  return {
    u_wakeCount: last.length,
    u_wakes: Array.from({ length: DRIFTS.wakes }, (_, i) => {
      const [col, row, age, reach] = last[i] ?? [0, 0, 0, 0];
      return [col * w - grid.shiftX, row * h - grid.shiftY, age, reach];
    }).flat(),
  };
}

export const linkDrifts = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ink-drifts', driftVertex, driftFragment);

export const drawDrifts: Drawing = (gl, programs, targets, frame) => {
  const { crowned, view, layers, slots, weather, ground, framebuffer } = frame;
  if (crowned || isFar(view.camera) || !programs.roads || !driftsLie(frame)) return;
  if (!layers.tiles.some(({ mesh }) => mesh.trees)) return;
  const info = linkDrifts(gl, programs);
  if (!info) return;
  // What the ground has so far is read from the characters of whoever moves, which start as a copy
  // of it anyway (ascii.ts).
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
  gl.blitFramebuffer(0, 0, ...slots, 0, 0, ...slots, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, ground);
  const stands = treeStands(gl, programs, info, targets, frame);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...placeUniforms(programs.roads, targets, frame),
      ...stands.uniforms,
      ...windUniforms(frame),
      ...leafWakes(frame),
      u_slots: slots,
      u_picks: frame.picks,
      u_lay: weather.lay,
      u_season: driftSeason(weather.year!),
      u_wet: weather.wet ?? 0,
    },
    programs.fullUniforms,
  );
  stands.mapped();
};
