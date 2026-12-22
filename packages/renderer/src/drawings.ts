/**
 * The ASCII drawings: streets, roofs, whoever moves, and trees, each drawn in characters of its own
 * over the ones the ground was given (ascii.ts). They write into the same picks, one texel a
 * character, so even a large screen is a few ten thousand fragments. Loaded with the surfaces
 * (surfaces.ts), after the first frame; until a drawing's program has linked, the ground's
 * characters stand for what it draws.
 */
import type { CameraState } from '@atlas/shared';
import { isFar } from './characters';
import { drawAgents, drawBirds, linkAgents } from './drawings/agents';
import type { Drawing } from './drawings/frame';
import { drawRoofs, linkRoofs, linkWalls } from './drawings/roofs';
import {
  drawFarStreets,
  drawFurniture,
  drawStreets,
  linkGround,
  linkLines,
  linkMarks,
} from './drawings/streets';
import { drawBeds, drawTrees, linkBeds, linkTrees } from './drawings/trees';
import type { GL } from './gpu';
import type { Programs } from './gpu-context';
import { linking } from './optional-programs';
import { roadProgram } from './roads';

export { streetsLined } from './drawings/streets';
export { treesReady } from './drawings/trees';

/** In the order they lie over each other. */
const DRAWINGS: readonly Drawing[] = [
  drawStreets,
  drawBeds,
  drawRoofs,
  drawFarStreets,
  drawFurniture,
  drawAgents,
  drawTrees,
  drawBirds,
];

export const drawAll: Drawing = (gl, programs, targets, frame) => {
  for (const draw of DRAWINGS) draw(gl, programs, targets, frame);
};

/** What there is to link, in the order it should come onto the map. */
const FAR = [linkLines, linkTrees, linkRoofs];
const NEAR = [linkTrees, linkRoofs, linkAgents, linkWalls, linkMarks, linkBeds];
const STREETS = [roadProgram, linkGround];

/**
 * Asks for what this view is drawn with: before anything else does, since one program compiles at a
 * time, and between the map's own frames, which wait for the compiler. Returns how far it has got.
 * One that fails holds up none after it.
 */
export function linkDrawings(
  gl: GL,
  programs: Programs,
  camera: CameraState,
  streets: boolean,
): number {
  const near = !isFar(camera);
  let linked = 0;
  for (const link of [...(near && streets ? STREETS : []), ...(near ? NEAR : FAR)]) {
    if (link(gl, programs, camera)) linked++;
    else if (linking(programs)) break;
  }
  return linked;
}
