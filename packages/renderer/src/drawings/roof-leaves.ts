/**
 * The leaves that lie on roofs under large trees (life/roof-leaves.ts, shaders/drawings/roof-leaves.ts),
 * over the roofs and under the crowns. As with those on the ground, their program is asked for only
 * once some tree here has shed enough.
 */
import { characterMeters, FITS, isFar } from '../characters';
import { setChangedUniforms } from '../gpu';
import { driftSeason } from '../life/drifts';
import { optionalProgram } from '../optional-programs';
import { roofLeavesFragment, roofLeavesVertex } from '../shaders/drawings/roof-leaves';
import { treeStands } from '../trees';
import { driftsLie, leafWakes } from './drifts';
import { drawingUniforms, type Drawing } from './frame';
import { airOf, looksOf } from './roofs';
import { tiltUniforms } from './tilt';

export const drawRoofLeaves: Drawing = (gl, programs, targets, frame) => {
  const { crowned, view, layers, slots, weather, theme } = frame;
  if (crowned || isFar(view.camera) || characterMeters(view.camera) > FITS.standing) return;
  if (!driftsLie(frame) || !layers.tiles.some(({ mesh }) => mesh.trees)) return;
  const info = optionalProgram(gl, programs, 'ascii-roof-leaves', roofLeavesVertex, roofLeavesFragment); // prettier-ignore
  if (!info) return;
  const stands = treeStands(gl, programs, info, targets, frame);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...stands.uniforms,
      ...tiltUniforms(targets, frame),
      ...leafWakes(frame),
      u_subAttr: targets.subBase.attrTex,
      u_look: looksOf(theme.map.tables.colors),
      u_slots: slots,
      u_lay: weather.lay,
      u_season: driftSeason(weather.year!),
      u_air: airOf(frame.daylight),
      u_wet: weather.wet ?? 0,
    },
    programs.fullUniforms,
  );
  stands.mapped();
};
