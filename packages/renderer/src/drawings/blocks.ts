/**
 * Houses as blocks, from where a character is a house or two (characters.ts `calmOf`;
 * shaders/drawings/blocks.ts). It goes over the roofs and what lies between them, under the streets.
 */
import { calmOf, characterMeters, ramp, tonedOf } from '../characters';
import { TILT } from '../tilt';
import { setChangedUniforms } from '../gpu';
import { blocksProgram } from './calm';
import { copyPicks, drawingUniforms, type Drawing } from './frame';
import { nightAt } from './night';
import { quarterPlace } from './quarters';
import { airOf } from './roofs';
import { sunshine } from './shade';

/** How bright the blocks are at night, by day under a gray sky, and in the sun. */
const LIGHT = { night: 0.7, day: 0.85, sun: 1.1 } as const;

export const drawBlocks: Drawing = (gl, programs, targets, frame) => {
  const { camera } = frame.view;
  const u_calm = calmOf(camera);
  const info = blocksProgram(gl, programs, camera);
  if (!info) return;
  // A house that leans isn't over its own ground, by which its tone is given.
  const upright = frame.tilt ? ramp(characterMeters(camera), TILT.fades) : 1;
  copyPicks(gl, frame);
  gl.useProgram(info.program);
  const { night, day, sun } = LIGHT;
  const light = night + (day - night) * frame.daylight + (sun - day) * sunshine(frame);
  const { u_meterOrigin, u_meterStep } = frame.lighting;
  setChangedUniforms(
    info,
    {
      ...drawingUniforms(targets, frame),
      ...quarterPlace(gl, info, frame),
      u_picks: frame.picks,
      u_subId: (frame.crowned ? targets.sub : targets.subBase).idTex,
      u_glyphs: targets.glyphTex,
      u_calm,
      u_toned: tonedOf(camera) * upright,
      u_night: nightAt(frame.daylight),
      u_air: airOf(frame.daylight).map((part) => part * light),
      u_meterOrigin,
      u_meterStep,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};
