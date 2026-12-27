/**
 * The empty lots (shaders/drawings/lots.ts) over the ground's own characters, under all else. Their
 * program is asked for once one is near, in a city whose pack says when its lots grow over, or ahead
 * of that (drawings.ts `AHEAD`).
 */
import { isFar } from '../characters';
import { setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { floodUniforms } from '../life/flood';
import { MOST_CUTS } from '../life/empty-lots';
import { strawUniforms } from '../life/year';
import { optionalProgram } from '../optional-programs';
import { roadPlace } from '../roads';
import { LOT_LOOK, lotFragment, lotVertex } from '../shaders/drawings/lots';
import { windUniforms, type Drawing } from './frame';
import { placeUniforms } from './streets';

export const linkLots = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-lots', lotVertex, lotFragment);

export const drawLots: Drawing = (gl, programs, targets, frame) => {
  const { view, grid, placement, layers, slots, weather, metersPerPx, box } = frame;
  const { lots, year } = weather;
  if (!lots || year?.overgrown === undefined || !programs.roads) return;
  if (isFar(view.camera) || metersPerPx * box[0] > LOT_LOOK.far) return;
  const near = layers.tiles.filter(({ mesh }) => mesh.roads?.lots);
  if (!near.length) return;
  const info = linkLots(gl, programs);
  if (!info) return;
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...placeUniforms(programs.roads, targets, frame),
      ...floodUniforms(weather.flood),
      ...windUniforms(frame),
      ...strawUniforms(year),
      u_vines: year.overgrown,
      u_slots: slots,
      u_day: lots.day,
      u_cuts: Array.from({ length: MOST_CUTS }, (_, i) => {
        const cut = lots.cuts[i];
        return cut ? [cut.seed, cut.done] : [-1, 0];
      }).flat(),
    },
    programs.fullUniforms,
  );
  for (const { tile, mesh } of near) {
    const { vao, count } = mesh.roads!.lots!;
    const u_place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
    setChangedUniforms(info, { u_place }, programs.fullUniforms);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }
};
