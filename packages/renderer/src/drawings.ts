/**
 * The ASCII drawings: streets, roofs, whoever moves, and trees, each drawn in characters of its own
 * over the ones the ground was given (ascii.ts). They write into the same picks, one texel a
 * character, so even a large screen is a few ten thousand fragments. Loaded with the surfaces
 * (surfaces.ts), after the first frame; until a drawing's program has linked, the ground's
 * characters stand for what it draws.
 */
import { drawAgents, drawBirds } from './drawings/agents';
import type { Drawing } from './drawings/frame';
import { drawRoofs } from './drawings/roofs';
import { drawFurniture, drawStreets } from './drawings/streets';
import { drawBeds, drawTrees } from './drawings/trees';

export { agentsDrawn } from './drawings/agents';
export { treesDrawn } from './drawings/trees';

/** In the order they lie over each other. */
const DRAWINGS: readonly Drawing[] = [
  drawStreets,
  drawBeds,
  drawRoofs,
  drawFurniture,
  drawAgents,
  drawTrees,
  drawBirds,
];

export const drawAll: Drawing = (gl, programs, targets, frame) => {
  for (const draw of DRAWINGS) draw(gl, programs, targets, frame);
};
