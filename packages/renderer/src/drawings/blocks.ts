/**
 * Houses as blocks, from where a character is a house or two (characters.ts `calmOf`;
 * shaders/drawings/blocks.ts). It goes over the roofs and what lies between them, under the streets.
 */
import type { CameraState } from '@atlas/shared';
import { calmOf } from '../characters';
import { setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { blocksFragment } from '../shaders/drawings/blocks';
import { fullscreenVertex } from '../shaders/fullscreen';
import { copyPicks, drawingUniforms, type Drawing } from './frame';
import { quarterPlace } from './quarters';
import { airOf } from './roofs';
import { sunshine } from './shade';

/** How bright the blocks are at night, by day under a gray sky, and in the sun. */
const LIGHT = { night: 0.7, day: 0.85, sun: 1.1 } as const;

const program = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-blocks', fullscreenVertex, blocksFragment);
/** Asks for it (`linkDrawings`) where there are any, and says whether it is there. */
export const linkBlocks = (gl: GL, programs: Programs, camera: CameraState): boolean =>
  calmOf(camera) <= 0 || !!program(gl, programs);

export const drawBlocks: Drawing = (gl, programs, targets, frame) => {
  const u_calm = calmOf(frame.view.camera);
  const info = u_calm > 0 && program(gl, programs);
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
      u_air: airOf(frame.daylight).map((part) => part * light),
      u_meterOrigin,
      u_meterStep,
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};
