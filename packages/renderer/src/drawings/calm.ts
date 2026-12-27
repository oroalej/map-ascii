/** Whether houses are drawn as blocks (blocks.ts): for all that gives way to them, or is what they need no more. */
import type { CameraState } from '@atlas/shared';
import { calmOf, tonedOf } from '../characters';
import type { GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { blocksFragment } from '../shaders/drawings/blocks';
import { fullscreenVertex } from '../shaders/fullscreen';

export const linkCalm = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-blocks', fullscreenVertex, blocksFragment);
/** The blocks' program, where the view has any, or roofs on their way to being some. */
export const blocksProgram = (gl: GL, programs: Programs, camera: CameraState) =>
  tonedOf(camera) > 0 ? linkCalm(gl, programs) : undefined;
/** Asks for it (`linkDrawings`) where it is needed, and says whether nothing is missing. */
export const linkBlocks = (gl: GL, programs: Programs, camera: CameraState): boolean =>
  tonedOf(camera) <= 0 || !!blocksProgram(gl, programs, camera);
/** How far the houses are blocks (`calmOf`), and 0 until those can be drawn. */
export const calmShown = (gl: GL, programs: Programs, camera: CameraState): number =>
  blocksProgram(gl, programs, camera) ? calmOf(camera) : 0;
