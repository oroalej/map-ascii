/**
 * Houses as blocks, from where a character is a house or two (characters.ts `calmOf`;
 * shaders/drawings/blocks.ts). It goes over the roofs and what lies between them, under the streets.
 */
import { calmOf, tonedOf } from '../characters';
import { setChangedUniforms } from '../gpu';
import { blocksProgram } from './calm';
import { copyPicks, drawingUniforms, type Drawing } from './frame';
import { quarterPlace } from './quarters';
import { airOf } from './roofs';
import { sunshine } from './shade';

/** How bright the blocks are at night, by day under a gray sky, and in the sun. */
const LIGHT = { night: 0.7, day: 0.85, sun: 1.1 } as const;

export const drawBlocks: Drawing = (gl, programs, targets, frame) => {
  const u_calm = calmOf(frame.view.camera);
  const info = blocksProgram(gl, programs, frame.view.camera);
  if (!info) return;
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
      u_toned: tonedOf(frame.view.camera),
      u_air: airOf(frame.daylight).map((part) => part * light),
      u_meterOrigin,
      u_meterStep,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};
